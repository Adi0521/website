/**
 * Walking the beach as the bird: input, movement, camera.
 *
 * What its body does about it is bird.ts. Here is where it goes:
 *
 *   tap / click sand   walk there       (drag still draws; see Beach.onTap)
 *   tap a sign         walk up and open it (mount.ts)
 *   arrows / WASD      walk
 *   Enter              open the sign being stood at
 *   wheel              guided walk, one sign per flick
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
import { BOUNDS, START, WALK_SIGNS, readingSpot } from "./layout";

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
  return LOW.distance + 1.3 * clamp((1.05 - aspect) / 0.55, 0, 1);
}
/** The heading the default page opens on, which the name is centred for. */
const AZIMUTH = DEFAULT_CAMERA.azimuth - DEFAULT_SCROLL.arc / 2;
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

  private readonly bird = new Bird();
  /** In the air between two places: which half, how long, which way. */
  private flight: { up: boolean; t: number; to: number; dir: number } | null = null;
  /** Where it was standing when a wave chased it off; it goes back after. */
  private post: { x: number; z: number } | null = null;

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
    on<WheelEvent>(window, "wheel", (e) => this.onWheel(e));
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
      if (!this.hooks.reading()) this.goTo(x, z);
    };
    this.detach = () => offs.forEach((off) => off());
  }

  unmount(): void {
    this.detach?.();
    this.detach = null;
    this.map?.dispose();
    this.map = null;
    this.paused = false;
    this.beach.onTap = null;
    this.keys.clear();
    this.goal = null;
    this.vx = this.vz = 0;
    this.hint = null;
    this.post = null;
    if (this.flight) this.land(this.flight.to);
    this.flight = null;
    this.beach.canvasOpacity = 1;
  }

  /** Walks to a point; `arrive` runs once there, unless something interrupts. */
  goTo(x: number, z: number, arrive: (() => void) | null = null): void {
    const gx = clamp(x, BOUNDS.x0, BOUNDS.x1);
    const gz = clamp(z, BOUNDS.z0, BOUNDS.z1);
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
  private travel(i: number): void {
    const s = WALK_SIGNS[i];
    const to = s ? readingSpot(s) : START;
    if (Math.hypot(to.x - this.x, to.z - this.z) > 1.3) this.fly(i);
    else if (s) this.goToSign(i);
    else {
      this.stop = -1;
      this.goTo(START.x, START.z);
    }
  }

  /**
   * To a far place: up and away, a fade while it is gone, and down again there.
   * The camera cuts rather than chasing it — a fast sweep across the beach is
   * the part that makes people queasy.
   */
  private fly(i: number): void {
    if (this.flight) return;
    if (this.hooks.reading()) this.hooks.close();
    const s = WALK_SIGNS[i];
    const dx = (s ? s.x : START.x) - this.x;
    this.goal = null;
    this.post = null;
    this.vx = this.vz = 0;
    this.flight = { up: true, t: 0, to: i, dir: Math.sign(dx) || 1 };
  }

  /** Puts it, and the camera, at place `i`. */
  private land(i: number): void {
    const s = WALK_SIGNS[i];
    const to = s ? readingSpot(s) : START;
    this.x = to.x;
    this.z = to.z;
    this.stop = i;
    this.camX = this.x;
    this.camZ = this.z - LOOK_AHEAD;
    this.lift = this.wantedLift();
    this.hasWalked ||= i >= 0;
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
    }
  }

  /** Hands the body its place: `ahead` is how far off its spot along its way. */
  private pose(dt: number, alt: number, wing = 0, ahead = 0, moved = 0): void {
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
      sit: smooth(this.sit),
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
    if (this.paused || e.ctrlKey) return; // ctrl: pinch zoom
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

    const k = 1 - Math.exp(-ACCEL * 1.6 * dt);
    this.vx += (wx * speed - this.vx) * k;
    this.vz += (wz * speed - this.vz) * k;
    const px = this.x;
    const pz = this.z;
    this.x = clamp(this.x + this.vx * dt, BOUNDS.x0, BOUNDS.x1);
    this.z = clamp(this.z + this.vz * dt, BOUNDS.z0, BOUNDS.z1);
    this.avoidSigns(dt, speed, wx !== 0 || wz !== 0);

    const moved = Math.hypot(this.x - px, this.z - pz);
    if (this.goal && dt > 0 && this.sit <= 0.25) this.stuck = moved / dt < 0.12 ? this.stuck + dt : 0;
    if (moved > 1e-4) {
      // Turns quickly, never snaps.
      const t = 1 - Math.exp(-12 * dt);
      this.hx += ((this.x - px) / moved - this.hx) * t;
      this.hz += ((this.z - pz) / moved - this.hz) * t;
      const l = Math.hypot(this.hx, this.hz) || 1;
      this.hx /= l;
      this.hz /= l;
    }
    this.pose(dt, 0, 0, 0, moved);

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
    cam.azimuth = AZIMUTH;
    cam.elevation = LOW.elevation + (HIGH.elevation - LOW.elevation) * this.lift;
    const low = openingDistance(innerWidth / innerHeight);
    cam.distance = low + (HIGH.distance - low) * this.lift;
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

  private updateHint(): void {
    if (!this.hasWalked && Math.hypot(this.x - START.x, this.z - START.z) > 0.5) this.hasWalked = true;
    document.documentElement.toggleAttribute("data-walked", this.lift > 0.25);
    if (!this.hint) return;
    const s = WALK_SIGNS[this.near];
    const text = this.hooks.reading()
      ? "Tap anywhere to close"
      : s && this.hasWalked && !this.goal && !this.flight && (s.href || s.milestone !== undefined)
        ? "Tap the sign to open it"
        : this.hasWalked
          ? ""
          : "Tap the sand to walk. Drag to draw.";
    if (this.hint.textContent !== text) this.hint.textContent = text;
  }
}
