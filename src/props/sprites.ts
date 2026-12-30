/**
 * Stands a clay sprite beside each sign and brings it to life when the bird
 * comes near (models.ts has the models themselves).
 *
 * A sprite's clock only runs while the bird is close. Left alone, it finishes
 * what it was doing before it stops, and anything in the air falls. Only the
 * ones by the signs in view are drawn, and each is modelled the first time it
 * is needed.
 */

import type { PropDraw, PropScene } from "../gl/props";
import type { FootStamp } from "../sand/field";
import { WALK_SIGNS, type WalkSign } from "../about/layout";
import { MILESTONES } from "../about/milestones";
import { MAX_SIGNS, type SignProp } from "../about/sign";
import { bottle } from "./bottle";
import { timber } from "./signs";
import { CAR_SPIN, SPRITES, type Sprite } from "./models";
import { BESIDE, SCALE, TURN } from "./place";
import { ball, matrix, multiply, type Mat, type Shape } from "./shape";

/** The timeline's signs stand closer together, so theirs are a little smaller. */
const SCALE_TRAIL = 0.175;
/** The bird this close to a sign wakes its sprite. */
const WAKE = 1.0;
/** Pressed a little into the sand, so ripples do not show under it. */
const SINK = 0.012;

/** The car's lap round whoever is reading its sign, and its parking spot on it. */
const LAP = { rx: 0.56, rz: 0.29, z: 0.56, park: Math.PI };
/** Flat out down the straights, and round the ends sideways. */
const FAST = 0.46, CORNER = 0.3, SLIP = 0.78;
/** On the straight nearest the viewer: one trick a lap, then a lap off. Seconds. */
const TRICKS = [["jump", 0.62], ["none", 0], ["spin", 0.8], ["wheelie", 1.1], ["none", 0]] as const;
/** Where on the lap a trick starts. */
const CUE = 1.05;
const GRAVITY = 9.5;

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
  /** Left alone and come to a stopping place, so it stays stopped. */
  settled: boolean;
  /** Height of whatever it throws about, 0 on the sand to 1, and its fall. */
  lift: number;
  fall: number;
}

/** A clod of sand off the car's wheels. */
interface Clod { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; size: number }
const CLOD: Shape = ball(1, 0xcdb98f, { sand: true });
/** Seconds a clod lasts. */
const CLOD_LIFE = 0.55;

const keyOf = (s: WalkSign): string =>
  s.milestone === undefined ? (s.path?.replace("/work/", "") ?? "") : MILESTONES[s.milestone]!.id;

export class SpriteYard {
  private readonly placed: Placed[] = WALK_SIGNS.flatMap((sign) => {
    const key = keyOf(sign);
    if (!SPRITES[key]) return [];
    return [{
      key, sign, x: sign.x + BESIDE.x, z: sign.z + BESIDE.z,
      scale: sign.milestone === undefined ? SCALE : SCALE_TRAIL,
      turn: TURN,
      model: null, time: 0, awake: 0, settled: true, lift: 0, fall: 0,
    }];
  });
  /** The car: how far round its lap, how fast, and which wheel marks the sand next. */
  private lap = LAP.park;
  private speed = 0;
  private wheel = 0;
  private track: FootStamp | null = null;
  /** Nose out of line with the way it is going, and how hard it is drifting. */
  private slip = 0;
  /** Which trick comes next, and seconds into the one it is doing, or -1. */
  private trick = 0;
  private act = -1;
  private readonly clods: Clod[] = [];

  constructor(private readonly ground: (z: number) => number) {}

  update(dt: number, bird: { x: number; z: number }): void {
    for (const c of this.clods) {
      c.age += dt;
      c.vy -= 3.2 * dt;
      c.x += c.vx * dt;
      c.z += c.vz * dt;
      c.y = Math.max(0, c.y + c.vy * dt);
    }
    while (this.clods[0] && this.clods[0].age > CLOD_LIFE) this.clods.shift();
    for (const p of this.placed) {
      const near = Math.hypot(bird.x - p.sign.x, bird.z - p.sign.z - 0.4) < WAKE;
      if (p.key === "car") {
        this.drive(p, dt, bird, near);
        continue;
      }
      if (near) p.settled = false;
      else if (p.model?.rests?.(p.time) ?? true) p.settled = true;
      p.awake += ((p.settled ? 0 : 1) - p.awake) * (1 - Math.exp(-(p.settled ? 6 : 3) * dt));
      if (p.settled && p.awake < 0.004) p.awake = 0;
      p.time += dt * p.awake;
      if (near) {
        p.fall = 0;
        p.lift = Math.min(1, p.lift + dt / 0.9);
      } else if (p.lift > 0 || p.fall < 0) {
        p.fall += GRAVITY * dt;
        p.lift -= p.fall * dt;
        if (p.lift <= 0) {
          p.lift = 0;
          p.fall = p.fall > 0.8 ? -0.35 * p.fall : 0;
        }
      }
    }
  }

  /** Laps while the bird is near, sliding round the ends and showing off on
   *  the front straight, then carries on round to park. */
  private drive(p: Placed, dt: number, bird: { x: number; z: number }, near: boolean): void {
    const cx = p.sign.x, cz = p.sign.z + LAP.z, turn = 2 * Math.PI;
    const rate = Math.hypot(LAP.rx * Math.sin(this.lap), LAP.rz * Math.cos(this.lap));
    const left = (((LAP.park - this.lap) % turn) + turn) % turn;
    const end = Math.cos(this.lap) ** 2;
    const top = FAST + (CORNER - FAST) * end;
    let want = near ? top : Math.min(top, left * rate * 3);
    if (!near && left < 0.01) want = 0;
    // The lidar is not for show: it stops for a bird in the road.
    const dx = -LAP.rx * Math.sin(this.lap) / rate, dz = LAP.rz * Math.cos(this.lap) / rate;
    const bx = bird.x - p.x, bz = bird.z - p.z;
    const ahead = bx * dx + bz * dz;
    if (ahead > 0 && ahead < 0.34 && Math.abs(bx * dz - bz * dx) < 0.13 && this.act < 0) want = 0;
    this.speed += (want - this.speed) * (1 - Math.exp(-(want < this.speed ? 9 : 2.5) * dt));
    const go = this.speed * dt;
    const was = ((this.lap % turn) + turn) % turn;
    this.lap += go / rate;
    p.time += go / (CAR_SPIN * 0.165 * p.scale) + (near ? 1e-6 : 0);

    // A trick, if it is going fast enough to carry one off.
    if (this.act >= 0) {
      this.act += dt;
      if (this.act > TRICKS[this.trick]![1]) {
        if (TRICKS[this.trick]![0] === "jump") this.kick(p, 7, 0.3);
        this.act = -1;
        this.trick = (this.trick + 1) % TRICKS.length;
      }
    } else if (near && was < CUE && was + go / rate >= CUE && this.speed > 0.3) this.act = 0;

    const slide = SLIP * end ** 1.5 * clamp((this.speed - 0.15) / 0.15, 0, 1);
    this.slip += (slide - this.slip) * (1 - Math.exp(-7 * dt));
    p.x = cx + LAP.rx * Math.cos(this.lap);
    p.z = cz + LAP.rz * Math.sin(this.lap);
    p.turn = Math.atan2(dx, dz) - this.slip;
    if (this.slip > 0.4 && Math.random() < dt * 22) this.kick(p, 1, 0.24);

    // One mark a frame is all the sand takes, so the back wheels take turns.
    this.track = null;
    if (this.speed < 0.02 || (this.act >= 0 && TRICKS[this.trick]![0] === "jump")) return;
    this.wheel = -this.wheel || 1;
    const w = this.wheel * 0.31 * p.scale, back = -0.32 * p.scale;
    const sx = Math.sin(p.turn), cz2 = Math.cos(p.turn);
    this.track = {
      x: p.x + sx * back + cz2 * w, z: p.z + cz2 * back - sx * w,
      hx: 0, hz: 0, radius: 0.011 + 0.006 * this.slip, depth: 0.14 + 0.12 * this.slip,
    };
  }

  /** Throws `n` clods of sand up from under the car's back wheels. */
  private kick(p: Placed, n: number, up: number): void {
    const sx = Math.sin(p.turn), cz = Math.cos(p.turn), back = -0.4 * p.scale;
    for (let i = 0; i < n; i++) {
      const side = Math.random() * 2 - 1, r = () => (Math.random() - 0.5) * 0.24;
      this.clods.push({
        x: p.x + sx * back + cz * side * 0.3 * p.scale, y: 0.01, z: p.z + cz * back - sx * side * 0.3 * p.scale,
        vx: -sx * 0.16 + r(), vy: up * (0.8 + 0.8 * Math.random()), vz: -cz * 0.16 + r(), age: 0, size: 0.006 + 0.007 * Math.random(),
      });
    }
    if (this.clods.length > 24) this.clods.splice(0, this.clods.length - 24);
  }

  /** The car's attitude in the middle of a trick, about where it stands. */
  private stunt(): Mat | null {
    if (this.act < 0) return null;
    const [kind, length] = TRICKS[this.trick]!;
    if (kind === "none") return null;
    const u = clamp(this.act / length, 0, 1), ease = u * u * (3 - 2 * u);
    // Turned about a point `y` up and `z` along, then lifted.
    const about = (y: number, z: number, r: [number, number, number], h = 0) => multiply(matrix([0, y + h, z], r), matrix([0, -y, -z]));
    if (kind === "jump") return about(0.4, 0, [-0.35 * Math.cos(Math.PI * u), 0, ease * 2 * Math.PI], 3.6 * u * (1 - u));
    if (kind === "spin") return about(0, 0, [0, -ease * 2 * Math.PI, 0]);
    return about(0.165, -0.32, [-0.72 * Math.min(1, Math.sin(Math.PI * u) * 1.5), 0, 0]);
  }

  /** The car's tyre mark this frame. */
  get stamp(): FootStamp | null {
    return this.track;
  }

  /** What to draw from here: the signs in view, and their sprites. */
  scene(x: number, z: number, signs: readonly SignProp[]): PropScene {
    const cost = (p: Placed) => Math.hypot((p.sign.x - x) * 1.6, p.sign.z - z);
    const near = this.placed.filter((p) => Math.abs(p.sign.x - x) < 3.6).sort((a, b) => cost(a) - cost(b)).slice(0, MAX_SIGNS);
    const draws: PropDraw[] = signs.flatMap(timber), glass: PropDraw[] = [];
    for (const s of signs) {
      const b = bottle(s);
      draws.push(...b.draws);
      glass.push(...b.glass);
    }
    const feet: PropScene["feet"] = [];
    for (const p of near) {
      const m = (p.model ??= SPRITES[p.key]!());
      const stand = matrix([p.x, this.ground(p.z) - SINK, p.z], [0, p.turn, 0], p.scale);
      const stunt = p.key === "car" ? this.stunt() : null;
      const base = stunt ? multiply(stand, stunt) : stand;
      if (m.still) draws.push({ shape: m.still, model: base });
      const car = p.key === "car";
      const poses: Mat[] = m.pose?.(p.time, p.lift, car ? this.slip * 0.8 - 0.25 * Math.cos(this.lap) ** 2 * Math.min(1, this.speed * 5) : 0) ?? [];
      m.moving?.forEach((shape, i) => draws.push({ shape, model: multiply(base, poses[i]!) }));
      feet.push([p.x, p.z, clamp(m.foot * p.scale, 0.02, 0.2), 0.55]);
    }
    if (near.some((p) => p.key === "car"))
      for (const c of this.clods)
        draws.push({ shape: CLOD, model: matrix([c.x, this.ground(c.z) + c.y, c.z], [0, 0, 0], c.size * Math.min(1, 3 * (1 - c.age / CLOD_LIFE))) });
    return { draws, feet, glass };
  }
}
