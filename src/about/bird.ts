/**
 * The sanderling's body: turns where the walker is into a pose.
 *
 * walker.ts decides where it goes; this decides what its legs, wings, head and
 * scarf do about it. The gait is driven by DISTANCE, not time, and a foot on
 * the ground stays at one point in the world until it lifts, so the feet do not
 * slide, save for a frame or two when a turn takes one out of reach. Sizes
 * match common/bird.glsl.
 */

import type { BirdProp } from "../gl/renderer";
import type { FootStamp } from "../sand/field";

const STANCE = 0.022;
const HIP_Y = 0.122;
const HIP_Z = -0.004;
/** Each half of the leg. */
const BONE = 0.073;
const REACH = 2 * BONE * 0.985;
/** How far the body comes down to sit: its belly rests just into the sand. */
const SIT = 0.113;

export interface BirdMotion {
  x: number;
  z: number;
  hx: number;
  hz: number;
  /** World units per second, and how far it went this frame. */
  speed: number;
  moved: number;
  /** Height above the sand, and wings open 0..1. */
  alt: number;
  wing: number;
  /** 0 upright, 1 flattened to get under something. */
  duck: number;
  /** 0 standing, 1 sat down on folded legs. */
  sit: number;
  /** Beach height at a world z. */
  ground(z: number): number;
}

interface Foot {
  side: -1 | 1;
  x: number;
  z: number;
  lift: number;
  /** Where the current step left from. */
  fromX: number;
  fromZ: number;
  swinging: boolean;
  /** How far through the swing it was when it left the ground. */
  from: number;
  /** Progress of a small settling step while standing, or -1. */
  settle: number;
}

const between = (a: number, b: number): number => a + (b - a) * Math.random();

const smooth = (t: number): number => t * t * (3 - 2 * t);
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

export class Bird {
  private phase = 0;
  private stepping = false;
  private time = 0;
  private idle = 0;
  private nextPeck = 5;
  private pitch = 0;
  private yaw = 0;
  private blown = 0;
  private flap = 0;
  /** A songbird's wingbeat: no two alike, in short bursts, with the wings shut
   *  for a moment between them, when it drops a little. Where in the beat it is,
   *  how fast and wide this one is, beats left of the burst, and seconds left of
   *  the pause after it. */
  private beat = { at: 0, rate: 60, wide: 1, left: 4, shut: 0 };
  /** How far open the beat leaves its wings, and how it is thrown about: up,
   *  to the side, and where to next. */
  private spread = 1;
  private toss = { up: 0, side: 0, to: 0 };
  private print: (FootStamp & { left: number }) | null = null;
  /** Prints still to press: the sand takes one at a time. */
  private landed: (FootStamp & { left: number })[] = [];
  private readonly feet: Foot[] = ([-1, 1] as const).map((side) => ({
    side, x: 0, z: 0, lift: 0, fromX: 0, fromZ: 0, swinging: false, from: 0, settle: -1,
  }));
  private pose: BirdProp | null = null;

  /** Both feet under the body, at once — after landing or a cut. */
  stand(m: { x: number; z: number; hx: number; hz: number }): void {
    for (const f of this.feet) {
      f.x = m.x - m.hz * STANCE * f.side;
      f.z = m.z + m.hx * STANCE * f.side;
      f.lift = 0;
      f.swinging = false;
      f.settle = -1;
    }
    this.phase = 0;
    this.idle = 0;
  }

  /** Down from a jump: both feet at once, pressed in deeper than a step. */
  land(m: { x: number; z: number; hx: number; hz: number }): void {
    this.stand(m);
    this.landed = this.feet.map((f) => ({ x: f.x, z: f.z, hx: m.hx, hz: m.hz, radius: 0.0125, depth: 0.32, left: 0.08 }));
    this.print = this.landed.shift()!;
  }

  update(m: BirdMotion, dt: number): void {
    this.time += dt;
    const flying = m.alt > 0.004;
    const walking = m.speed > 0.07 && !flying;
    this.idle = walking || flying ? 0 : this.idle + dt;
    if (this.print && (this.print.left -= dt) <= 0) this.print = this.landed.shift() ?? null;

    // Longer steps at speed, or the legs would have to blur.
    const stride = Math.min(0.155, 0.08 + 0.03 * m.speed);
    // Set off mid-stride: a foot planted under the body is halfway through its
    // time on the ground, and starting any earlier would drag it.
    if (walking && !this.stepping) this.phase = 0.25;
    this.stepping = walking;
    if (walking) this.phase = (this.phase + m.moved / (2 * stride)) % 1;
    for (const f of this.feet) this.stepFoot(f, m, walking, stride, dt);

    // Idle: a glance about after a few seconds, then now and then a peck.
    let wantPitch = walking ? 0.05 + 0.07 * m.speed : 0;
    let wantYaw = 0;
    const thrown = this.flutter(m, dt);
    if (flying) {
      wantPitch = this.beat.shut > 0 ? 0.2 : -0.04 + 0.05 * Math.sin(this.beat.at);
      wantYaw = 9 * this.toss.to;
    }
    // Sat facing the visitor, it mostly looks at them.
    if (m.sit > 0.5) wantYaw = Math.sin(this.idle * 0.45) < -0.8 ? 0.55 * Math.sign(Math.sin(this.idle * 0.225)) : 0;
    else if (this.idle > 2.5) wantYaw = 0.75 * Math.sign(Math.sin(this.idle * 1.1)) * (Math.sin(this.idle * 0.47) > -0.2 ? 1 : 0);
    // Sat down it only looks about: a peck from there would tip it on its face.
    if (!this.idle || m.sit > 0) this.nextPeck = this.idle + 4 + Math.random() * 3;
    const peck = this.idle - this.nextPeck;
    if (peck > 0) {
      wantYaw = 0;
      wantPitch = 1.1 - 0.3 * (0.5 + 0.5 * Math.cos(peck * 15));
      if (peck > 1.1) this.nextPeck = this.idle + 5 + Math.random() * 5;
    }
    wantPitch += (0.52 - wantPitch) * m.duck;
    wantYaw *= 1 - m.duck;
    this.pitch += (wantPitch - this.pitch) * (1 - Math.exp(-(m.duck > 0.1 || flying ? 24 : 11) * dt));
    this.yaw += (wantYaw - this.yaw) * (1 - Math.exp(-13 * dt));

    // The scarf's loose end hangs at the shoulder and streams out behind.
    this.blown += (clamp01(flying ? 1 : m.speed / 1.5) - this.blown) * (1 - Math.exp(-6 * dt));
    const b = this.blown;
    const flutter = Math.sin(this.time * (5 + 9 * b)) * (0.004 + 0.013 * b);

    const y = m.ground(m.z) + m.alt - SIT * Math.max(m.sit, 0.87 * m.duck) + this.toss.up * thrown;
    const aside = this.toss.side * thrown;
    const bob = walking ? Math.abs(Math.sin(this.phase * Math.PI * 2)) * 0.007 : 0;
    const local = (f: Foot): [number, number, number] => {
      if (flying) return [f.side * 0.016, 0.095 - 0.03 * (1 - m.wing), -0.085];
      const dx = f.x - m.x;
      const dz = f.z - m.z;
      return [-dx * m.hz + dz * m.hx, m.ground(f.z) + f.lift - y - bob, dx * m.hx + dz * m.hz];
    };
    const feet = this.feet.map(local);
    this.pose = {
      pos: [m.x - m.hz * aside, y + bob, m.z + m.hx * aside],
      dir: [m.hx, m.hz],
      pose: [this.pitch, this.yaw, m.wing * this.spread, this.flap],
      feet: feet.flat(),
      knees: feet.map((p, i) => knee(p, this.feet[i]!.side)).flat(),
      scarf: [
        0.03 + 0.006 * b + flutter,
        0.112 + 0.084 * b + flutter * 0.6 + 0.022 * m.sit,
        0.1 - 0.166 * b + 0.016 * m.sit,
        b,
      ],
    };
  }

  /** Beats the wings. Returns how freely it is thrown about by it: not at all
   *  near the ground, so it still lands where it should. */
  private flutter(m: BirdMotion, dt: number): number {
    const { beat, toss } = this;
    if (m.wing <= 0.02) {
      this.beat = { at: 0, rate: 62, wide: 1.1, left: 3 + Math.floor(Math.random() * 3), shut: 0 };
      this.spread = 1;
      this.flap = toss.up = toss.side = toss.to = 0;
      return 0;
    }
    if (beat.shut > 0) {
      beat.shut -= dt;
      if (beat.shut <= 0) [beat.at, beat.rate, beat.wide] = [0, 70, 1.2];
    } else if ((beat.at += beat.rate * dt) > 2 * Math.PI) {
      beat.at -= 2 * Math.PI;
      [beat.rate, beat.wide] = [between(42, 78), between(0.55, 1.15)];
      toss.to = between(-0.02, 0.02);
      if (--beat.left <= 0) [beat.left, beat.shut] = [2 + Math.floor(Math.random() * 4), between(0.06, 0.13)];
    }
    const shut = beat.shut > 0;
    // Down harder than up.
    const want = shut ? -0.25 : Math.sin(beat.at + 0.4 * Math.sin(beat.at)) * 0.85 * beat.wide + 0.15;
    this.flap += (want - this.flap) * (1 - Math.exp(-70 * dt));
    this.spread += ((shut ? 0.4 : 1) - this.spread) * (1 - Math.exp(-40 * dt));
    toss.up += ((shut ? -0.03 : 0.012 - 0.01 * Math.sin(beat.at)) - toss.up) * (1 - Math.exp(-16 * dt));
    toss.side += (toss.to - toss.side) * (1 - Math.exp(-14 * dt));
    return clamp01((m.alt - 0.03) / 0.12);
  }

  private stepFoot(f: Foot, m: BirdMotion, walking: boolean, stride: number, dt: number): void {
    const restX = m.x - m.hz * STANCE * f.side;
    const restZ = m.z + m.hx * STANCE * f.side;
    if (walking) {
      f.settle = -1;
      const ph = (this.phase + (f.side > 0 ? 0.5 : 0)) % 1;
      if (ph < 0.5) {
        if (f.swinging) {
          // Down: this is where the print goes.
          f.swinging = false;
          f.lift = 0;
          this.print = { x: f.x, z: f.z, hx: m.hx, hz: m.hz, radius: 0.0105, depth: 0.2, left: 0.13 };
        }
      } else {
        const raw = (ph - 0.5) * 2;
        if (!f.swinging) {
          f.swinging = true;
          f.from = Math.min(raw, 0.9);
          f.fromX = f.x;
          f.fromZ = f.z;
        }
        const s = clamp01((raw - f.from) / (1 - f.from));
        // Aims half a step ahead of where the body will be when it lands.
        const ahead = stride * 0.5 + (1 - raw) * stride;
        f.x = f.fromX + (restX + m.hx * ahead - f.fromX) * smooth(s);
        f.z = f.fromZ + (restZ + m.hz * ahead - f.fromZ) * smooth(s);
        f.lift = Math.sin(Math.PI * s) * 0.024;
      }
      // A sharp turn can leave a planted foot out of the leg's reach.
      const d = Math.hypot(f.x - restX, f.z - restZ);
      if (d > 0.12) {
        f.x = restX + ((f.x - restX) / d) * 0.12;
        f.z = restZ + ((f.z - restZ) / d) * 0.12;
      }
      return;
    }
    // Standing: one quick step to get a stray foot back under the body.
    f.swinging = false;
    if (f.settle < 0) {
      f.lift = Math.max(0, f.lift - dt * 0.2);
      if (Math.hypot(f.x - restX, f.z - restZ) < 0.018) return;
      f.settle = 0;
      f.fromX = f.x;
      f.fromZ = f.z;
    }
    f.settle = Math.min(1, f.settle + dt / 0.16);
    f.x = f.fromX + (restX - f.fromX) * smooth(f.settle);
    f.z = f.fromZ + (restZ - f.fromZ) * smooth(f.settle);
    f.lift = Math.sin(Math.PI * f.settle) * 0.014;
    if (f.settle >= 1) {
      f.settle = -1;
      f.lift = 0;
    }
  }

  get prop(): BirdProp | null {
    return this.pose;
  }

  get stamp(): FootStamp | null {
    return this.print;
  }
}

/** Two equal bones from hip to foot, bending backward the way a bird's do. */
function knee(foot: [number, number, number], side: number): [number, number, number] {
  const hip = [side * 0.02, HIP_Y, HIP_Z];
  const v = [0, 1, 2].map((k) => foot[k]! - hip[k]!);
  const d = Math.max(1e-4, Math.hypot(v[0]!, v[1]!, v[2]!));
  // Too far to reach: the foot is what gives, not the leg.
  if (d > REACH) for (let k = 0; k < 3; k++) foot[k] = hip[k]! + (v[k]! / d) * REACH;
  const u = v.map((c) => c / d);
  const half = Math.min(d, REACH) / 2;
  // Backward (-z), made square to the leg.
  const bend = [u[2]! * u[0]!, u[2]! * u[1]!, u[2]! * u[2]! - 1];
  const bl = Math.hypot(bend[0]!, bend[1]!, bend[2]!) || 1;
  const out = Math.sqrt(Math.max(0, BONE * BONE - half * half));
  return [0, 1, 2].map((k) => hip[k]! + u[k]! * half + (bend[k]! / bl) * out) as [number, number, number];
}
