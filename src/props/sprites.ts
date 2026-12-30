/**
 * Stands a clay sprite beside each sign and brings it to life when the bird
 * comes near (models.ts has the models themselves).
 *
 * A sprite's clock only runs while the bird is close, easing in and out, so
 * it slows to a stop where it is rather than jumping back to rest. Only the
 * ones by the signs in view are drawn, and each is modelled the first time it
 * is needed.
 */

import type { PropDraw, PropScene } from "../gl/props";
import type { FootStamp } from "../sand/field";
import { WALK_SIGNS, type WalkSign } from "../about/layout";
import { MILESTONES } from "../about/milestones";
import { MAX_SIGNS, type SignProp } from "../about/sign";
import { AZIMUTH } from "../about/walker";
import { timber } from "./signs";
import { CAR_SPIN, SPRITES, type Sprite } from "./models";
import { matrix, multiply, type Mat } from "./shape";

/** Beach units to one of a model's. */
const SCALE = 0.2;
/** The timeline's signs stand closer together, so theirs are a little smaller. */
const SCALE_TRAIL = 0.175;
/** Beside the sign, on the side its scroll does not hang. */
const BESIDE = { x: -0.42, z: 0.1 };
/** The bird this close to a sign wakes its sprite. */
const WAKE = 1.0;
/** Pressed a little into the sand, so ripples do not show under it. */
const SINK = 0.012;

/** The car's lap round whoever is reading its sign, and its parking spot on it. */
const LAP = { rx: 0.52, rz: 0.29, speed: CAR_SPIN * 0.165 * SCALE, park: Math.PI };

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

interface Placed {
  key: string;
  sign: WalkSign;
  x: number;
  z: number;
  scale: number;
  turn: number;
  model: Sprite | null;
  time: number;
  /** 0 asleep, 1 awake. */
  awake: number;
}

const keyOf = (s: WalkSign): string =>
  s.milestone === undefined ? (s.path?.replace("/work/", "") ?? "") : MILESTONES[s.milestone]!.id;

export class SpriteYard {
  private readonly placed: Placed[] = WALK_SIGNS.flatMap((sign) => {
    const key = keyOf(sign);
    if (!SPRITES[key]) return [];
    return [{
      key, sign, x: sign.x + BESIDE.x, z: sign.z + BESIDE.z,
      scale: sign.milestone === undefined ? SCALE : SCALE_TRAIL,
      // Facing the camera, turned a little toward the reader.
      turn: Math.PI / 2 - AZIMUTH + 0.28,
      model: null, time: 0, awake: 0,
    }];
  });
  /** The car: how far round its lap, how fast, and which wheel marks the sand next. */
  private lap = LAP.park;
  private speed = 0;
  private wheel = 0;
  private track: FootStamp | null = null;

  constructor(private readonly ground: (z: number) => number) {}

  update(dt: number, bird: { x: number; z: number }): void {
    for (const p of this.placed) {
      const near = Math.hypot(bird.x - p.sign.x, bird.z - p.sign.z - 0.4) < WAKE;
      p.awake += ((near ? 1 : 0) - p.awake) * (1 - Math.exp(-3 * dt));
      if (p.awake < 0.004) p.awake = 0;
      if (p.key === "car") this.drive(p, dt, bird, near);
      else p.time += dt * p.awake;
    }
  }

  /** Laps while the bird is near, then carries on round to park. */
  private drive(p: Placed, dt: number, bird: { x: number; z: number }, near: boolean): void {
    const cx = p.sign.x, cz = p.sign.z + 0.5;
    const rate = Math.hypot(LAP.rx * Math.sin(this.lap), LAP.rz * Math.cos(this.lap));
    const left = (((LAP.park - this.lap) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    let want = near ? LAP.speed : Math.min(LAP.speed, left * rate * 3);
    if (!near && left < 0.01) want = 0;
    // The lidar is not for show: it stops for a bird in the road.
    const dx = -LAP.rx * Math.sin(this.lap) / rate, dz = LAP.rz * Math.cos(this.lap) / rate;
    const bx = bird.x - p.x, bz = bird.z - p.z;
    const ahead = bx * dx + bz * dz;
    if (ahead > 0 && ahead < 0.32 && Math.abs(bx * dz - bz * dx) < 0.13) want = 0;
    this.speed += (want - this.speed) * (1 - Math.exp(-(want < this.speed ? 9 : 2.5) * dt));
    const go = this.speed * dt;
    this.lap += go / rate;
    p.time += go / (CAR_SPIN * 0.165 * p.scale) + (near ? 1e-6 : 0);
    p.x = cx + LAP.rx * Math.cos(this.lap);
    p.z = cz + LAP.rz * Math.sin(this.lap);
    p.turn = Math.atan2(dx, dz);
    // One mark a frame is all the sand takes, so the back wheels take turns.
    this.track = null;
    if (this.speed < 0.02) return;
    this.wheel = -this.wheel || 1;
    const w = this.wheel * 0.31 * p.scale, back = -0.32 * p.scale;
    this.track = { x: p.x + dx * back + dz * w, z: p.z + dz * back - dx * w, hx: 0, hz: 0, radius: 0.011, depth: 0.14 };
  }

  /** The car's tyre mark this frame. */
  get stamp(): FootStamp | null {
    return this.track;
  }

  /** What to draw from here: the signs in view, and their sprites. */
  scene(x: number, z: number, signs: readonly SignProp[]): PropScene {
    const cost = (p: Placed) => Math.hypot((p.sign.x - x) * 1.6, p.sign.z - z);
    const near = this.placed.filter((p) => Math.abs(p.sign.x - x) < 3.6).sort((a, b) => cost(a) - cost(b)).slice(0, MAX_SIGNS);
    const draws: PropDraw[] = signs.flatMap(timber);
    const feet: PropScene["feet"] = [];
    for (const p of near) {
      const m = (p.model ??= SPRITES[p.key]!());
      const base = matrix([p.x, this.ground(p.z) - SINK, p.z], [0, p.turn, 0], p.scale);
      if (m.still) draws.push({ shape: m.still, model: base });
      const poses: Mat[] = m.pose?.(p.time) ?? [];
      m.moving?.forEach((shape, i) => draws.push({ shape, model: multiply(base, poses[i]!) }));
      feet.push([p.x, p.z, clamp(m.foot * p.scale, 0.02, 0.2), 0.55]);
    }
    return { draws, feet };
  }
}
