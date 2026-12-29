/**
 * The avatar test (?walk=avatar): a plain capsule that walks the beach.
 *
 * Deliberately not a character yet. The question this answers is whether
 * walking up to a sign and reading it feels good, which depends on speed,
 * camera and controls — a nicer model would only hide the answer.
 *
 *   tap / click sand   walk there       (drag still draws; see Beach.onTap)
 *   tap a sign         walk up and open it (mount.ts)
 *   arrows / WASD      walk
 *   Enter              open the sign being stood at
 *   wheel              guided walk, one sign per flick
 *   [data-jump] links  short fade, then there
 *
 * The camera keeps ONE heading and moves slowly: a follow camera that swings
 * round behind the character is the usual cause of motion sickness, and the
 * signs only face one way.
 */

import type { AvatarProp } from "../gl/renderer";
import { DEFAULT_CAMERA, type Beach } from "../beach";
import { DEFAULT_SCROLL } from "../scroll";
import { beachHeight } from "../sand/params";
import { BOUNDS, START, WALK_SIGNS, readingSpot } from "./layout";

/** World units per second. Long trips run, so none takes much over 3s. */
const WALK_SPEED = 1.15;
const RUN_SPEED = 2.6;
const TRIP_SECONDS = 2.6;
const ACCEL = 7;

const HEIGHT = 0.28;
const RADIUS = 0.055;
/** How far the body sits into the sand, hiding the baked ripples under it. */
const SINK = 0.02;

const STRIDE = 0.13;
const STANCE = 0.05;

/** Low for the opening (the view the name was composed in), higher once off. */
const LOW = { elevation: DEFAULT_CAMERA.elevation, distance: DEFAULT_CAMERA.distance };
const HIGH = { elevation: 0.42, distance: 3.0 };
/** The look point sits this far seaward of the avatar. */
const LOOK_AHEAD = 0.5;
const CAMERA_EASE = 3.2;

/** A sign this close is the one being stood at. */
const NEAR = 0.75;
/** Half width of a board, and the clearance the avatar keeps from it. */
const BOARD = 0.2;
const CLEAR = 0.1;

const KEYS: Record<string, [number, number]> = {
  ArrowUp: [0, -1], KeyW: [0, -1],
  ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0],
  ArrowRight: [1, 0], KeyD: [1, 0],
};

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const smooth = (t: number): number => t * t * (3 - 2 * t);

export interface WalkerHooks {
  /** Open sign `i` (a scroll or a page). */
  open(i: number): void;
  /** A milestone scroll is being read: hold still. */
  reading(): boolean;
  /** Stop reading. */
  close(): void;
}

export class Walker {
  x = START.x;
  z = START.z;
  private vx = 0;
  private vz = 0;
  /** Unit heading; toward the sea to begin with. */
  private hx = 0;
  private hz = -1;

  private goal: { x: number; z: number; speed: number; arrive: (() => void) | null } | null = null;
  private stuck = 0;
  private keys = new Set<string>();

  private camX = START.x;
  private camZ = START.z - LOOK_AHEAD;
  private lift = 0;

  private walked = 0;
  private foot = 1;
  private plant: { x: number; z: number; for: number } = { x: 0, z: 0, for: 0 };

  /** Where the guided walk is: an index into WALK_SIGNS, -1 at the start. */
  private stop = -1;
  private wheelSum = 0;
  private wheelLast = 0;
  private wheelLock = 0;

  /** The sign being stood at, or -1. */
  near = -1;
  private hasWalked = false;
  private hint: HTMLElement | null = null;
  private jumping = false;
  private detach: (() => void) | null = null;

  constructor(private readonly beach: Beach, private readonly hooks: WalkerHooks) {
    beach.avatarProp = () => this.prop();
    beach.footStamp = () =>
      this.plant.for > 0 ? { x: this.plant.x, z: this.plant.z, radius: 0.034, depth: 0.2 } : null;
    beach.walkControls = true;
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
    on<WheelEvent>(window, "wheel", (e) => this.onWheel(e));
    container.querySelectorAll<HTMLElement>("[data-jump]").forEach((el) => {
      on(el, "click", () => this.jump(Number(el.dataset.jump)));
    });
    this.beach.onTap = (x, z) => {
      if (!this.hooks.reading()) this.goTo(x, z);
    };
    this.detach = () => offs.forEach((off) => off());
  }

  unmount(): void {
    this.detach?.();
    this.detach = null;
    this.beach.onTap = null;
    this.keys.clear();
    this.goal = null;
    this.vx = this.vz = 0;
    this.hint = null;
    this.beach.canvasOpacity = 1;
  }

  /** Walks to a point; `arrive` runs once there, unless something interrupts. */
  goTo(x: number, z: number, arrive: (() => void) | null = null): void {
    const gx = clamp(x, BOUNDS.x0, BOUNDS.x1);
    const gz = clamp(z, BOUNDS.z0, BOUNDS.z1);
    const trip = Math.hypot(gx - this.x, gz - this.z);
    this.goal = { x: gx, z: gz, speed: clamp(trip / TRIP_SECONDS, WALK_SPEED, RUN_SPEED), arrive };
    this.stuck = 0;
  }

  /** Walks up to sign `i`. */
  goToSign(i: number, arrive: (() => void) | null = null): void {
    const s = WALK_SIGNS[i];
    if (!s) return;
    this.stop = i;
    const p = readingSpot(s);
    this.goTo(p.x, p.z, arrive);
  }

  /** The jump links: fade out, stand somewhere else, fade in. -1 = the start. */
  private jump(i: number): void {
    if (this.jumping) return;
    if (this.hooks.reading()) this.hooks.close();
    const s = WALK_SIGNS[i];
    const to = s ? readingSpot(s) : START;
    this.jumping = true;
    this.goal = null;
    this.beach.canvasOpacity = 0;
    setTimeout(() => {
      this.x = to.x;
      this.z = to.z;
      this.vx = this.vz = 0;
      this.hx = 0;
      this.hz = -1;
      this.plant.for = 0;
      this.stop = i;
      this.camX = this.x;
      this.camZ = this.z - LOOK_AHEAD;
      this.lift = this.wantedLift();
      this.hasWalked ||= i >= 0;
      this.placeCamera();
      this.beach.canvasOpacity = 1;
      this.jumping = false;
    }, 220);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (KEYS[e.code]) {
      e.preventDefault();
      if (this.hooks.reading()) this.hooks.close();
      this.goal = null;
      this.keys.add(e.code);
      return;
    }
    // Enter on a focused link or button is that control's own.
    if (e.key === "Enter" && !(e.target as Element | null)?.closest?.("a, button")) {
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
    if (e.ctrlKey) return; // pinch zoom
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
    } else this.goToSign(next);
  }

  update(dt: number): void {
    if (!this.detach) return;
    const held = this.hooks.reading() || this.jumping;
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

    const k = 1 - Math.exp(-ACCEL * 1.6 * dt);
    this.vx += (wx * speed - this.vx) * k;
    this.vz += (wz * speed - this.vz) * k;
    const px = this.x;
    const pz = this.z;
    this.x = clamp(this.x + this.vx * dt, BOUNDS.x0, BOUNDS.x1);
    this.z = clamp(this.z + this.vz * dt, BOUNDS.z0, BOUNDS.z1);
    this.avoidSigns(dt, speed, wx !== 0 || wz !== 0);

    const moved = Math.hypot(this.x - px, this.z - pz);
    if (this.goal && dt > 0) this.stuck = moved / dt < 0.12 ? this.stuck + dt : 0;
    if (moved > 1e-4) {
      // Turns quickly, never snaps.
      const t = 1 - Math.exp(-12 * dt);
      this.hx += ((this.x - px) / moved - this.hx) * t;
      this.hz += ((this.z - pz) / moved - this.hz) * t;
      const l = Math.hypot(this.hx, this.hz) || 1;
      this.hx /= l;
      this.hz /= l;
    }
    this.step(moved, dt);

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
    this.camX += (this.x + this.vx * 0.2 - this.camX) * ck;
    this.camZ += (this.z - LOOK_AHEAD - this.camZ) * ck;
    this.lift += (this.wantedLift() - this.lift) * (1 - Math.exp(-1.8 * dt));
    this.placeCamera();
    this.updateHint();
  }

  private wantedLift(): number {
    const d = Math.hypot(this.x - START.x, this.z - START.z);
    return smooth(clamp((d - 0.25) / 1.0, 0, 1));
  }

  private placeCamera(): void {
    const cam = this.beach.camera;
    cam.target = [this.camX, beachHeight(this.camZ, this.beach.config.water), this.camZ];
    // The heading the default page opens on, which the name is centred for.
    cam.azimuth = DEFAULT_CAMERA.azimuth - DEFAULT_SCROLL.arc / 2;
    cam.elevation = LOW.elevation + (HIGH.elevation - LOW.elevation) * this.lift;
    cam.distance = LOW.distance + (HIGH.distance - LOW.distance) * this.lift;
  }

  /**
   * Boards are walls as wide as they are drawn. Pushed out of one, the avatar
   * also slides toward its nearer end, so a path straight through a sign goes
   * round it instead of stopping against it.
   */
  private avoidSigns(dt: number, speed: number, walking: boolean): void {
    for (const s of WALK_SIGNS) {
      const nx = clamp(this.x, s.x - BOARD, s.x + BOARD);
      const dx = this.x - nx;
      const dz = this.z - s.z;
      const d = Math.hypot(dx, dz);
      if (d >= CLEAR) continue;
      if (d < 1e-4) {
        this.z = s.z + CLEAR;
        continue;
      }
      this.x = nx + (dx / d) * CLEAR;
      this.z = s.z + (dz / d) * CLEAR;
      if (walking) this.x += (this.x >= s.x ? 1 : -1) * speed * dt;
    }
  }

  /** Prints are placed by distance walked, so feet never slide. */
  private step(moved: number, dt: number): void {
    this.walked += moved;
    this.plant.for -= dt;
    if (this.walked < STRIDE) return;
    this.walked %= STRIDE;
    this.foot = -this.foot;
    this.plant = {
      x: this.x - this.hz * STANCE * this.foot,
      z: this.z + this.hx * STANCE * this.foot,
      for: 0.14,
    };
  }

  private updateHint(): void {
    if (!this.hasWalked && Math.hypot(this.x - START.x, this.z - START.z) > 0.5) this.hasWalked = true;
    document.documentElement.toggleAttribute("data-walked", this.lift > 0.25);
    if (!this.hint) return;
    const s = WALK_SIGNS[this.near];
    const text = this.hooks.reading()
      ? "Tap anywhere to close"
      : s && this.hasWalked && !this.goal && (s.href || s.milestone !== undefined)
        ? "Tap the sign to open it"
        : this.hasWalked
          ? ""
          : "Tap the sand to walk. Drag to draw.";
    if (this.hint.textContent !== text) this.hint.textContent = text;
  }

  private prop(): AvatarProp {
    const y = beachHeight(this.z, this.beach.config.water) - SINK;
    const speed = Math.hypot(this.vx, this.vz);
    const bob = Math.abs(Math.sin((this.walked / STRIDE) * Math.PI)) * 0.014 * Math.min(1, speed);
    const lean = 0.035 * speed;
    return {
      base: [this.x, y + RADIUS + bob, this.z],
      top: [this.x + this.hx * lean, y + HEIGHT - RADIUS + bob, this.z + this.hz * lean],
      radius: RADIUS,
    };
  }
}
