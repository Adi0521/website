/**
 * Walking the beach as the bird: input, movement, camera.
 *
 * What its body does about it is bird.ts. Here is where it goes:
 *
 *   tap / click sand   walk there       (drag still draws; see Beach.onTap)
 *   tap a sign         walk up and unroll its scroll (mount.ts)
 *   arrows / WASD      walk
 *   Enter              open the sign being stood at
 *   space, tap the bird   jump
 *   wheel              guided walk, one sign per flick
 *   pinch, + and -     zoom         (also buttons, and ctrl + wheel)
 *   the map (M)        pick a place: it flies there, or walks if near (map.ts)
 *
 * The camera keeps ONE heading and moves slowly: a follow camera that swings
 * round behind the character is the usual cause of motion sickness, and the
 * signs only face one way.
 */

import { DEFAULT_CAMERA, type Beach } from "../beach";
import { DEFAULT_SCROLL } from "../scroll";
import { beachHeight } from "../sand/params";
import { Bird } from "./bird";
import { BeachMap } from "./map";
import { AT_PLOT, AT_START, BOUNDS, LOW_TOP, OBSTACLES, PLOTS, START, WALK_SIGNS, fromFence, readingSpot, underBoard, wallOf, type Obstacle } from "./layout";

/** World units per second. Long trips run, so none takes much over 3s. */
const WALK_SPEED = 1.15;
const RUN_SPEED = 2.6;
const TRIP_SECONDS = 2.6;
const ACCEL = 7;

/** Seconds to take off and get clear, and to come down again. */
const TAKEOFF = 0.75;
const LANDING = 0.85;
/** Seconds to get up from sitting. */
const STAND = 0.4;
/** Dry sand it likes between itself and the water's edge. */
const DRY = 0.16;

/** Low for the opening (the view the name was composed in), higher once off. */
const LOW = { elevation: DEFAULT_CAMERA.elevation, distance: DEFAULT_CAMERA.distance };
/** A narrow screen backs the opening off, so the bird does not fill it and the
 *  name behind has room (mount.ts sizes the name to what is left). */
export function openingDistance(aspect: number): number {
  return LOW.distance + 0.4 + 1.3 * narrow(aspect);
}
/** 0 on a wide window, 1 on a phone held upright. */
const narrow = (aspect: number): number => clamp((1.05 - aspect) / 0.55, 0, 1);
/** The one heading the camera keeps, which the name is centred for. */
export const AZIMUTH = DEFAULT_CAMERA.azimuth - DEFAULT_SCROLL.arc / 2;
const HIGH = { elevation: 0.42, distance: 3.5 };
/** How far the visitor may zoom, as a multiple of those distances. Further out,
 *  more signs come into view than the shader draws. */
const ZOOM = { near: 0.5, far: 1.45, step: 1.25 };
/** The look point sits this far seaward of the avatar. */
const LOOK_AHEAD = 0.5;
const CAMERA_EASE = 3.2;

/** A sign this close is the one being stood at. */
const NEAR = 0.75;
/** How far ahead it looks for things in its way, and the most it will turn off
 *  its course to get round one, radians. Past that it jumps. */
const LOOK = 0.36;
const SWERVE = 1.45;

/** Fences are for people: this near one it flutters up and over, this high. */
const HOP_REACH = 0.27;
const HOP_HEIGHT = 0.21;

/** A jump: how high, seconds off the ground, and seconds of crouch either side. */
const JUMP = { height: 0.15, air: 0.48, crouch: 0.09, land: 0.16 };

const KEYS: Record<string, [number, number]> = {
  ArrowUp: [0, -1], KeyW: [0, -1],
  ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0],
  ArrowRight: [1, 0], KeyD: [1, 0],
};

/** No keyboard to speak of. */
const TOUCH = matchMedia("(pointer: coarse)").matches;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Where to stand at a place: a sign by index, or one of layout.ts's AT_s. */
const spotOf = (i: number): { x: number; z: number } => {
  const s = WALK_SIGNS[i];
  return s ? readingSpot(s) : (PLOTS[AT_PLOT - i]?.spot ?? START);
};

export interface WalkerHooks {
  /** Open sign `i`'s scroll. */
  open(i: number): void;
  /** A scroll is being read: hold still. */
  reading(): boolean;
  /** Stop reading. */
  close(): void;
}

export class Walker {
  x = START.x;
  z = START.z;
  private vx = 0;
  private vz = 0;
  /** Unit heading. To begin with, straight at the visitor. */
  hx = Math.cos(AZIMUTH);
  hz = Math.sin(AZIMUTH);
  /** 1 sat down, as it starts; it gets up the first time it is sent anywhere. */
  private sit = 1;
  private rising = false;

  private goal: { x: number; z: number; speed: number; arrive: (() => void) | null } | null = null;
  private stuck = 0;
  private keys = new Set<string>();

  private camX = START.x;
  private camZ = START.z - LOOK_AHEAD;
  private lift = 0;
  /** The visitor's zoom, eased, and what it is heading for. */
  private zoom = 1;
  private zoomTo = 1;
  private zoomButtons: HTMLButtonElement[] = [];

  private readonly bird = new Bird();
  /** In the air between two places: which half, how long, which way. */
  private flight: { up: boolean; t: number; to: number; dir: number; arrive: (() => void) | null } | null = null;
  /** Off the ground over a fence. */
  private hopping = false;
  /** Where it was standing when a wave chased it off; it goes back after. */
  private post: { x: number; z: number } | null = null;

  /** Seconds into a jump, crouch included; -1 on the ground. */
  private jumping = -1;
  private hasJumped = false;

  /** Over something in the way: along the ground from, to, and how far into it. */
  private leap: { x: number; z: number; dx: number; dz: number; t: number; time: number; height: number } | null = null;
  /** Which way it last swerved, so it does not dither between the two. */
  private side = 1;
  /** Seconds it has been trying to move and not getting anywhere. */
  private blocked = 0;
  private duck = 0;

  /** Where the guided walk is: an index into WALK_SIGNS, -1 at the start. */
  private stop = -1;
  private wheelSum = 0;
  private wheelLast = 0;
  private wheelLock = 0;

  /** The sign being stood at, or -1. */
  near = -1;
  private hasWalked = false;
  private hint: HTMLElement | null = null;
  private map: BeachMap | null = null;
  /** The map is open: the beach waits. */
  private paused = false;
  private detach: (() => void) | null = null;

  constructor(private readonly beach: Beach, private readonly hooks: WalkerHooks) {
    beach.avatarProp = () => this.bird.prop;
    beach.footStamp = () => this.bird.stamp;
    beach.walkControls = true;
    this.bird.stand(this);
    this.pose(0, 0);
    this.placeCamera();
  }

  mount(container: HTMLElement): void {
    this.unmount();
    this.hint = container.querySelector<HTMLElement>("[data-hint]");
    const offs: (() => void)[] = [];
    const on = <T extends Event>(t: EventTarget, type: string, fn: (e: T) => void) => {
      t.addEventListener(type, fn as EventListener);
      offs.push(() => t.removeEventListener(type, fn as EventListener));
    };
    on<KeyboardEvent>(window, "keydown", (e) => this.onKey(e));
    on<KeyboardEvent>(window, "keyup", (e) => this.keys.delete(e.code));
    on(window, "blur", () => this.keys.clear());
    const wheel = (e: WheelEvent) => this.onWheel(e);
    addEventListener("wheel", wheel, { passive: false }); // it stops ctrl + wheel
    offs.push(() => removeEventListener("wheel", wheel));
    this.zoomButtons = Array.from(container.querySelectorAll<HTMLButtonElement>("[data-zoom]"));
    for (const b of this.zoomButtons) on(b, "click", () => this.zoomBy(ZOOM.step ** -Number(b.dataset.zoom)));
    this.zoomBy(1);
    this.bindPinch(on);
    this.map = new BeachMap(container, {
      position: () => ({ x: this.x, z: this.z }),
      onToggle: (open) => {
        this.paused = open;
        // Only on the way in: the dialog reports closing a moment late, after
        // a picked place may already have set the avatar walking.
        if (!open) return;
        this.goal = null;
        this.keys.clear();
        if (this.hooks.reading()) this.hooks.close();
      },
      go: (i) => this.travel(i),
    });
    this.beach.onTap = (x, z) => {
      if (this.hooks.reading()) return;
      // The bird itself: a tap on its body lands on the sand behind it.
      if (Math.abs(x - this.x) < 0.12 && z < this.z + 0.1 && z > this.z - 0.4) this.jump();
      else this.goTo(x, z);
    };
    this.detach = () => offs.forEach((off) => off());
  }

  /** Straight up, or onward if it is walking. Sat down, it gets up first. */
  private jump(): void {
    if (this.flight || this.leap || this.jumping >= 0 || this.hooks.reading()) return;
    this.rising = true;
    this.hasJumped = true;
    // On its way into something: over it, rather than through.
    const v = Math.hypot(this.vx, this.vz);
    if (v > 0.3 && this.inWay(this.vx / v, this.vz / v, 0.5) && this.leapOver(this.vx / v, this.vz / v)) return;
    this.jumping = 0;
  }

  /** Moves a jump on; how high it is, how far crouched, and wings. */
  private stepJump(dt: number): { alt: number; crouch: number; wing: number } {
    const still = { alt: 0, crouch: 0, wing: 0 };
    if (this.jumping < 0 || this.sit > 0.05) return still;
    const was = this.jumping, end = JUMP.crouch + JUMP.air;
    const t = (this.jumping += dt);
    if (t < JUMP.crouch) return { ...still, crouch: 0.3 * smooth(t / JUMP.crouch) };
    if (t < end) {
      const u = (t - JUMP.crouch) / JUMP.air;
      return { alt: JUMP.height * 4 * u * (1 - u), crouch: 0, wing: 0.75 * Math.sin(Math.PI * Math.min(1, u * 1.15)) };
    }
    if (was < end) this.bird.land(this);
    const u = (t - end) / JUMP.land;
    if (u >= 1) this.jumping = -1;
    return { ...still, crouch: 0.3 * Math.sin(Math.PI * Math.min(1, u)) };
  }

  /** What the way from here along `dx, dz` runs into first, within `len`. */
  private inWay(dx: number, dz: number, len: number): Obstacle | null {
    let first: Obstacle | null = null, at = Infinity;
    for (const o of OBSTACLES) {
      const ox = o.x - this.x, oz = o.z - this.z;
      if (Math.abs(ox) > 1 || Math.abs(oz) > 1) continue;
      const along = ox * dx + oz * dz;
      if (along <= 0) continue; // behind, or already leaving it
      const s = Math.min(along, len);
      if (Math.hypot(ox - dx * s, oz - dz * s) < o.r && along < at) [first, at] = [o, along];
    }
    return first;
  }

  /** The way to go to get along `dx, dz`: that, or as little off it as gets
   *  round what is there. Null if nothing does. */
  private steer(dx: number, dz: number, len: number): [number, number] | null {
    for (let a = 0; a <= SWERVE; a += 0.12)
      for (const side of a ? [this.side, -this.side] : [1]) {
        const c = Math.cos(a), n = Math.sin(a) * side, x = dx * c - dz * n, z = dx * n + dz * c;
        if (this.inWay(x, z, len)) continue;
        if (a) this.side = side;
        return [x, z];
      }
    return null;
  }

  /** Jumps to the first clear sand along `dx, dz`. False if there is none. */
  private leapOver(dx: number, dz: number): boolean {
    for (let s = 0.16, top = 0.12; s < 1.3; s += 0.03) {
      const x = this.x + dx * s, z = this.z + dz * s;
      if (x < BOUNDS.x0 || x > BOUNDS.x1 || z < BOUNDS.z0 || z > BOUNDS.z1) return false;
      let clear = !underBoard(x, z);
      if (!clear) top = 0.43;
      for (const o of OBSTACLES) {
        const d = Math.hypot(o.x - x, o.z - z);
        if (d < o.r) top = Math.max(top, o.top);
        if (d < o.r + 0.02) clear = false;
      }
      if (!clear || top < LOW_TOP) continue;
      this.leap = { x: this.x, z: this.z, dx: dx * s, dz: dz * s, t: 0, time: 0.26 + 0.28 * s + 0.3 * top, height: top + 0.05 };
      this.blocked = 0;
      return true;
    }
    return false;
  }

  /** Carries a leap on: how high it is. */
  private stepLeap(dt: number): number {
    const l = this.leap!;
    const u = Math.min(1, (l.t += dt) / l.time);
    [this.x, this.z] = [l.x + l.dx * u, l.z + l.dz * u];
    if (u < 1) return l.height * (1 - (2 * u - 1) ** 4);
    this.leap = null;
    this.bird.land(this);
    return 0;
  }

  private turn(x: number, z: number, k: number): void {
    this.hx += (x - this.hx) * k;
    this.hz += (z - this.hz) * k;
    const l = Math.hypot(this.hx, this.hz) || 1;
    this.hx /= l;
    this.hz /= l;
  }

  /** Multiplies how far back the camera stands. */
  private zoomBy(k: number): void {
    this.zoomTo = clamp(this.zoomTo * k, ZOOM.near, ZOOM.far);
    for (const b of this.zoomButtons) {
      // Not `disabled`: that would drop the keyboard's focus at the last step.
      const end = Number(b.dataset.zoom) > 0 ? ZOOM.near : ZOOM.far;
      b.setAttribute("aria-disabled", String(Math.abs(this.zoomTo - end) < 1e-3));
    }
  }

  /** Two fingers on the sand, or Safari's own trackpad pinch. Chrome and
   *  Firefox report a trackpad pinch as ctrl + wheel (onWheel). */
  private bindPinch(on: <T extends Event>(t: EventTarget, type: string, fn: (e: T) => void) => void): void {
    const canvas = this.beach.gl.canvas as HTMLCanvasElement;
    const touches = new Map<number, [number, number]>();
    const spread = (): number => {
      const [a, b] = [...touches.values()];
      return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
    };
    on<PointerEvent>(canvas, "pointerdown", (e) => {
      if (e.pointerType !== "touch") return;
      touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (touches.size === 2) this.beach.setPinching(true);
    });
    on<PointerEvent>(window, "pointermove", (e) => {
      if (!touches.has(e.pointerId)) return;
      const was = spread();
      touches.set(e.pointerId, [e.clientX, e.clientY]);
      const now = spread();
      if (touches.size === 2 && was > 0 && now > 0 && !this.hooks.reading()) this.zoomBy(was / now);
    });
    const lift = (e: PointerEvent) => {
      // Until both are up, or the last finger would be left drawing.
      if (touches.delete(e.pointerId) && !touches.size) this.beach.setPinching(false);
    };
    on<PointerEvent>(window, "pointerup", lift);
    on<PointerEvent>(window, "pointercancel", lift);
    let scale = 1;
    on(canvas, "gesturestart", (e) => {
      e.preventDefault();
      scale = 1;
    });
    on<Event & { scale: number }>(canvas, "gesturechange", (e) => {
      e.preventDefault();
      if (!touches.size && !this.hooks.reading()) this.zoomBy(scale / e.scale);
      scale = e.scale;
    });
  }

  unmount(): void {
    this.beach.setPinching(false);
    this.zoomButtons = [];
    this.detach?.();
    this.detach = null;
    this.map?.dispose();
    this.map = null;
    this.paused = false;
    this.beach.onTap = null;
    this.keys.clear();
    this.goal = null;
    this.jumping = -1;
    this.leap = null;
    this.vx = this.vz = 0;
    this.hint = null;
    this.post = null;
    if (this.flight) this.land(this.flight.to);
    this.flight = null;
    this.beach.canvasOpacity = 1;
  }

  /** Walks to a point; `arrive` runs once there, unless something interrupts. */
  goTo(x: number, z: number, arrive: (() => void) | null = null): void {
    // Never to a stop on the fence itself.
    let gx = x, gz = z;
    for (let i = 0; i < 3; i++) { // off one side of a corner can be onto the other
      const f = fromFence(gx, gz), off = Math.max(0, HOP_REACH + 0.04 - f.d);
      gx += f.nx * off;
      gz += f.nz * off;
    }
    // Nor inside anything, nor crouched under a board.
    const under = underBoard(gx, gz);
    if (under) gz = under.z + 0.22;
    for (const o of OBSTACLES) {
      const d = Math.hypot(gx - o.x, gz - o.z) || 1e-3, r = o.r + 0.03;
      if (d < r) [gx, gz] = [o.x + ((gx - o.x) / d) * r, o.z + ((gz - o.z) / d) * r];
    }
    gx = clamp(gx, BOUNDS.x0, BOUNDS.x1);
    gz = clamp(gz, BOUNDS.z0, BOUNDS.z1);
    const trip = Math.hypot(gx - this.x, gz - this.z);
    this.goal = { x: gx, z: gz, speed: clamp(trip / TRIP_SECONDS, WALK_SPEED, RUN_SPEED), arrive };
    this.stuck = 0;
    this.post = null;
  }

  /** Walks up to sign `i`. */
  goToSign(i: number, arrive: (() => void) | null = null): void {
    const s = WALK_SIGNS[i];
    if (!s) return;
    this.stop = i;
    const p = readingSpot(s);
    this.goTo(p.x, p.z, arrive);
  }

  /** Goes to a place picked on the map: on foot if it is right here. */
  travel(i: number, arrive: (() => void) | null = null): void {
    const to = spotOf(i);
    if (this.flight || Math.hypot(to.x - this.x, to.z - this.z) > 1.3) return this.fly(i, arrive);
    if (this.hooks.reading()) this.hooks.close();
    this.stop = Math.max(i, AT_START);
    this.goTo(to.x, to.z, arrive);
  }

  /**
   * To a far place: up and away, a fade while it is gone, and down again there.
   * The camera cuts rather than chasing it — a fast sweep across the beach is
   * the part that makes people queasy.
   */
  private fly(i: number, arrive: (() => void) | null): void {
    if (this.flight) {
      // Changed its mind on the way up; coming down is too late.
      if (this.flight.up) this.flight = { ...this.flight, to: i, arrive };
      return;
    }
    if (this.hooks.reading()) this.hooks.close();
    const dx = spotOf(i).x - this.x;
    this.goal = null;
    this.post = null;
    this.jumping = -1;
    this.leap = null;
    this.duck = 0;
    this.vx = this.vz = 0;
    this.flight = { up: true, t: 0, to: i, dir: Math.sign(dx) || 1, arrive };
  }

  /** Puts it, and the camera, at place `i`. */
  private land(i: number): void {
    const to = spotOf(i);
    this.x = to.x;
    this.z = to.z;
    this.stop = Math.max(i, AT_START);
    this.camX = this.x;
    this.camZ = this.z - LOOK_AHEAD;
    this.lift = this.wantedLift();
    this.hasWalked ||= i !== AT_START;
    this.bird.stand(this);
    this.placeCamera();
  }

  private stepFlight(dt: number): void {
    const f = this.flight!;
    f.t += dt;
    // Faces the way it is going, and seaward a little so its back is not to us.
    const l = Math.hypot(1, 0.35);
    this.hx = f.dir / l;
    this.hz = -0.35 / l;
    if (f.up) {
      const u = f.t / TAKEOFF;
      if (u > 0.5) this.beach.canvasOpacity = 0;
      const far = u * u * 1.5;
      this.pose(dt, 0.95 * u * u, Math.min(1, u * 5), far);
      if (u < 1 + 0.12 / TAKEOFF) return;
      this.flight = { ...f, up: false, t: 0 };
      this.land(f.to);
      this.beach.canvasOpacity = 1;
      this.pose(0, 0.8, 1, -1.1);
      return;
    }
    const u = Math.min(1, f.t / LANDING);
    const left = (1 - u) * (1 - u);
    this.pose(dt, 0.8 * left, u < 0.82 ? 1 : Math.max(0, (1 - u) / 0.18), -1.1 * left);
    if (u >= 1) {
      this.flight = null;
      this.bird.stand(this);
      f.arrive?.();
    }
  }

  /** Hands the body its place: `ahead` is how far off its spot along its way. */
  private pose(dt: number, alt: number, wing = 0, ahead = 0, moved = 0, crouch = 0): void {
    const water = this.beach.config.water;
    this.bird.update({
      x: this.x + this.hx * ahead,
      z: this.z + this.hz * ahead,
      hx: this.hx,
      hz: this.hz,
      speed: Math.hypot(this.vx, this.vz),
      moved,
      alt,
      wing,
      duck: this.duck,
      sit: Math.max(smooth(this.sit), crouch),
      ground: (z) => beachHeight(z, water),
    }, dt);
  }

  /** World z the water reaches at `x` right now: wave.glsl's waterY on dry
   *  sand, where the swell has tapered to nothing, solved for the ramp. */
  private waterEdge(x: number): number {
    const { water } = this.beach.config;
    const t = this.beach.elapsedSimulated;
    const lat = (Math.sin(x * 0.8 + t * 0.23) + 0.55 * Math.sin(x * 1.93 - t * 0.17 + 2.1)) * 0.645;
    const level = water.seaLevel + this.beach.waves.swashBody * water.surge * (1 + water.swashLateral * lat);
    return water.shoreZ + level / water.slope;
  }

  /** Left standing at the water's edge, it runs from each wave and follows it
   *  back down, which is what sanderlings do all day. */
  private dodgeWaves(): void {
    if (this.goal && !this.post) return;
    const edge = this.waterEdge(this.x);
    if (edge + DRY > this.z) {
      const post = this.post ?? { x: this.x, z: this.z };
      this.goTo(this.x + this.hx * 0.05, edge + DRY + 0.4);
      this.goal!.speed = 1.7;
      this.post = post;
    } else if (this.post && !this.goal && edge + DRY + 0.12 < this.post.z) {
      const { x, z } = this.post;
      this.goTo(x, z);
    }
  }

  private onKey(e: KeyboardEvent): void {
    if (this.paused || e.metaKey || e.ctrlKey || e.altKey) return;
    if (KEYS[e.code]) {
      e.preventDefault();
      if (this.hooks.reading()) this.hooks.close();
      this.goal = null;
      this.post = null;
      this.keys.add(e.code);
      return;
    }
    if (["Equal", "NumpadAdd", "Minus", "NumpadSubtract"].includes(e.code)) {
      if (!this.hooks.reading()) this.zoomBy(e.code === "Equal" || e.code === "NumpadAdd" ? 1 / ZOOM.step : ZOOM.step);
      return;
    }
    // On a focused link or button, these are that control's own.
    if ((e.target as Element | null)?.closest?.("a, button")) return;
    if (e.code === "Space") {
      e.preventDefault();
      this.jump();
    } else if (e.key === "Enter") {
      if (this.hooks.reading()) this.hooks.close();
      else if (this.near >= 0) this.hooks.open(this.near);
    }
  }

  /**
   * One flick, one sign. A trackpad keeps sending events for a second after
   * the fingers lift, so after a step the wheel is ignored until it goes quiet
   * or a full step's time has passed.
   */
  private onWheel(e: WheelEvent): void {
    if (this.paused) return;
    if (e.ctrlKey) {
      e.preventDefault(); // or the browser zooms the page as well
      const d = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      if (!this.hooks.reading()) this.zoomBy(Math.exp(clamp(d, -40, 40) * 0.008));
      return;
    }
    const now = performance.now();
    const quiet = now - this.wheelLast > 160;
    this.wheelLast = now;
    if (quiet) this.wheelSum = 0;
    if (now < this.wheelLock && !quiet) return;
    this.wheelSum += e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    if (Math.abs(this.wheelSum) < 40) return;
    const next = clamp(this.stop + Math.sign(this.wheelSum), -1, WALK_SIGNS.length - 1);
    this.wheelSum = 0;
    this.wheelLock = now + 1300;
    if (this.hooks.reading()) this.hooks.close();
    if (next < 0) {
      this.stop = -1;
      this.goTo(START.x, START.z);
      return;
    }
    // From one end of the beach to the other is a flight, not a walk.
    const to = spotOf(next);
    if (Math.hypot(to.x - this.x, to.z - this.z) > 6) this.travel(next);
    else this.goToSign(next);
  }

  update(dt: number): void {
    if (!this.detach) return;
    this.zoom += (this.zoomTo - this.zoom) * (1 - Math.exp(-9 * dt));
    if (this.goal || this.keys.size || this.flight) this.rising = true;
    if (this.rising) this.sit = Math.max(0, this.sit - dt / STAND);
    if (this.flight) {
      this.stepFlight(dt);
      this.near = -1;
      this.updateHint();
      return;
    }
    const held = this.hooks.reading() || this.paused;
    if (!held && !this.keys.size) this.dodgeWaves();
    let wx = 0;
    let wz = 0;
    let speed = WALK_SPEED;
    if (!held && this.keys.size) {
      for (const k of this.keys) {
        wx += KEYS[k]![0];
        wz += KEYS[k]![1];
      }
      const l = Math.hypot(wx, wz) || 1;
      wx /= l;
      wz /= l;
      speed = WALK_SPEED * 1.25;
    } else if (!held && this.goal) {
      const dx = this.goal.x - this.x;
      const dz = this.goal.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.03 || this.stuck > 0.6) {
        const { arrive } = this.goal;
        const there = d < 0.35;
        this.goal = null;
        if (there) arrive?.();
      } else {
        wx = dx / d;
        wz = dz / d;
        // Eases off over the last stretch rather than stopping dead.
        speed = Math.min(this.goal.speed, 0.25 + d * 5);
      }
    }

    // Up on its feet before it goes anywhere.
    if (this.sit > 0.25) wx = wz = 0;
    const going = wx !== 0 || wz !== 0;
    const px = this.x;
    const pz = this.z;
    let alt = 0;
    // Round what is in the way, or over it.
    if (going && !this.leap && this.jumping < 0) {
      const left = this.goal && !this.keys.size ? Math.hypot(this.goal.x - this.x, this.goal.z - this.z) : LOOK;
      const len = Math.min(LOOK, left), hit = this.inWay(wx, wz, len);
      // A bottle dead ahead is there to be jumped.
      const fun = hit?.top === LOW_TOP && left >= LOOK && Math.abs((hit.x - this.x) * wz - (hit.z - this.z) * wx) < 0.065;
      const way = hit ? this.steer(wx, wz, len) : ([wx, wz] as const);
      if ((fun || !way || this.blocked > 0.16) && this.leapOver(wx, wz)) { /* away */ }
      else if (way) [wx, wz] = way;
    }
    if (this.leap) {
      alt = this.stepLeap(dt);
      this.vx = (this.x - px) / Math.max(dt, 1e-3);
      this.vz = (this.z - pz) / Math.max(dt, 1e-3);
    } else {
      const k = 1 - Math.exp(-ACCEL * 1.6 * dt);
      this.vx += (wx * speed - this.vx) * k;
      this.vz += (wz * speed - this.vz) * k;
      this.x = clamp(this.x + this.vx * dt, BOUNDS.x0, BOUNDS.x1);
      this.z = clamp(this.z + this.vz * dt, BOUNDS.z0, BOUNDS.z1);
      if (this.jumping < 0) this.keepClear(2.5 * dt);
    }

    const moved = Math.hypot(this.x - px, this.z - pz);
    const slow = going && dt > 0 && !this.leap && moved / dt < Math.min(0.12, speed * 0.4);
    this.blocked = slow ? this.blocked + dt : 0;
    if (this.goal && !held) this.stuck = slow ? this.stuck + dt : 0;
    // Turns quickly, never snaps.
    if (moved > 1e-4) this.turn((this.x - px) / moved, (this.z - pz) / moved, 1 - Math.exp(-12 * dt));
    const over = this.overFence();
    if (this.hopping && !over) this.bird.stand(this);
    this.hopping = over > 0;
    const j = this.stepJump(dt);
    // Down before it is under the board, not once it is.
    const low = !this.leap && this.jumping < 0 && underBoard(this.x + this.vx * 0.09, this.z + this.vz * 0.09);
    this.duck += ((low || (this.duck > 0.02 && underBoard(this.x, this.z)) ? 1 : 0) - this.duck) * (1 - Math.exp(-24 * dt));
    this.pose(dt, Math.max(HOP_HEIGHT * over, j.alt, alt), Math.max(Math.min(1, over * 4), j.wing, this.leap ? 1 : 0), 0, moved, j.crouch);
    // Let go of the keys halfway over, or under a board: carry on out of it.
    if ((over || underBoard(this.x, this.z)) && !this.goal && !this.keys.size && !held && !this.leap) this.goTo(this.x, this.z);

    this.near = -1;
    let best = NEAR;
    WALK_SIGNS.forEach((s, i) => {
      const p = readingSpot(s);
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (d < best) {
        best = d;
        this.near = i;
      }
    });

    const ck = 1 - Math.exp(-CAMERA_EASE * dt);
    // A phone's frame is barely as wide as a sign and its sprite together, so
    // it centres on the pair of them.
    const at = WALK_SIGNS[this.near];
    const [l, right] = at ? wallOf(at) : [0, 0];
    const aside = ((l + right) / 2) * narrow(innerWidth / innerHeight);
    this.camX += (this.x + aside + this.vx * 0.2 - this.camX) * ck;
    this.camZ += (this.z - LOOK_AHEAD - this.camZ) * ck;
    this.lift += (this.wantedLift() - this.lift) * (1 - Math.exp(-1.8 * dt));
    this.placeCamera();
    this.updateHint();
  }

  /** 0 clear of the fence, 1 right over it. */
  private overFence(): number {
    return smooth(clamp((HOP_REACH - fromFence(this.x, this.z).d) / (HOP_REACH - 0.05), 0, 1));
  }

  private wantedLift(): number {
    const d = Math.hypot(this.x - START.x, this.z - START.z);
    return smooth(clamp((d - 0.25) / 1.0, 0, 1));
  }

  private placeCamera(): void {
    const cam = this.beach.camera;
    cam.target = [this.camX, beachHeight(this.camZ, this.beach.config.water), this.camZ];
    cam.azimuth = AZIMUTH;
    cam.elevation = LOW.elevation + (HIGH.elevation - LOW.elevation) * this.lift;
    const aspect = innerWidth / innerHeight;
    const low = openingDistance(aspect), high = HIGH.distance + 1.25 * narrow(aspect);
    cam.distance = (low + (high - low) * this.lift) * this.zoom;
  }

  /** Out of anything it has ended up in, `most` at a time so it never jerks. */
  private keepClear(most: number): void {
    for (const o of OBSTACLES) {
      const dx = this.x - o.x, dz = this.z - o.z, d = Math.hypot(dx, dz);
      if (d >= o.r || d < 1e-5) continue;
      const out = Math.min(o.r - d, most) / d;
      this.x += dx * out;
      this.z += dz * out;
    }
  }

  private updateHint(): void {
    if (!this.hasWalked && Math.hypot(this.x - START.x, this.z - START.z) > 0.5) this.hasWalked = true;
    document.documentElement.toggleAttribute("data-walked", this.lift > 0.25);
    if (!this.hint) return;
    const s = WALK_SIGNS[this.near];
    const text = this.hooks.reading()
      ? "" // a Close button stands here instead (mount.ts)
      : s && this.hasWalked && !this.goal && !this.flight && s.scroll
        ? "Tap the bottle to read it"
        : this.hasWalked
          ? (this.hasJumped || this.goal || this.keys.size || this.flight ? "" : TOUCH ? "Tap the bird to jump" : "Press space to jump")
          : "Tap the sand to walk. Drag to draw.";
    if (this.hint.textContent !== text) this.hint.textContent = text;
  }
}
