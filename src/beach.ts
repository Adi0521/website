/**
 * Engine orchestration: one context, one field, one loop.
 *
 * The loop is deliberately restartable. PRD §9 turns off the simulation, the
 * scheduler, the camera and the RAF loop itself on focus pages, and §10 has
 * the field still holding its marks when you come back — so `stop()` and
 * `start()` are the seam Phase 3 mounts the focus pull onto, and the catch-up
 * plan is what makes the return honest instead of frozen.
 */

import type { Brush } from "./agents/types";
import type { MaskStamp } from "./sand/mask";
import type { TextProp } from "./about/hero";
import type { SignSet } from "./about/sign";
import { createContext, GLUnsupported } from "./gl/context";
import { bindFullscreenTriangle, ShaderError } from "./gl/program";
import { cameraBasis, groundHit, pixelRay, type CameraState } from "./gl/camera";
import { pickTier, TIERS, type Tier } from "./gl/quality";
import { BeachRenderer, type BirdProp, type CursorState } from "./gl/renderer";
import type { PropScene } from "./gl/props";
import { SandField, type FootStamp } from "./sand/field";
import { planCatchUp, MAX_DT } from "./sand/catchup";
import { DOMAIN, DEFAULT_SAND, DebugView, type SandConfig } from "./sand/params";
import { WaveScheduler, DEFAULT_WAVES } from "./waves/scheduler";


/** How long the camera takes to fly in to a milestone scroll, or back out. */
const ZOOM_SECONDS = 1.4;

export interface BeachOptions {
  canvas: HTMLCanvasElement;
  config?: SandConfig;
  camera?: Partial<CameraState>;
  /** Called on context loss or an unsupported GPU. Reveal the fallback here. */
  onUnavailable?: (err: GLUnsupported | ShaderError | Error) => void;
}

/**
 * Render pacing. A raymarched fullscreen shader costs the same whether the
 * display asks for it 60 or 120 times a second, so an unpaced loop on a 120Hz
 * panel spends exactly twice the GPU for motion nobody is looking directly at.
 * This is a background for a portfolio, not a game.
 */
const MAX_FPS = 60;

/**
 * The window is visible but not focused — another window in front, a second
 * monitor, the browser behind an editor. `visibilitychange` does not fire for
 * any of that, so without this the beach keeps drawing at full rate while the
 * machine is busy with whatever the person actually switched to.
 */
const UNFOCUSED_FPS = 12;

/** Sustained frame rate below this, while focused, drops a tier. */
const DOWNGRADE_BELOW = 45;
/** How long it has to stay there. Long enough to ignore a hitch. */
const DOWNGRADE_AFTER = 4;
/**
 * Settling time before the frame rate is trusted, in SECONDS rather than
 * frames. A frame-count warmup is self-defeating here: at 4fps, sixty frames
 * is fifteen seconds, so the check would open last on precisely the machines
 * it exists to rescue.
 */
const WARMUP_SECONDS = 2;

/**
 * Focus-pull rate, per second. §10 budgets ~600ms; an exponential ease is
 * within 1% of its target after 0.6s at this rate.
 *
 * It is a rate rather than a scripted 600ms timeline because §10 also requires
 * the transition to be INTERRUPTIBLE. Navigating back mid-pull has to reverse
 * from wherever the pull actually got to, and a timeline would either snap to
 * its start or play out an animation nobody asked for.
 */
const FOCUS_RATE = 8;

/**
 * Render cap while the pull is engaged.
 *
 * DEVIATION FROM §10, deliberate. The PRD freezes focus pages outright — "stop
 * the render loop entirely", costing approximately zero GPU after the first
 * frame. In practice a frozen beach behind the text reads as a screenshot, and
 * the thing that actually distracts from reading is sand deforming, not water
 * moving. So the waves keep running and the brush is switched off instead.
 *
 * That gives up the zero-cost guarantee, so this claws back half of it: the
 * scene is blurred to a mip level where 30fps is indistinguishable from 60.
 */
const FOCUS_FPS = 30;

/** Above this, the beach stops taking new marks. */
const NO_BRUSH_ABOVE = 0.01;

export const DEFAULT_CAMERA: CameraState = {
  azimuth: 1.55,
  elevation: 0.23,
  distance: 2.9,
  fovDeg: 46,
  target: [0, 0, 0],
};

/**
 * Kept in WORLD space, not field uv. The patch moves under the pointer, so a
 * uv held across frames would mean a different place on the beach each time —
 * the brush would smear sideways whenever the camera travelled.
 */
interface Pointer {
  x: number;
  z: number;
  /** Previous position, so fast motion sweeps a segment and leaves no gaps. */
  prevX: number;
  prevZ: number;
  inside: boolean;
  valid: boolean;
  down: boolean;
}

export class Beach {
  readonly gl: WebGL2RenderingContext;
  /** Not readonly: auto-downgrade replaces it when the machine cannot keep up. */
  tier: Tier;
  readonly field: SandField;
  readonly waves: WaveScheduler;
  camera: CameraState;
  config: SandConfig;
  view: DebugView = DebugView.Beauty;

  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: BeachRenderer;
  private readonly onUnavailable: BeachOptions["onUnavailable"];

  private raf = 0;
  private running = false;
  private last = 0;
  private stoppedAt: number | null = null;
  private time = 0;

  /** Frames actually rendered. Pacing means this is not the RAF count. */
  frames = 0;
  /** Render cap while focused. Lower it to hand the GPU back. */
  maxFps = MAX_FPS;
  /** Set false to pin the tier and stop auto-downgrade. */
  autoDowngrade = true;

  /** 0 = the beach, 1 = fully pulled. Eased toward `focusTarget`. */
  private focus = 0;
  private focusTarget = 0;

  private fpsEma = 0;
  /**
   * The frame clock was reset from outside the loop, so the next interval
   * spans that reset rather than a frame. It is a fraction of a real frame
   * time, and seeding the EMA with it reports a frame rate several times the
   * truth — the blend is 0.1, so one bad sample still dominates fifty frames
   * later. Long enough to outlive WARMUP_SECONDS on a slow machine and
   * suppress the downgrade that low frame rates exist to trigger.
   */
  private clockReset = true;
  private lastRender = 0;
  /** Timestamp the frame rate became trustworthy again. */
  private warmFrom = 0;
  private slowFor = 0;
  private visible = true;
  private onscreen = true;
  private focused = true;
  private observer: IntersectionObserver | null = null;

  private ptr: Pointer = {
    x: 0, z: 0, prevX: 0, prevZ: 0, inside: false, valid: false, down: false,
  };

  /** A touch that landed on something clickable and has not lifted yet. */
  private tap: { id: number; x: number; y: number } | null = null;

  /** The avatar test (about/walker.ts): what to draw, and its pressing foot. */
  avatarProp: (() => BirdProp | null) | null = null;
  /** The clay sprites and sign frames (props/sprites.ts). */
  props: (() => PropScene | null) | null = null;
  footStamp: (() => FootStamp | null) | null = null;
  /** A short press on the sand that was not a drag, in world XZ. */
  onTap: ((x: number, z: number) => void) | null = null;
  /**
   * The camera moves without the pointer moving. The pointer is then re-aimed
   * every frame, and a resting one stops pressing — or it would plough a furrow
   * across the beach as the view slid under it.
   */
  walkControls = false;
  /** Two fingers are pinching the view: they are not on the sand. */
  private pinching = false;
  setPinching(on: boolean): void {
    this.pinching = on;
    this.ptr.down = false;
    // Both ways, or the next mark is one long stripe from before the pinch.
    this.ptr.inside = false;
    this.ptr.prevX = this.ptr.x;
    this.ptr.prevZ = this.ptr.z;
    this.tap = null;
    this.press = null;
  }
  private press: { id: number; x: number; y: number; at: number } | null = null;
  private client = { x: 0, y: 0, movedAt: 0 };

  /** Fades the scene out and in, for a cut between two places. */
  set canvasOpacity(v: number) {
    this.canvas.style.transition = "opacity 200ms ease";
    this.canvas.style.opacity = String(v);
  }

  /** Called each frame before the sim steps. The scroll camera hangs here. */
  onFrame: ((dt: number) => void) | null = null;

  /**
   * The hero carve (§8.1). A second footprint source INSIDE the single stamp,
   * so it costs nothing to have it live alongside the pointer.
   *
   * There is deliberately no matching hook for page marks that need the BRUSH.
   * One was tried for §8.2's footprints and removed: the field takes one brush
   * per step, so handing the page whatever frames the pointer did not want
   * turned "the pointer wins ties" into "the page is starved", and the trail
   * only appeared when the cursor was off the sand. Anything wanting to press
   * alongside the pointer needs the separate stamp pass §6.4 defers to Phase 5,
   * not a share of the one brush.
   */
  maskStamp: (() => MaskStamp | null) | null = null;

  /**
   * The name standing on the beach (§8.1) — geometry the renderer marches,
   * not a mark.
   *
   * Unlike the stamp, this is NOT suppressed on a focus page. §10 turns off new
   * marks because sand deforming behind text is what competes with reading; the
   * name is part of the scene, and having the beach lose a structure every time
   * you opened a project would be a different thing entirely.
   */
  textProp: (() => TextProp | null) | null = null;

  /** The timeline signposts (§8.2). Geometry, like the name — not marks. */
  signProp: (() => SignSet | null) | null = null;

  /**
   * Things in the scene the pointer can click — the milestone scrolls. Given
   * the pointer's ray; returns true when it is over one. `click` is true on a
   * press, which the picker acts on. While the pointer is over something
   * clickable the sand underneath takes no press and shows no cursor ring:
   * clicking a scroll should not also dent the beach behind it.
   */
  picker: ((ro: readonly number[], rd: readonly number[], click: boolean) => boolean) | null = null;

  /**
   * A close-up the camera glides to — reading a milestone scroll (§8.2).
   * Blended in by `zoomTarget`, eased, on top of whatever scroll and the focus
   * pull are doing, so letting go glides back to exactly where the page is.
   */
  zoomView: Pick<CameraState, "target" | "azimuth" | "elevation" | "distance"> | null = null;
  zoomTarget = 0;
  private zoom = 0;

  /** How far into the close-up the camera is, 0..1. */
  get zoomAmount(): number {
    return this.zoom;
  }

  /** Drops the close-up at once — for leaving the page mid-zoom. */
  resetZoom(): void {
    this.zoom = 0;
    this.zoomTarget = 0;
    this.zoomView = null;
  }

  /**
   * The camera with the pull applied. Derived rather than written back, because
   * `camera` belongs to the scroll driver — mutating it here would make the
   * push permanent the moment the pull was interrupted.
   */
  private pushedCamera(): CameraState {
    const push = this.config.focus.push;
    const base = this.focus <= 0.001
      ? this.camera
      : { ...this.camera, distance: this.camera.distance * (1 - push * this.focus) };
    if (this.zoom <= 0.0001 || !this.zoomView) return base;
    const v = this.zoomView;
    // The flight in, built in world space rather than by blending the orbit's
    // parameters. Blending those separately zoomed toward the middle of the
    // screen first and then slid sideways onto the scroll from close up —
    // where a small slide is a big lurch. Instead:
    //   - the EYE flies a curve (a quadratic Bézier) that bends round to meet
    //     the page square-on, so it arrives along the page's normal;
    //   - the LOOK point swings onto the scroll early, so from the first
    //     frames the camera is heading toward what it is going to read.
    const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
    const u = smoother(this.zoom);
    const lu = smoother(Math.min(1, this.zoom / 0.6));
    const e0 = cameraBasis(base).ro;
    const e1 = cameraBasis({ ...base, ...v }).ro;
    const t0 = base.target;
    const t1 = v.target;
    // Control point out along the page's normal, half the flight's length
    // back from the page: the curve leaves toward the scroll and finishes
    // straight in.
    const span = Math.hypot(e1[0] - e0[0], e1[1] - e0[1], e1[2] - e0[2]);
    const nl = Math.hypot(e1[0] - t1[0], e1[1] - t1[1], e1[2] - t1[2]) || 1;
    const c = [0, 1, 2].map((k) => e1[k]! + ((e1[k]! - t1[k]!) / nl) * span * 0.5);
    const eye = [0, 1, 2].map(
      (k) => (1 - u) * (1 - u) * e0[k]! + 2 * u * (1 - u) * c[k]! + u * u * e1[k]!,
    );
    const look: [number, number, number] = [
      t0[0] + (t1[0] - t0[0]) * lu,
      t0[1] + (t1[1] - t0[1]) * lu,
      t0[2] + (t1[2] - t0[2]) * lu,
    ];
    // Back into the orbit form the renderer takes: any eye and look point is
    // an orbit of the look point.
    const d = [eye[0]! - look[0], eye[1]! - look[1], eye[2]! - look[2]];
    const distance = Math.max(1e-3, Math.hypot(d[0]!, d[1]!, d[2]!));
    return {
      ...base,
      target: look,
      azimuth: Math.atan2(d[2]!, d[0]!),
      elevation: Math.asin(Math.max(-1, Math.min(1, d[1]! / distance))),
      distance,
    };
  }

  /**
   * The camera basis the shader is actually using, pull included.
   *
   * Exposed because the name has to turn to face it (§8.1), and rebuilding the
   * basis from `camera` at the call site would be a second copy of the same
   * construction — one that agreed with this until someone changed the pull.
   */
  get basis(): ReturnType<typeof cameraBasis> {
    return cameraBasis(this.pushedCamera());
  }

  /** Pointer state in world space. Diagnostic — the brush is derived from it. */
  get pointer(): { x: number; z: number; inside: boolean; valid: boolean; down: boolean } {
    const p = this.ptr;
    return { x: p.x, z: p.z, inside: p.inside, valid: p.valid, down: p.down };
  }

  /** Current pull, 0..1. Read by tests and by anything staging DOM against it. */
  get focusAmount(): number {
    return this.focus;
  }

  /**
   * Drives the focus pull (§10). `immediate` lands on the target without
   * animating, which is what a deep link needs: it never entered from the
   * beach, so there is no transition for it to play.
   */
  setFocus(target: number, immediate = false): void {
    this.focusTarget = Math.min(1, Math.max(0, target));
    if (immediate) this.focus = this.focusTarget;
    // The loop has to be running to animate the pull, and to draw the one
    // frame that gets frozen at the end of it.
    if (!this.running && !this.reducedMotion) this.start();
    else if (this.reducedMotion) this.renderStill();
  }

  /** Smoothed frames per second. 0 until two frames have run back to back. */
  get fps(): number {
    return Math.round(this.fpsEma);
  }

  /**
   * Restart the frame clock without banking the gap. Everything that stops the
   * loop drawing — hidden tab, scrolled off, blurred window, catch-up — goes
   * through here, so the interval that straddles the gap is marked and left out
   * of the frame rate.
   */
  private resetClock(now = performance.now()): void {
    this.last = now;
    this.clockReset = true;
  }

  /** Seconds of simulated time elapsed. Tracks the wall clock, unlike the
   *  prototype, which clamps dt and lets simulated time fall behind. */
  get elapsedSimulated(): number {
    return this.time;
  }

  /** PRD §12: reduced motion gets a static beach, not a slower one. */
  readonly reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(opts: BeachOptions) {
    this.canvas = opts.canvas;
    this.onUnavailable = opts.onUnavailable;
    this.config = opts.config ?? DEFAULT_SAND;
    this.camera = { ...DEFAULT_CAMERA, ...opts.camera };

    this.gl = createContext(this.canvas);
    this.tier = pickTier();
    bindFullscreenTriangle(this.gl);

    this.field = new SandField(this.gl, this.tier, this.config);
    this.renderer = new BeachRenderer(this.gl, this.tier);
    this.waves = new WaveScheduler(DEFAULT_WAVES);

    this.bindEvents();
    this.resize();
  }

  // ── lifecycle ─────────────────────────────────────────────────────────────

  start(): void {
    if (this.running) return;
    if (this.reducedMotion) {
      this.renderStill();
      return;
    }
    this.running = true;
    const now = performance.now();
    // Catch-up belongs HERE and nowhere else: it answers "the loop was stopped
    // for a while, age the field to match" (PRD §10). Running it every frame
    // instead turns an ordinary slow frame into a lurch, because the wave
    // advances by the whole elapsed time between two renders.
    const gap = this.stoppedAt === null ? 0 : (now - this.stoppedAt) / 1000;
    this.stoppedAt = null;
    this.resetClock(now);
    this.warmFrom = now;
    if (gap > 0) this.catchUp(gap);
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.stoppedAt = performance.now();
  }

  /**
   * Drops to the next tier down. PRD §11 lists tier auto-detection as still to
   * build, and §11's own numbers are why it is needed: the ~120fps measurement
   * was taken at DPR ≤1.4, so Cinematic at DPR 2.0 — four times the fragments
   * of DPR 1.0 — rests on a measurement that never covered it.
   *
   * Reallocating the field discards the sand. That is a real cost, but it
   * happens at most twice in a session and only on a machine that is already
   * dropping frames, where the alternative is staying unusably slow.
   */
  private downgrade(): void {
    const ladder = ["cinematic", "high", "standard"];
    const next = ladder[ladder.indexOf(this.tier.name) + 1];
    const tier = next ? TIERS[next] : undefined;
    this.slowFor = 0;
    if (!tier) return; // already at the bottom; nothing left to give
    this.tier = tier;
    this.field.setTier(tier);
    this.renderer.setTier(tier);
    this.resize();
    this.fpsEma = 0;
    this.warmFrom = performance.now();
    console.info(`[beach] downgraded to ${tier.name} — field ${tier.field}, dpr ${tier.dpr}`);
  }

  /**
   * Ages the field over a gap the loop slept through, bounded by the plan so
   * the return transition cannot be stalled. No brush: nobody was drawing
   * while the beach was not running.
   */
  private catchUp(gap: number): void {
    const plan = planCatchUp(gap);
    for (let i = 0; i < plan.steps; i++) {
      this.time += plan.dt;
      this.waves.step(plan.dt, this.time);
      this.field.step(plan.dt, null, this.waves, this.time);
    }
  }

  /** One simulation-free frame. Used for reduced motion and after a resize. */
  renderStill(): void {
    this.resize();
    this.field.step(0, null, this.waves, this.time);
    this.renderer.render(
      this.field, this.pushedCamera(), this.config, this.waves, this.time,
      this.cursor(), this.view, this.focus, this.textProp?.() ?? null,
      this.signProp?.() ?? null, this.avatarProp?.() ?? null, this.props?.() ?? null,
    );
  }

  dispose(): void {
    this.stop();
    this.observer?.disconnect();
    this.field.dispose();
    this.renderer.dispose();
  }

  // ── loop ──────────────────────────────────────────────────────────────────

  private frame = (): void => {
    this.raf = requestAnimationFrame(this.frame);
    const now = performance.now();

    // Off-screen and hidden reset the clock rather than banking time, so a tab
    // left in the background does not run an hour of simulation on return.
    if (!this.visible || !this.onscreen) {
      this.resetClock(now);
      return;
    }

    // Pacing, with enough slack to be jitter-proof.
    //
    // A 1ms slack is not enough. On a 60Hz display the cap and the refresh are
    // the same rate, so any frame arriving even fractionally early gets
    // skipped, and the next one lands a full 33ms later — a dropped frame, and
    // a visible stutter in anything sweeping across the screen, which on this
    // page is the waterline. 4ms swallows normal RAF jitter while still
    // halving a 120Hz display, which is the only case the cap exists for.
    const cap = !this.focused
      ? UNFOCUSED_FPS
      : this.focus > 0.5
        ? Math.min(this.maxFps, FOCUS_FPS)
        : this.maxFps;
    const interval = 1000 / cap;
    if (now - this.lastRender < interval - 4) return;
    this.lastRender = now;

    const elapsed = (now - this.last) / 1000;
    this.last = now;

    // Frame rate is diagnostic here rather than decorative: this engine steps
    // the sim in real time, so a low rate does not slow the waves down, it
    // samples their motion more coarsely. Judder and a wrong cadence look
    // similar on screen and have opposite causes.
    // The first interval after a clock reset is discarded rather than blended:
    // it is measured from whenever the reset happened, not from the previous
    // frame, so it is short by an arbitrary amount and always reads fast.
    if (this.clockReset) {
      this.clockReset = false;
    } else if (elapsed > 0) {
      const inst = 1 / elapsed;
      this.fpsEma = this.fpsEma ? this.fpsEma * 0.9 + inst * 0.1 : inst;
      // Only judged while focused and unpaced-limited: the unfocused cap would
      // otherwise look exactly like a machine that cannot keep up, and the
      // beach would downgrade itself every time you clicked another window.
      if (this.autoDowngrade && this.focused && now - this.warmFrom > WARMUP_SECONDS * 1000) {
        const slow = this.fpsEma < Math.min(DOWNGRADE_BELOW, this.maxFps - 5);
        this.slowFor = slow ? this.slowFor + elapsed : 0;
        if (this.slowFor > DOWNGRADE_AFTER) this.downgrade();
      }
    }
    this.frames += 1;

    this.resize();

    // Steady state is one step per rendered frame, clamped — the prototype's
    // behaviour, and the reason a struggling machine goes gently slow-motion
    // rather than juddering. MAX_DT is the same per-step stability bound the
    // catch-up plan respects, so there is one number, not two.
    // Real elapsed, NOT the clamped sim dt. The camera is not a diffusion
    // process and has no stability bound, so feeding it the clamp would make
    // it ease more slowly the worse the frame rate gets — the camera would
    // visibly lag the scrollbar on exactly the machines that can least afford
    // it, while the sand kept its own correct pace.
    this.onFrame?.(elapsed);
    if (this.walkControls && this.ptr.inside) this.aim(this.client.x, this.client.y);

    const dt = Math.min(elapsed, MAX_DT);
    // The patch follows the camera's look-at point, so the interactive zone
    // travels with the view instead of being stranded at the world origin.
    this.field.setOrigin(this.camera.target[0], this.camera.target[2]);

    this.time += dt;
    this.waves.step(dt, this.time);
    // Focus pages take no new marks of any kind (§10), the carve included —
    // the title going on eroding behind the text is the point, and re-pressing
    // it while someone reads would be the beach writing over the article.
    const mask = this.focus > NO_BRUSH_ABOVE ? null : (this.maskStamp?.() ?? null);
    const foot = this.focus > NO_BRUSH_ABOVE ? null : (this.footStamp?.() ?? null);
    this.field.step(dt, this.brush(), this.waves, this.time, mask, foot);

    this.ptr.prevX = this.ptr.x;
    this.ptr.prevZ = this.ptr.z;

    // Eased, and snapped once it is close enough that another frame would not
    // change a pixel — otherwise the loop never reaches the freeze below and
    // a focus page keeps rendering forever at zero visible benefit.
    // A fixed-length flight, eased by the curve in pushedCamera — not an
    // exponential approach, which lunges at the start and crawls at the end.
    const step = elapsed / ZOOM_SECONDS;
    this.zoom = this.zoomTarget > this.zoom
      ? Math.min(this.zoomTarget, this.zoom + step)
      : Math.max(this.zoomTarget, this.zoom - step);
    const fk = 1 - Math.exp(-FOCUS_RATE * elapsed);
    this.focus += (this.focusTarget - this.focus) * fk;
    if (Math.abs(this.focus - this.focusTarget) < 0.002) this.focus = this.focusTarget;

    this.renderer.render(
      this.field, this.pushedCamera(), this.config, this.waves, this.time,
      this.cursor(), this.view, this.focus, this.textProp?.() ?? null,
      this.signProp?.() ?? null, this.avatarProp?.() ?? null, this.props?.() ?? null,
    );

  };

  private brush(): Brush | null {
    const p = this.ptr;
    // Focus pages take no new marks. Whatever was already pressed stays and
    // goes on eroding — waves still reach it, wind still fills it in — but
    // nothing new is written while there is text to read.
    if (this.focus > NO_BRUSH_ABOVE) return null;
    if (!p.inside || !p.valid || this.pinching) return null;
    if (this.walkControls && !p.down && performance.now() - this.client.movedAt > 150) return null;
    const b = this.field.worldToField(p.x, p.z);
    if (!b) return null;
    // If the previous point has since left the patch, collapse the segment to a
    // point rather than sweeping from a clamped edge position.
    const a = this.field.worldToField(p.prevX, p.prevZ) ?? b;
    const { radius, depth, rim } = this.config.brush;
    return {
      kind: "press",
      a,
      b,
      radius,
      depth,
      rim,
      // Hovering presses lightly, pressing presses hard. Both converge to a
      // depth rather than digging, because the stamp is target-based.
      pressure: p.down ? 1.0 : 0.42,
    };
  }

  private cursor(): CursorState {
    const p = this.ptr;
    return {
      world: [p.x, p.z],
      visible: p.inside && p.valid && this.focus <= NO_BRUSH_ABOVE,
      radius: this.config.brush.radius * 2 * DOMAIN,
    };
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, this.tier.dpr);
    const w = Math.max(2, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(2, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.field.resize(w, h);
  }

  // ── input ─────────────────────────────────────────────────────────────────

  /** Asks the picker about the pointer's ray. */
  private pick(e: { clientX: number; clientY: number }, click: boolean): boolean {
    if (!this.picker) return false;
    const r = this.canvas.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const basis = cameraBasis(this.pushedCamera());
    const rd = pixelRay(basis, (e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height, r.width / r.height);
    return this.picker(basis.ro, rd, click);
  }

  private track(e: PointerEvent): void {
    this.client = { x: e.clientX, y: e.clientY, movedAt: performance.now() };
    this.aim(e.clientX, e.clientY);
  }

  /** Points at whatever is under a screen position now. */
  private aim(clientX: number, clientY: number): void {
    const r = this.canvas.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    const over = this.pick({ clientX, clientY }, false);
    this.canvas.style.cursor = over ? "pointer" : "";
    const basis = cameraBasis(this.pushedCamera());
    const hit = groundHit(
      basis,
      (clientX - r.left) / r.width,
      1 - (clientY - r.top) / r.height, // shader convention: Y up
      r.width / r.height,
      this.config.water,
    );
    const entering = !this.ptr.inside;
    this.ptr.inside = true;
    // Valid means "on the ground and inside the patch". Outside it there is
    // nothing to press, and the cursor ring disappears to show where the
    // interactive zone ends — which is exactly the edge the clipmap moves.
    // Nothing is pressed while reading a scroll up close.
    this.ptr.valid = !over && this.zoom < 0.01 && hit !== null && this.field.worldToField(hit[0], hit[1]) !== null;
    if (hit) {
      this.ptr.x = hit[0];
      this.ptr.z = hit[1];
      // A touch arrives from nowhere: its mark starts here, not wherever the
      // last one ended.
      if (entering) {
        this.ptr.prevX = hit[0];
        this.ptr.prevZ = hit[1];
      }
    }
  }

  private bindEvents(): void {
    const c = this.canvas;

    c.addEventListener("pointermove", (e) => this.track(e), { passive: true });
    c.addEventListener("pointerdown", (e) => {
      if (this.pinching) return;
      // A click on a scroll is the scroll's, not the sand's. On touch it waits
      // for the finger to lift: the same touch may be the start of a page
      // scroll, and swiping past a sign must not open it.
      // With the avatar it always waits, so a drag can start over a sign.
      if (e.pointerType === "touch" || this.walkControls) {
        if (this.pick(e, false)) {
          this.tap = { id: e.pointerId, x: e.clientX, y: e.clientY };
          return;
        }
      } else if (this.pick(e, true)) return;
      c.setPointerCapture(e.pointerId);
      this.ptr.down = true;
      this.track(e);
      this.press = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now() };
    });
    addEventListener("pointerup", (e) => {
      this.ptr.down = false;
      const t = this.tap;
      this.tap = null;
      if (t && t.id === e.pointerId && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 10) {
        this.pick(e, true);
      }
      const p = this.press;
      this.press = null;
      if (
        this.onTap && p && p.id === e.pointerId && this.ptr.valid &&
        performance.now() - p.at < 400 && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 10
      ) {
        this.onTap(this.ptr.x, this.ptr.z);
      }
    });
    // The browser took the touch over to scroll the page.
    addEventListener("pointercancel", () => {
      this.ptr.down = false;
      this.tap = null;
      this.press = null;
    });
    c.addEventListener("pointerleave", () => {
      this.ptr.inside = false;
      this.ptr.down = false;
      // Snap the segment shut, or re-entering elsewhere sweeps a stripe across
      // the beach from wherever the pointer left.
      this.ptr.prevX = this.ptr.x;
      this.ptr.prevZ = this.ptr.z;
    });

    // §10: re-render only on resize. A frozen focus page is showing a frame
    // drawn at the old size, and the composite target is allocated to it too.
    addEventListener("resize", () => {
      if (!this.running) this.renderStill();
    });

    document.addEventListener("visibilitychange", () => {
      this.visible = !document.hidden;
      this.resetClock();
    });

    this.focused = document.hasFocus();
    addEventListener("focus", () => {
      this.focused = true;
      this.resetClock();
      // Do not judge the tier on frames measured while throttled, and give the
      // rate time to settle again before trusting it.
      this.fpsEma = 0;
      this.slowFor = 0;
      this.warmFrom = this.last;
    });
    addEventListener("blur", () => {
      this.focused = false;
    });

    if ("IntersectionObserver" in window) {
      this.observer = new IntersectionObserver(
        (entries) => {
          this.onscreen = entries[0]?.isIntersecting ?? true;
          this.resetClock();
        },
        { threshold: 0.01 },
      );
      this.observer.observe(c);
    }

    c.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.stop();
      // Recovery would mean a new context and an empty field. PRD §3 accepts
      // that — sand state dies on reload and is explicitly not persisted — so
      // this reports rather than pretending to restore.
      this.onUnavailable?.(new Error("WebGL context lost"));
    });
  }
}
