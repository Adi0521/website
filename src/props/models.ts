/**
 * The clay sprites: one beside each project's sign and each timeline stop.
 *
 * Modelled in units of about 1 tall, standing on y = 0 and facing +z, and
 * scaled down onto the beach by sprites.ts. A sprite is one still piece plus
 * any moving ones; `pose` places the moving ones at time `t`, which only runs
 * while the bird is near. `t` = 0 is how it rests before anyone has come by.
 * `lift` is for what is thrown in the air: 1 up, 0 on the sand. It rises when
 * the bird comes and falls, properly, when it goes.
 *
 * To add one: a new key here, matching the project's slug or milestone's id.
 */

import { at, ball, blob, box, cyl, join, matrix, multiply, ring, rod, sheet, slab, tube, type Mat, type Shape, type V3 } from "./shape";
import { fromSign } from "./place";

export interface Sprite {
  still?: Shape;
  moving?: Shape[];
  pose?: (t: number, lift: number, steer: number) => Mat[];
  /** Moments it may stop at. Left mid-act, it carries on to the next one. */
  rests?: (t: number) => boolean;
  /** Radius of its contact with the sand, in its own units. */
  foot: number;
}

const YELLOW = 0xf7b50c, PALE = 0xffd35e, ORANGE = 0xe8862a, BLUE = 0x1f56c4, RED = 0xcf2a22, DARK = 0x1d1a1a,
  WHITE = 0xf3ecdc, WOOD = 0x9a7550, TEAL = 0x2f9c95, PINK = 0xe88a8f, GREEN = 0x5f9e54, PURPLE = 0x7a5bb5,
  GREY = 0x8b929b, NAVY = 0x26344f, MINT = 0x5fe3a1, CREAM = 0xd9ccb0;

const { sin, cos, PI, abs, max, min } = Math;
const smooth = (x: number): number => { const t = min(1, max(0, x)); return t * t * (3 - 2 * t); };
/** Runs 0..1 over `period` seconds, again and again. */
const loop = (t: number, period: number): number => (((t / period) % 1) + 1) % 1;
const sides = <T>(f: (s: number) => T): T[] => [-1, 1].map(f);
const range = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
/** Rests once every `period` seconds. */
const every = (period: number) => (t: number): boolean => loop(t, period) < 0.04;
/** Out of sight, for a piece that is not there just now. */
const GONE = matrix([0, -9, 0], undefined, 0.001);

const eyes = (y: number, z: number, d: number, r: number): Shape[] => sides((s) => join(
  ball(r * 1.5, 0xffffff, { p: [s * d, y, z] }), ball(r * 0.85, DARK, { gloss: true, p: [s * d, y, z + r] }),
));

function catHead(): Shape {
  const c = 0x34323c;
  return join(
    ball(1, c, { s: [0.225, 0.195, 0.19] }),
    sides((s) => join(
      cyl(0, 0.085, 0.19, c, { p: [s * 0.13, 0.2, -0.01], r: [0, 0, -s * 0.2] }),
      cyl(0, 0.05, 0.12, PINK, { p: [s * 0.128, 0.185, 0.032], r: [0.1, 0, -s * 0.2] }),
      ball(0.045, 0xf3c33c, { gloss: true, p: [s * 0.085, 0.02, 0.155] }),
      ball(1, DARK, { p: [s * 0.085, 0.02, 0.194], s: [0.014, 0.032, 0.01] }),
      range(2, (k) => rod([s * 0.06, -0.05 - k * 0.02, 0.18], [s * 0.26, -0.03 - k * 0.05, 0.17], 0.006, WHITE)),
    )),
    ball(0.02, PINK, { p: [0, -0.03, 0.188] }),
  );
}

/** A lit computer: case, screen, and a lamp. */
const computer = (i: number): Shape => join(
  box(0.27, 0.32, 0.27, i % 2 ? 0xe9dfc8 : CREAM, { round: 0.2 }),
  box(0.2, 0.15, 0.02, NAVY, { p: [0, 0.045, 0.133] }),
  range(3, (k) => rod([-0.08, -0.07 - k * 0.022, 0.136], [0.0, -0.07 - k * 0.022, 0.136], 0.005, 0xa89a7c)),
);

export const SPRITES: Record<string, () => Sprite> = {
  // A cat by a price line. It watches a while, walks round the sign, has a
  // scratch, and settles down to watch again.
  kalshi() {
    const line: V3[] = [0.75, 0.6, 0.68, 0.42, 0.52, 0.3, 0.36, 0.14].map((y, i) => [-0.4 + i * 0.114, 0.26 - y * 0.52, 0.05]);
    const c = 0x34323c;
    const panel = join(
      box(1.02, 0.66, 0.08, NAVY, { round: 0.4 }),
      range(3, (i) => rod([-0.43, -0.16 + i * 0.16, 0.041], [0.43, -0.16 + i * 0.16, 0.041], 0.004, 0x4a5b7c)),
      tube(line, 0.017, MINT, { glow: true, sharp: true }),
    );
    const leg = join(rod([0, 0, 0], [0, -0.3, 0], 0.05, c), ball(1, c, { p: [0, -0.31, 0.03], s: [0.058, 0.04, 0.08] }));
    const collar = join(ring(0.13, 0.026, RED, { r: [PI / 2, 0, 0] }), ball(0.032, YELLOW, { p: [0, -0.02, 0.15] }));
    // Round the sign and back, by equal steps.
    const corners = ([[-0.52, 0.15], [-0.32, 0.29], [0.02, 0.31], [0.4, 0.31], [0.52, 0.1], [0.4, -0.16], [0, -0.2], [-0.42, -0.18], [-0.66, -0.04]] as const).map(([x, z]) => fromSign(x, z));
    const n = corners.length, fine: [number, number][] = [];
    for (let i = 0; i < n * 16; i++) {
      const k = Math.floor(i / 16), u = (i % 16) / 16;
      const q = [-1, 0, 1, 2].map((o) => corners[(k + o + n) % n]!);
      fine.push([0, 1].map((a) => 0.5 * (2 * q[1]![a]! + (q[2]![a]! - q[0]![a]!) * u + (2 * q[0]![a]! - 5 * q[1]![a]! + 4 * q[2]![a]! - q[3]![a]!) * u * u + (3 * q[1]![a]! - q[0]![a]! - 3 * q[2]![a]! + q[3]![a]!) * u ** 3)) as [number, number]);
    }
    const run = [0];
    for (let i = 0; i < fine.length; i++) { const a = fine[i]!, b = fine[(i + 1) % fine.length]!; run.push(run[i]! + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    const total = run[run.length - 1]!;
    const along = (d: number): [number, number] => {
      const w = ((d % total) + total) % total;
      const i = max(0, run.findIndex((r) => r > w) - 1), a = fine[i]!, b = fine[(i + 1) % fine.length]!, u = (w - run[i]!) / (run[i + 1]! - run[i]!);
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    };
    const heading = (d: number) => { const a = along(d - 0.12), b = along(d + 0.12); return Math.atan2(b[0] - a[0], b[1] - a[1]); };
    const turnTo = (a: number, b: number, u: number) => a + Math.atan2(sin(b - a), cos(b - a)) * u;
    const SEAT = 0.5, UP = 9, SET_OFF = 10, HOME = 20.5, ITCH = 24, DONE = 27.5, ALL = 32;
    return {
      foot: 0.42,
      moving: [panel, ball(0.036, 0xffffff, { glow: true }), ball(1, c, { s: [0.2, 0.19, 0.3] }), catHead(), collar, leg, leg, leg, leg,
        tube([[0, 0, 0], [0, 0.03, -0.16], [0, 0.14, -0.26], [0, 0.3, -0.25]], 0.04, c)],
      rests: (t) => { const u = t % ALL; return u < UP - 0.5 || u > DONE + 0.5; },
      pose(t) {
        const bob: V3 = [0.36, 0.98 + sin(t * 1.5) * 0.04, -0.22];
        const q = matrix(bob, [0, -0.22, 0.03 + sin(t * 1.1) * 0.03]);
        // The dot runs along the line, shrinks away, and starts over.
        const r = loop(t, 5), k = min(6.999, smooth(r / 0.8) * 7), i = Math.floor(k), a = line[i]!, b = line[i + 1]!, f = k - i;
        const dot: V3 = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, 0.062];
        const seen = smooth(r / 0.06) * (1 - smooth((r - 0.88) / 0.07));
        // Its eyes are slower than the dot, and drift back while it is gone.
        const gaze = smooth(r / 0.8) * (1 - smooth((r - 0.84) / 0.16));

        const u = t % ALL;
        const stand = smooth((u - UP) / 1) * (1 - smooth((u - HOME) / 1));
        const d = total * min(1, max(0, (u - SET_OFF) / (HOME - SET_OFF)));
        const walking = smooth((u - SET_OFF) / 0.4) * (1 - smooth((u - HOME + 0.4) / 0.4));
        const [x, z] = along(d);
        const yaw = u < SET_OFF ? turnTo(SEAT, heading(0.01), smooth((u - UP) / 1))
          : u < HOME ? heading(d) : turnTo(heading(0.01), SEAT, smooth((u - HOME) / 1));
        const itch = smooth((u - ITCH) / 0.4) * (1 - smooth((u - DONE + 0.4) / 0.4));
        const rub = sin(t * 26) * itch;
        const cat = matrix([x, 0, z], [0, yaw, itch * 0.1], 0.9);
        const on = (p: V3, e: V3 = [0, 0, 0], s?: V3) => multiply(cat, matrix(p, e, s));
        const mix = (v: number, w: number) => v + (w - v) * stand;
        const pace = d * 5.2, bounce = abs(sin(pace)) * 0.012 * walking;
        // Sat, it looks up at the panel; now and then, about.
        const about = smooth(sin(t * 0.55) * 4 - 2.6) * (1 - stand) * (1 - itch);
        const look = (1 - stand) * (1 - itch);
        const step = (o: number) => sin(pace + o) * 0.5 * walking;
        return [q, seen > 0.02 ? multiply(q, matrix(dot, undefined, seen)) : GONE,
          on([0, mix(0.27, 0.37) + bounce, mix(-0.03, 0)], [mix(-0.95, 0), 0, 0]),
          on([itch * 0.05, mix(0.62, 0.6) + bounce, mix(0.12, 0.36)],
            [look * (-0.16 - gaze * 0.2 + about * 0.25) + itch * 0.15, look * (0.62 + gaze * 0.28) * (1 - about) - about * 0.5, -itch * 0.45 + rub * 0.04]),
          on([itch * 0.02, mix(0.47, 0.49) + bounce, mix(0.1, 0.25)], [mix(0.25, 0.9), 0, 0]),
          on([-0.09, mix(0.33, 0.34), mix(0.13, 0.17)], [step(0), 0, 0]), on([0.09, mix(0.33, 0.34), mix(0.13, 0.17)], [step(PI), 0, 0]),
          on([-0.13, mix(0.07, 0.34), mix(-0.06, -0.17)], [mix(-1.5, 0) + step(PI), 0, 0], [1, mix(0.62, 1), 1]),
          itch > 0.01
            ? on([0.15, 0.07 + itch * 0.2, -0.06 + itch * 0.02], [-1.5 - itch * 1.0 + rub * 0.22, 0, itch * 0.25], [1, 0.62 + itch * 0.3, 1])
            : on([0.13, mix(0.07, 0.34), mix(-0.06, -0.17)], [mix(-1.5, 0) + step(0), 0, 0], [1, mix(0.62, 1), 1]),
          on([0, mix(0.08, 0.42) + bounce, mix(-0.2, -0.27)], [mix(-0.25, 0.15), mix(0.9, 0) + sin(t * 2) * 0.22, 0])];
      },
    };
  },

  // A robot scientist, looking over a protein: no, no, yes.
  "protein-prediction"() {
    const coil: V3[] = range(26, (i) => [cos(i * 0.75) * 0.1, i * 0.018, sin(i * 0.75) * 0.1]);
    const face = (y: number): Shape[] => sides((s) => ball(1, 0x9ff5e6, { glow: true, p: [s * 0.08, y, 0.205], s: [0.036, 0.045, 0.02] }));
    const lamp = (c: number) => ball(0.062, c, { glow: true, p: [0, 0.42, 0] });
    const sheetOf = (mark: Shape) => join(box(0.24, 0.3, 0.025, WHITE), range(2, (i) => rod([-0.07, 0.09 - i * 0.04, 0.016], [0.05 + i * 0.02, 0.09 - i * 0.04, 0.016], 0.006, GREY)), mark);
    return {
      foot: 0.3,
      still: join(
        box(0.52, 0.42, 0.36, WHITE, { p: [0, 0.4, 0], round: 0.3 }), ball(0.035, YELLOW, { p: [-0.16, 0.52, 0.18] }),
        sides((s) => cyl(0.09, 0.115, 0.22, GREY, { p: [s * 0.14, 0.1, 0.02] })),
        tube([[0.26, 0.48, 0], [0.42, 0.4, 0.14], [0.45, 0.5, 0.28]], 0.048, GREY), cyl(0.15, 0.12, 0.035, TEAL, { p: [0.46, 0.55, 0.3] }),
      ),
      moving: [
        join(box(0.46, 0.36, 0.36, TEAL, { round: 0.32 }), box(0.36, 0.22, 0.04, NAVY, { p: [0, 0.01, 0.18], round: 0.4 }), face(0.01), rod([0, 0.18, 0], [0, 0.36, 0], 0.016, GREY)),
        lamp(0x8a9299), lamp(0x63d471), lamp(0xff5a48),
        join(tube(coil, 0.034, PINK), ball(0.045, PURPLE, { p: coil[0] }), ball(0.045, YELLOW, { p: coil[25] })),
        // Its arm and magnifier, from the shoulder.
        join(tube([[0, 0, 0], [-0.17, -0.02, 0.12], [-0.12, 0.13, 0.28]], 0.048, GREY), rod([-0.12, 0.1, 0.29], [-0.12, 0.2, 0.3], 0.026, WOOD), ring(0.125, 0.024, YELLOW, { p: [-0.12, 0.34, 0.31] }), ball(1, 0xcfe9f0, { gloss: true, p: [-0.12, 0.34, 0.31], s: [0.11, 0.11, 0.015] })),
        sheetOf(tube([[-0.06, -0.05, 0.02], [-0.015, -0.1, 0.02], [0.07, 0.01, 0.02]], 0.015, GREEN, { sharp: true })),
        sheetOf(join(rod([-0.05, -0.1, 0.02], [0.05, 0, 0.02], 0.015, RED), rod([0.05, -0.1, 0.02], [-0.05, 0, 0.02], 0.015, RED))),
      ],
      rests: every(5),
      pose(t) {
        const n = Math.floor(t / 5), u = loop(t, 5), good = n % 3 === 2;
        const peer = smooth(u / 0.14) * (1 - smooth((u - 0.5) / 0.1));
        const told = smooth((u - 0.6) / 0.04) * (1 - smooth((u - 0.94) / 0.05));
        const nod = told * sin((u - 0.6) * 62) * (1 - smooth((u - 0.8) / 0.1));
        // Each try it folds up a little differently; the good one, tightly.
        const fold = good ? 0.82 : 1.05 + 0.12 * (n % 3);
        const wob = 1 + 0.1 * sin(t * 3) * peer;
        const head = matrix([0, 0.86, 0], [(good ? nod * 0.22 : 0) + peer * 0.18, peer * 0.6 + (good ? 0 : nod * 0.4), peer * -0.08]);
        const pad = matrix([0, 0.42 - (1 - told) * 0.02, 0.21 - (1 - told) * 0.1], [-0.1, 0, 0.04], 0.3 + told * 0.7);
        return [head, told ? GONE : head, told && good ? head : GONE, told && !good ? head : GONE,
          matrix([0.46, 0.58, 0.3], [0, t * 1.3, (fold - 0.9) * 0.4], [1 / fold, fold * wob, 1 / fold]),
          matrix([-0.27, 0.48, 0], [0, peer * 1.25, peer * -0.05], [1, 1, 1 + peer * 0.25]),
          told && good ? pad : GONE, told && !good ? pad : GONE];
      },
    };
  },

  // A phone with the live map on it: the sweep goes round, and finds people.
  manhunt() {
    const tilt = matrix([0, 0.55, 0], [-0.16, -0.05, 0.05]);
    const line = (a: V3, b: V3) => rod(a, b, 0.011, 0x3d6076);
    const wedge = range(9, (i): [number, number] => [cos(1.0 * (i / 8)) * 0.225, sin(1.0 * (i / 8)) * 0.225]);
    const pin = (c: number) => join(ball(0.036, c, { glow: true }), cyl(0, 0.022, 0.05, c, { glow: true, p: [0, -0.035, 0], r: [PI, 0, 0] }));
    const runner = (t: number, o: number): [number, number] => [0.17 * sin(t * 0.62 + o) + 0.04 * sin(t * 1.7 + o), 0.26 * sin(t * 0.47 + o * 2.1)];
    return {
      foot: 0.36,
      still: join(
        at(join(
          box(0.64, 1.16, 0.1, DARK, { round: 0.45 }), box(0.56, 1.02, 0.02, 0x1c2f3d, { p: [0, 0, 0.045], round: 0.3 }),
          line([-0.26, 0.3, 0.052], [0.26, 0.2, 0.052]), line([-0.26, -0.26, 0.052], [0.26, -0.14, 0.052]), line([-0.1, 0.48, 0.052], [-0.06, -0.48, 0.052]), line([0.16, 0.48, 0.052], [0.12, -0.48, 0.052]),
          box(0.13, 0.12, 0.012, 0x2f6b4f, { p: [-0.18, 0.4, 0.052] }), box(0.09, 0.2, 0.012, 0x2f6b4f, { p: [0.21, -0.34, 0.052] }),
          [0.11, 0.225].map((r) => ring(r, 0.006, MINT, { glow: true, p: [0, 0, 0.056] })), ball(0.022, 0xffffff, { glow: true, p: [0, 0, 0.062] }),
          box(0.14, 0.022, 0.014, 0x3a3638, { p: [0, 0.535, 0.05] }),
        ), [0, 0.55, 0], [-0.16, -0.05, 0.05]),
        ball(1, 0xd3c299, { sand: true, p: [0, -0.02, 0.03], s: [0.46, 0.09, 0.22] }),
      ),
      moving: [slab([[0, 0], ...wedge], 0.006, 0x2f8a66, { glow: true, bevel: 0.002 }), pin(RED), pin(YELLOW), pin(YELLOW), ring(0.05, 0.008, RED, { glow: true })],
      pose(t) {
        const a = -t * 1.7, on = (x: number, y: number, z: number, s = 1, r = 0) => multiply(tilt, matrix([x, y, z], [0, 0, r], s));
        const dots = [0, 2.2, 4.1].map((o) => runner(t, o));
        // Each flares as the sweep crosses it, then fades back.
        const lit = ([x, y]: [number, number]) => { const b = Math.atan2(y, x) - (a + 1); return 0.7 + 0.6 * Math.exp(-1.5 * ((((-b % (2 * PI)) + 2 * PI) % (2 * PI)))) * 1; };
        const p = loop(t, 1.4);
        return [on(0, 0, 0.056, 1, a), ...dots.map((d) => on(d[0], d[1] + 0.03, 0.085, lit(d))), on(dots[0]![0], dots[0]![1] - 0.01, 0.066, 0.5 + p * 1.1)];
      },
    };
  },

  // Eight small computers, daisy-chained. A light runs down the cable.
  "cpu-cluster"() {
    const spot = range(8, (i): V3 => { const row = i < 4 ? 0 : 1, x = row ? 7 - i : i; return [(x - 1.5) * 0.37, 0.15, row ? 0.3 : -0.26]; });
    const hop = (i: number, u: number): V3 => {
      const a = spot[i]!, b = spot[i + 1]!;
      return [a[0] + (b[0] - a[0]) * u, 0.31 + sin(u * PI) * 0.17, a[2] + (b[2] - a[2]) * u];
    };
    return {
      foot: 0.75,
      still: join(
        spot.map((p, i) => at(computer(i), p)),
        range(7, (i) => tube(range(7, (k) => hop(i, k / 6)), 0.02, [ORANGE, TEAL, BLUE][i % 3]!, { per: 2 })),
      ),
      moving: [ball(0.045, 0xfff2b0, { glow: true }), ...range(8, () => ball(0.022, 0x4fe08a, { glow: true })), ball(0.03, RED, { glow: true })],
      pose(t) {
        const u = loop(t, 5) * 7, i = min(6, Math.floor(u));
        // Every so often one goes down, and the rest carry on.
        const down = loop(t, 15) > 0.6 ? 2 : -1;
        const lamp = (k: number): V3 => [spot[k]![0] + 0.085, 0.055, spot[k]![2] + 0.14];
        return [matrix(hop(i, u - i)), ...range(8, (k) => (k === down ? GONE : matrix(lamp(k), undefined, k <= u + 0.5 ? 1.35 : 0.8))),
          down < 0 ? GONE : matrix(lamp(down), undefined, 0.8 + 0.4 * abs(sin(t * 6)))];
      },
    };
  },

  // A slice of soft hip that winces: skin, fat, bone, marrow.
  "biopsy-trainer"() {
    const layers: [number, number, number][] = [[0, 0.2, 0xb8433c], [0.2, 0.16, 0xf1e7cf], [0.36, 0.16, 0xf2c766], [0.52, 0.22, 0xe8a48c]];
    const body = join(
      layers.map(([y, h, c]) => box(0.95, h + 0.03, 0.62, c, { p: [0, y + h / 2, 0], round: y > 0.5 ? 0.45 : 0.14 })),
      range(18, (i) => ball(1, 0x74201c, { p: [-0.4 + (i % 9) * 0.1 + (i > 8 ? 0.045 : 0) - 0.02, i > 8 ? 0.145 : 0.06, 0.308], s: [0.034, 0.034, 0.015] })),
    );
    const open = join(eyes(0.645, 0.315, 0.16, 0.042), tube([[-0.05, 0.57, 0.33], [0, 0.552, 0.335], [0.05, 0.57, 0.33]], 0.013, DARK));
    const shut = join(
      sides((s) => tube([[s * 0.23, 0.70, 0.325], [s * 0.12, 0.645, 0.335], [s * 0.23, 0.59, 0.335]], 0.016, DARK, { sharp: true })),
      ring(0.04, 0.014, DARK, { p: [0, 0.57, 0.33] }),
    );
    const needle = join(rod([0, -0.5, 0], [0.12, 0.2, 0], 0.016, 0xc4ccd4), rod([0.12, 0.18, 0], [0.16, 0.34, 0], 0.055, TEAL), rod([0.03, 0.37, 0], [0.29, 0.305, 0], 0.032, TEAL));
    const ouch = join([2.1, 1.55, 0.5].map((a) => rod([cos(a) * 0.17, sin(a) * 0.08, 0], [cos(a) * 0.28, sin(a) * 0.18, 0], 0.015, RED)));
    return {
      foot: 0.55,
      moving: [body, open, shut, needle, ouch],
      rests: every(3.6),
      pose(t) {
        const u = loop(t + 1.2, 3.6);
        // In it goes; it flinches; out again.
        const inn = smooth((u - 0.3) / 0.08) * (1 - smooth((u - 0.68) / 0.18));
        const ow = u > 0.34 && u < 0.74;
        const shake = ow ? sin(t * 46) * 0.018 * (1 - (u - 0.34) / 0.4) : 0;
        const m = matrix([shake, 0, 0], [0, 0, shake * 1.4], [1 + inn * 0.05, 1 - inn * 0.09, 1]);
        return [m, ow ? GONE : m, ow ? m : GONE, matrix([0.24, 1.22 - inn * 0.3, 0.03]), ow ? matrix([0.27, 0.72, 0.1]) : GONE];
      },
    };
  },

  // A hand of cards, wired into a combo that lights up card by card.
  "mtg-graph"() {
    const col = [BLUE, RED, GREEN, WHITE, PURPLE];
    const ang = (i: number) => (i - 2) * 0.33;
    const dots = range(5, (i): V3 => [sin(ang(i)) * 1.02, cos(ang(i)) * 1.02 - 0.08, i * 0.04]);
    const wire: V3[] = [...dots, [0.42, 1.14, 0.18], [-0.42, 1.14, 0.1]];
    const card = (i: number) => join(
      box(0.42, 0.62, 0.025, 0x3a2a20, { round: 0.45 }), box(0.35, 0.28, 0.03, col[i]!, { p: [0, 0.11, 0.004] }),
      box(0.35, 0.17, 0.03, 0xdccfae, { p: [0, -0.17, 0.004] }), ball(1, PALE, { p: [0, 0.11, 0.018], s: [0.07, 0.07, 0.012] }),
      range(3, (k) => rod([-0.13, -0.12 - k * 0.045, 0.021], [0.13 - k * 0.05, -0.12 - k * 0.045, 0.021], 0.006, WOOD)),
    );
    return {
      foot: 0.45,
      still: join(tube(wire, 0.017, YELLOW, { closed: true }), dots.map((p, i) => ball(0.058, col[i]!, { p }))),
      moving: [...range(5, card), ball(0.075, 0xfff2b0, { glow: true })],
      rests: every(3.5),
      pose(t) {
        const u = loop(t, 3.5) * 5, now = Math.floor(u);
        return [...range(5, (i) => {
          const up = i === now ? sin((u - now) * PI) * 0.09 : 0, r = 0.62 + up;
          return matrix([sin(ang(i)) * r, cos(ang(i)) * r - 0.1, i * 0.04], [0, 0, -ang(i)]);
        }), matrix(dots[now]!)];
      },
    };
  },

  // An arcade cabinet playing Breakout to itself.
  "world-model"() {
    const profile: [number, number][] = [[-0.3, 0], [0.3, 0], [0.3, 0.42], [0.38, 0.52], [0.12, 0.62], [0.05, 1.0], [0.22, 1.08], [0.2, 1.26], [-0.3, 1.26]];
    const tilt = -0.18;
    const colours = [0xd8473d, 0xe88a33, 0xe9c63b, 0x57a957];
    // On the screen's own plane: x across, y up, z out of the glass.
    const face = matrix([0, 0.81, 0.095], [tilt, 0, 0]);
    const on = (s: Shape) => at(s, [0, 0.81, 0.095], [tilt, 0, 0]);
    return {
      foot: 0.42,
      still: join(
        at(slab(profile, 0.62, PURPLE), undefined, [0, -PI / 2, 0]),
        sides((s) => at(slab(profile, 0.045, 0x5d3f9c), [s * 0.31, 0, 0], [0, -PI / 2, 0], [1.02, 1.02, 1])),
        on(box(0.52, 0.37, 0.03, 0x10131f, { round: 0.3 })),
        on(join(range(28, (i) => i).filter((i) => i !== 24 && i !== 25 && i !== 18)
          .map((i) => box(0.06, 0.02, 0.012, colours[Math.floor(i / 7)]!, { glow: true, p: [-0.204 + (i % 7) * 0.068, 0.145 - Math.floor(i / 7) * 0.028, 0.017] })))),
        box(0.5, 0.13, 0.03, PALE, { glow: true, p: [0, 1.17, 0.2], r: [0.11, 0, 0] }),
        range(3, (i) => ball(1, [RED, TEAL, BLUE][i]!, { p: [-0.12 + i * 0.12, 1.17, 0.222], s: [0.035, 0.035, 0.012] })),
        ball(0.032, YELLOW, { p: [0.08, 0.585, 0.24] }), ball(0.032, TEAL, { p: [0.17, 0.585, 0.24] }),
      ),
      moving: [box(0.1, 0.018, 0.014, 0xffffff, { glow: true }), ball(0.013, 0xffffff, { glow: true }), join(rod([0, 0, 0], [0, 0.13, 0], 0.016, DARK), ball(0.044, RED, { p: [0, 0.15, 0] }))],
      pose(t) {
        const tri = (v: number) => abs(loop(v, 2) * 2 - 1) * 2 - 1;
        const x = tri(t * 0.75 + 0.3) * 0.2, y = -0.135 + abs(sin(t * 1.9 + 0.6)) * 0.15, px = max(-0.19, min(0.19, x * 0.9));
        const put = (a: number, b: number): Mat => {
          const m = new Float32Array(face);
          for (let k = 0; k < 3; k++) m[12 + k]! += face[k]! * a + face[4 + k]! * b + face[8 + k]! * 0.02;
          return m;
        };
        return [put(px, -0.155), put(x, y), matrix([-0.14, 0.56, 0.24], [0.1, 0, -px * 1.6])];
      },
    };
  },

  // A receipt torn in two, with everyone's coins.
  billsplitter() {
    const bend = (t: number) => sin(t * 5.2) * 0.05 + (t > 0.85 ? (t - 0.85) * 0.7 : 0);
    const half = (dark: number): Shape => join(
      sheet(0.42, 1.05, bend, 0xfbf6e8),
      range(9, (i) => { const y = 0.36 - i * 0.082, z = bend(y / 1.05 + 0.5) + 0.006; return [
        box(0.1 + ((i * 37 + dark) % 11) * 0.008, 0.02, 0.006, 0x3a3632, { p: [-0.1, y, z] }), box(0.07, 0.02, 0.006, 0x3a3632, { p: [0.14, y, z] })]; }).flat(),
      box(0.15, 0.035, 0.008, RED, { p: [-0.09, -0.42, bend(0.1) + 0.006] }), box(0.1, 0.035, 0.008, RED, { p: [0.13, -0.42, bend(0.1) + 0.006] }),
    );
    const coin = join(cyl(0.11, 0.11, 0.045, YELLOW), ring(0.08, 0.008, PALE, { p: [0, 0.022, 0], r: [PI / 2, 0, 0] }));
    return {
      foot: 0.5,
      still: join(at(coin, [-0.45, 0.03, 0.36]), at(coin, [0.42, 0.03, 0.34])),
      moving: [half(0), half(5), ...range(4, () => coin)],
      rests: every(6),
      pose(t) {
        const u = loop(t + 5.2, 6), open = smooth(u / 0.25) * (1 - smooth((u - 0.9) / 0.1));
        const drop = (k: number, x: number, y: number): Mat => {
          const f = min(1, max(0, (u - 0.25 - k * 0.09) / 0.1));
          return f <= 0 ? GONE : matrix([x, y + (1 - f * f) * 0.9, 0.35], [(1 - f) * 5, 0, 0]);
        };
        return [matrix([-0.215 - open * 0.07, 0.53, 0], [0, 0, 0.02 + open * 0.09]), matrix([0.215 + open * 0.07, 0.53, 0], [0, 0, -0.02 - open * 0.09]),
          drop(0, -0.43, 0.08), drop(1, 0.44, 0.08), drop(2, -0.46, 0.13), drop(3, 0.41, 0.13)];
      },
    };
  },

  // Jointed arms reaching up out of the sand.
  "iron-spider"() {
    const arms = [[-1, 1, 0], [1, 1, 0], [-1, 0.72, 0.3], [1, 0.72, 0.3]] as const;
    const bone = (l: number, r: number): Shape => join(
      rod([0, 0, 0], [0, l, 0], r, RED), ball(r * 1.55, YELLOW), rod([0, l * 0.25, r * 0.75], [0, l * 0.75, r * 0.75], r * 0.45, 0x8f1712),
    );
    const claw = join(ball(0.06, YELLOW), [0, 2.1, 4.2].map((a) => tube([[0, 0, 0], [cos(a) * 0.07, 0.1, sin(a) * 0.07], [cos(a) * 0.02, 0.22, sin(a) * 0.02]], 0.024, YELLOW)));
    return {
      foot: 0.38,
      still: join(ball(1, RED, { p: [0, 0.03, 0.13], s: [0.3, 0.13, 0.26] }), ball(1, YELLOW, { p: [0, 0.12, 0.2], s: [0.09, 0.05, 0.08] })),
      moving: arms.flatMap(([, k]) => [bone(0.72 * k, 0.058), bone(0.56 * k, 0.046), claw]),
      pose: (t) => arms.flatMap(([s, k, z], i) => {
        const w = sin(t * 1.7 + i * 1.4);
        const a = -s * (0.56 + w * 0.09), b = s * (0.42 + sin(t * 2.3 + i) * 0.22), lean = 0.08 + 0.1 * sin(t * 1.3 + i * 2);
        const p: V3 = [s * 0.12, 0.02, z], q: V3 = [p[0] - sin(a) * 0.72 * k, p[1] + cos(a) * 0.72 * k, z];
        const e: V3 = [q[0] - sin(b) * 0.56 * k, q[1] + cos(b) * 0.56 * k * cos(lean), z + 0.56 * k * sin(lean)];
        return [matrix(p, [0, 0, a]), matrix(q, [lean, 0, b]), matrix(e, [lean * 3, 0, s * (0.9 + 0.3 * w)], 0.9 * k)];
      }),
    };
  },

  // The self-driving car, lidar on the roof. sprites.ts drives it.
  car() {
    const wheel = join(
      cyl(0.165, 0.165, 0.12, 0x2a2829), cyl(0.08, 0.08, 0.135, WHITE), ball(0.03, GREY, { p: [0, 0.066, 0] }), ball(0.03, GREY, { p: [0, -0.066, 0] }),
      range(10, (i) => box(0.05, 0.12, 0.03, 0x3a3738, { p: [cos(i * 0.628) * 0.16, 0, sin(i * 0.628) * 0.16], r: [0, -i * 0.628, 0] })),
    );
    return {
      foot: 0.5,
      still: join(
        box(0.62, 0.21, 1.05, RED, { p: [0, 0.27, 0], round: 0.42 }),
        box(0.5, 0.26, 0.52, 0xcfe6ee, { p: [0, 0.46, -0.06], round: 0.35 }),
        box(0.53, 0.06, 0.48, RED, { p: [0, 0.59, -0.06], round: 0.45 }),
        sides((s) => join(rod([s * 0.245, 0.37, 0.19], [s * 0.235, 0.58, 0.14], 0.018, RED), rod([s * 0.245, 0.37, -0.31], [s * 0.235, 0.58, -0.26], 0.018, RED), rod([s * 0.255, 0.37, -0.06], [s * 0.25, 0.58, -0.06], 0.014, RED),
          ball(0.058, 0xffe9a8, { glow: true, p: [s * 0.2, 0.3, 0.5] }), ball(0.035, 0xe8452c, { glow: true, p: [s * 0.21, 0.31, -0.51] }),
          range(2, (k) => ring(0.175, 0.03, 0xa81f19, { arc: PI, p: [s * 0.3, 0.17, k ? 0.32 : -0.32], r: [0, PI / 2, 0] })))),
        box(0.62, 0.06, 0.06, GREY, { p: [0, 0.19, 0.53], round: 0.45 }), box(0.62, 0.06, 0.06, GREY, { p: [0, 0.19, -0.53], round: 0.45 }),
        range(4, (i) => rod([-0.09 + i * 0.06, 0.255, 0.527], [-0.09 + i * 0.06, 0.315, 0.522], 0.01, DARK)),
        cyl(0.07, 0.1, 0.05, DARK, { p: [0, 0.635, -0.06] }),
        rod([-0.2, 0.6, -0.27], [-0.23, 0.92, -0.33], 0.009, GREY), ball(0.022, YELLOW, { p: [-0.23, 0.93, -0.33] }),
      ),
      moving: [join(cyl(0.088, 0.088, 0.08, DARK), box(0.05, 0.03, 0.03, MINT, { glow: true, p: [0, 0, 0.08] })), wheel, wheel, wheel, wheel],
      pose: (t, _lift, steer) => [matrix([0, 0.7, -0.06], [0, t * 7, 0]), ...range(4, (i) => multiply(
        matrix([(i % 2 ? 1 : -1) * 0.31, 0.165, i < 2 ? 0.32 : -0.32], [0, i < 2 ? steer : 0, 0]),
        matrix(undefined, [t * CAR_SPIN, 0, PI / 2]),
      ))],
    };
  },

  // A pot on the boil, stirring itself.
  reci() {
    const bits: [number, number, number][] = [[RED, 0.085, 0], [GREEN, 0.07, 2.1], [YELLOW, 0.065, 4.2]];
    return {
      foot: 0.4,
      still: join(
        cyl(0.39, 0.34, 0.42, TEAL, { p: [0, 0.25, 0] }), ring(0.38, 0.03, 0x25807a, { p: [0, 0.46, 0], r: [PI / 2, 0, 0] }),
        cyl(0.35, 0.35, 0.02, 0xd9662a, { p: [0, 0.465, 0] }),
        sides((s) => ring(0.09, 0.026, 0x25807a, { p: [s * 0.42, 0.37, 0], r: [PI / 2, 0, 0] })),
      ),
      moving: [join(rod([0, 0, 0], [0.26, 0.62, 0], 0.028, WOOD), ball(1, WOOD, { p: [-0.02, -0.03, 0], s: [0.07, 0.045, 0.05] })), ...bits.map(([c, r]) => ball(r, c)), ...range(3, () => ball(0.09, 0xffffff))],
      pose: (t, lift) => [
        matrix([cos(t * 1.8) * 0.14, 0.47, sin(t * 1.8) * 0.14], [0, -t * 1.8 * 0.15, 0]),
        ...bits.map(([, , a], i) => matrix([cos(a + t * 1.1) * 0.19, 0.48 + 0.02 * sin(t * 4 + i * 2), sin(a + t * 1.1) * 0.19], [t, 0, t])),
        ...range(3, (i) => { const u = loop(t + 1 + i, 3); return matrix([-0.06 + sin(u * 5 + i) * 0.07, 0.56 + u * 0.6, 0], undefined, sin(u * PI) * 0.95 * lift + 0.01); }),
      ],
    };
  },

  // A week of classes, shuffling until it fits.
  "course-scheduler"() {
    const col = [BLUE, TEAL, YELLOW, PURPLE, GREEN];
    // Day, and which slot it starts and settles in, and its length.
    const classes: [number, number, number, number][] = [[0, 2, 0, 2], [0, 0, 3, 1], [1, 0, 1, 2], [2, 3, 0, 1], [2, 0, 2, 2], [3, 0, 1, 1], [3, 1, 3, 1], [4, 1, 0, 3]];
    const lean = -0.1;
    return {
      foot: 0.5,
      still: at(join(
        box(1.17, 0.86, 0.07, WHITE, { p: [0, 0.5, 0], round: 0.4 }), box(1.18, 0.16, 0.085, RED, { p: [0, 0.87, 0.002], round: 0.4 }),
        range(4, (i) => rod([-0.315 + i * 0.21, 0.13, 0.036], [-0.315 + i * 0.21, 0.76, 0.036], 0.004, 0xc9bfa8)),
        sides((s) => ring(0.05, 0.015, GREY, { p: [s * 0.3, 0.95, 0.02], r: [0, PI / 2, 0] })),
      ), undefined, [lean, 0.15, 0]),
      rests: every(6),
      moving: classes.map(([, , , l], i) => box(0.175, l * 0.14 - 0.02, 0.06, col[i % 5]!, { round: 0.3 })),
      pose(t) {
        const m = matrix(undefined, [lean, 0.15, 0]);
        return classes.map(([d, from, to, l], i) => {
          const u = loop(t + 5.5, 6), k = smooth((u - 0.12 - i * 0.05) / 0.09) * (1 - smooth((u - 0.94) / 0.06));
          const s = from + (to - from) * k, lift = sin(k * PI) * 0.09;
          const p: V3 = [-0.42 + d * 0.21, 0.76 - (s + l / 2) * 0.14, 0.055 + lift];
          const o = new Float32Array(m);
          for (let q = 0; q < 3; q++) o[12 + q] = m[q]! * p[0] + m[4 + q]! * p[1] + m[8 + q]! * p[2];
          return o;
        });
      },
    };
  },

  // A penguin at a terminal.
  "linux-systems"() {
    const wing = (s: number) => ball(1, DARK, { p: [s * 0.03, -0.2, 0], s: [0.055, 0.24, 0.12] });
    const text = (rows: number[]) => join(rows.map((l, i) => box(l, 0.028, 0.012, 0x6cf09c, { glow: true, p: [-0.24 + l / 2, 0.13 - i * 0.07, 0] })));
    return {
      foot: 0.55,
      still: at(join(
        box(0.72, 0.54, 0.12, CREAM, { p: [0, 0.42, 0], round: 0.45 }), box(0.6, 0.42, 0.03, 0x11251a, { p: [0, 0.42, 0.052], round: 0.4 }),
        box(0.3, 0.16, 0.22, 0xc4b594, { p: [0, 0.07, 0] }), box(0.56, 0.05, 0.2, CREAM, { p: [-0.02, 0.03, 0.3], round: 0.4 }),
        range(12, (i) => box(0.06, 0.02, 0.04, 0xa89a7c, { p: [-0.21 + (i % 6) * 0.076, 0.06, 0.26 + Math.floor(i / 6) * 0.07] })),
      ), [0.42, 0, 0], [0, -0.3, 0]),
      moving: [
        join(
          ball(1, DARK, { p: [0, 0.42, 0], s: [0.3, 0.42, 0.27] }), ball(1, WHITE, { p: [0, 0.38, 0.07], s: [0.23, 0.34, 0.22] }), ball(0.21, DARK, { p: [0, 0.86, 0.02] }),
          cyl(0, 0.07, 0.17, ORANGE, { p: [0, 0.83, 0.26], r: [PI / 2, 0, 0] }), eyes(0.91, 0.17, 0.075, 0.03),
          sides((s) => ball(1, ORANGE, { p: [s * 0.13, 0.03, 0.18], s: [0.11, 0.04, 0.17] })),
        ),
        wing(-1), wing(1), ...[[0.18], [0.3], [0.12], [0.36], [0.22]].map(text),
      ],
      pose(t) {
        const sway = sin(t * 5) * 0.07, p: V3 = [-0.38 + sin(t * 2.5) * 0.02, 0, 0.05];
        const tap = (o: number) => -0.9 - 0.35 * max(0, sin(t * 11 + o));
        const lines = Math.floor(loop(t + 2.4, 5) * 6);
        const w = (s: number): Mat => { const m = matrix(p, [0, 0.55, sway]); const q: V3 = [s * 0.27, 0.64, 0.04]; const o = matrix(undefined, [t ? tap(s * 1.5) : -0.15, 0.55, s * 0.2 + sway]);
          for (let k = 0; k < 3; k++) o[12 + k] = m[k]! * q[0] + m[4 + k]! * q[1] + m[8 + k]! * q[2] + m[12 + k]!; return o; };
        return [matrix(p, [0, 0.55, sway]), w(-1), w(1), ...range(5, (i) => (i < lines ? matrix([0.42 - 0.022, 0.42 - i * 0.07, 0.072], [0, -0.3, 0]) : GONE))];
      },
    };
  },

  // ── The timeline ──────────────────────────────────────────────────────────

  // Dow: a flask, giving off blocks of data that stack up.
  dow() {
    const heaps: V3[] = [[0.5, 0.065, 0.12], [0.62, 0.065, -0.06], [0.55, 0.19, 0.03]];
    return {
      foot: 0.45,
      still: join(
        cyl(0.236, 0.43, 0.36, RED, { p: [0, 0.18, 0] }), cyl(0.1, 0.245, 0.3, 0xd6ecee, { p: [0, 0.5, 0] }), cyl(0.1, 0.1, 0.4, 0xd6ecee, { p: [0, 0.8, 0] }),
        ring(0.115, 0.03, 0xb9d6da, { p: [0, 1, 0], r: [PI / 2, 0, 0] }),
      ),
      moving: [box(0.13, 0.13, 0.13, YELLOW), box(0.13, 0.13, 0.13, TEAL), box(0.13, 0.13, 0.13, BLUE)],
      pose: (t, lift) => range(3, (i) => {
        const u = loop(t + 1.2 + i * 1.2, 3.6), up = smooth(lift);
        // Up and away one after another; with nobody about, a heap on the sand.
        const size = 1 + (smooth(u * 6) * (1 - smooth((u - 0.85) / 0.15)) - 0.99) * up;
        const heap = heaps[i]!;
        return matrix([heap[0] + (sin(u * 7 + i) * 0.09 - heap[0]) * up, heap[1] + (1.0 + u * 0.62 - heap[1]) * lift, heap[2] * (1 - up)], [u * 4 * up, 0.5 + i + u * 5 * up, 0.3 * up], size);
      }),
    };
  },

  // Engelken Lab: a brain with a network over it. One neuron fires, and the
  // spike hops along the wires to the next.
  engelken() {
    const fold = (x: number, y: number, z: number) => {
      const w = sin(9 * x + 2.2 * sin(6 * z + 1)) + sin(8 * y + 2.4 * sin(5 * x + 7 * z)) + sin(9 * z + 2 * sin(7 * y));
      const cleft = Math.exp(-((x / 0.07) ** 2)) * smooth((y + 0.35) / 0.4);
      const squash = 1 / Math.hypot(x / 0.41, y / 0.34, z / 0.46);
      return squash * (1 + 0.075 * (Math.sqrt(abs(w) + 0.05) - 0.8) - 0.17 * cleft);
    };
    const skin = (x: number, y: number, z: number): V3 => {
      const l = Math.hypot(x, y, z), r = fold(x / l, y / l, z / l) + 0.02;
      return [x / l * r, y / l * r + 0.66, z / l * r];
    };
    const spots = ([[-0.75, 0.5, 0.6], [-0.35, 0.95, 0.35], [-0.3, 0.12, 1], [0.32, 0.55, 0.85], [0.8, 0.75, 0.2], [0.85, -0.05, 0.6], [0.3, -0.25, 0.95], [-0.85, -0.15, 0.6]] as V3[]).map((v) => skin(...v));
    // Fired in this order; each wire arches off the surface.
    const path = [0, 1, 3, 4, 5, 6, 2, 7, 0], hop = (k: number, u: number): V3 => {
      const a = spots[path[k]!]!, b = spots[path[k + 1]!]!, m = [0, 1, 2].map((c) => a[c]! + (b[c]! - a[c]!) * u) as [number, number, number];
      const up = 1 + 0.42 * sin(u * PI) * Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      return [m[0] * up, 0.66 + (m[1] - 0.66) * up, m[2] * up];
    };
    return {
      foot: 0.24,
      still: join(
        blob(fold, PINK, { p: [0, 0.66, 0] }),
        ball(1, 0xd9777f, { p: [0, 0.42, -0.24], s: [0.2, 0.13, 0.17] }), rod([0, 0.42, -0.08], [0, 0.12, 0], 0.055, 0xf0b0a8),
        cyl(0.2, 0.24, 0.09, NAVY, { p: [0, 0.045, 0] }), ring(0.205, 0.018, YELLOW, { p: [0, 0.085, 0], r: [PI / 2, 0, 0] }),
        range(8, (k) => tube(range(9, (i) => hop(k, i / 8)), 0.0125, YELLOW, { per: 2 })),
        spots.map((p) => ball(0.047, TEAL, { p })),
      ),
      moving: [...spots.map(() => ball(0.06, 0xfff2b0, { glow: true })), ball(0.034, 0xffffff, { glow: true }), ...range(5, () => rod([0, 0.09, 0], [0, 0.15, 0], 0.012, YELLOW, { glow: true }))],
      pose(t) {
        const u = loop(t, 4.8) * 8, k = min(7, Math.floor(u)), f = u - k;
        const since = (i: number) => ((u - path.indexOf(i)) % 8 + 8) % 8;
        const from = spots[path[k]!]!, flash = 1 - smooth(f / 0.45);
        const lean = Math.atan2(from[0], from[1] - 0.66);
        return [...spots.map((p, i) => { const a = since(i); return a < 1.6 && t > 0 ? matrix(p, undefined, 1.35 - 0.8 * smooth(a / 1.6)) : GONE; }),
          t > 0 ? matrix(hop(k, smooth(f))) : GONE,
          // A little burst where it has just fired.
          ...range(5, (i) => (t > 0 && flash > 0.05 ? matrix(from, [0.5, 0, -lean + (i - 2) * 0.55], [1, 0.75 + 0.5 * (1 - flash), flash]) : GONE))];
      },
    };
  },

  // Motate: a microphone saying hello in two languages.
  motate() {
    const word = (strokes: V3[][], x: number) => join(strokes.map((s) => tube(s, 0.014, 0xffffff, { p: [x, 0, 0.058], per: 3 })));
    const H: V3[][] = [[[0, -0.07, 0], [0, 0.08, 0]], [[0.09, -0.07, 0], [0.09, 0.08, 0]], [[0, 0.005, 0], [0.09, 0.005, 0]]];
    const I: V3[][] = [[[0, -0.07, 0], [0, 0.03, 0]], [[0, 0.075, 0], [0, 0.077, 0]]];
    const o = (x: number): V3[] => range(9, (i): V3 => [x + cos(i * PI / 4) * 0.04, -0.025 + sin(i * PI / 4) * 0.045, 0]);
    const OLA: V3[][] = [range(9, (i): V3 => [cos(i * PI / 4) * 0.05, 0.005 + sin(i * PI / 4) * 0.072, 0]), [[0.095, -0.07, 0], [0.095, 0.08, 0]], o(0.18), [[0.225, -0.07, 0], [0.225, 0.02, 0]], [[0.17, 0.055, 0], [0.205, 0.09, 0]]];
    const bubble = (c: number, s: number, txt: Shape) => join(box(0.42, 0.27, 0.1, c, { round: 0.5 }), cyl(0, 0.06, 0.16, c, { p: [-s * 0.1, -0.17, 0], r: [0, 0, PI + s * 0.4] }), txt);
    return {
      foot: 0.28,
      still: join(
        cyl(0.16, 0.07, 0.62, NAVY, { p: [0, 0.5, 0] }), cyl(0.25, 0.28, 0.07, NAVY, { p: [0, 0.035, 0] }), cyl(0.035, 0.035, 0.3, NAVY, { p: [0, 0.18, 0] }),
        ball(1, GREY, { p: [0, 0.95, 0], s: [0.21, 0.27, 0.21] }), ring(0.205, 0.028, YELLOW, { p: [0, 0.88, 0], r: [PI / 2, 0, 0] }),
        range(4, (i) => ring(0.212, 0.007, 0x6f767f, { p: [0, 0.95, 0], r: [0, i * PI / 4, 0], s: [1, 1.27, 1] })),
      ),
      moving: [bubble(TEAL, 1, word(OLA, -0.1)), bubble(RED, -1, join(word(H, -0.09), word(I, 0.07)))],
      pose(t) {
        const pop = (o: number) => 0.72 + 0.32 * smooth(sin(t * 2.2 + o) * 1.5 + 0.5);
        return [matrix([0.46, 1.02, 0.05], [0, 0, 0.05], pop(PI)), matrix([-0.46, 0.8, 0.05], [0, 0, -0.05], pop(0))];
      },
    };
  },

  // Attune: a VR headset reading brainwaves.
  attune() {
    const n = 15;
    return {
      foot: 0.5,
      still: join(
        box(0.86, 0.44, 0.38, WHITE, { p: [0, 0.23, 0], round: 0.49 }), box(0.72, 0.31, 0.06, NAVY, { p: [0, 0.23, 0.175], round: 0.5 }),
        ring(0.4, 0.045, GREY, { p: [0, 0.27, -0.3], r: [PI / 2, 0, 0], s: [1, 1, 1.4] }),
      ),
      moving: [...range(n, () => ball(0.019, 0x5fe3d0, { glow: true })), ...[TEAL, BLUE, PURPLE].map((c, i) => ring(0.18 + i * 0.12, 0.026, c, { arc: PI * 0.6 }))],
      pose: (t) => [
        ...range(n, (i) => { const u = i / (n - 1); return matrix([-0.28 + u * 0.56, 0.23 + sin(i * 1.15 - t * 7) * 0.085 * sin(u * PI), 0.212]); }),
        ...range(3, (i) => matrix([0, 0.5, -0.05], [0, 0, PI * 0.2], 0.9 + 0.12 * sin(t * 3 - i * 1.1))),
      ],
    };
  },

  // iMADE: a heart on its circuit board, with its trace.
  imade() {
    const outline = range(48, (i): [number, number] => { const a = (-i / 48) * PI * 2; return [(16 * sin(a) ** 3) / 34, (13 * cos(a) - 5 * cos(2 * a) - 2 * cos(3 * a) - cos(4 * a)) / 34]; });
    const trace: [number, number][] = [[-0.85, 0], [-0.35, 0], [-0.24, -0.1], [-0.08, 0.3], [0.08, -0.27], [0.2, 0.06], [0.3, 0], [0.85, 0]];
    const along = trace.map(([x, y]): V3 => [x, 0.75 + y, 0.18]);
    return {
      foot: 0.32,
      still: join(
        tube(along, 0.022, WHITE, { sharp: true }), box(0.54, 0.1, 0.36, 0x2c7a4b, { p: [0, 0.06, 0], round: 0.2 }),
        range(3, (i) => box(0.08, 0.05, 0.08, DARK, { p: [-0.16 + i * 0.16, 0.125, 0.09] })), rod([0, 0.1, 0], [0, 0.35, 0], 0.025, GREY),
        range(5, (i) => ball(0.016, YELLOW, { p: [-0.2 + i * 0.1, 0.112, 0.16] })),
      ),
      moving: [slab(outline, 0.24, RED, { bevel: 0.075 }), ball(0.045, 0xfff2b0, { glow: true })],
      pose(t) {
        const u = loop(t, 1.15), beat = 1 + 0.1 * Math.exp(-((u - 0.1) ** 2) * 160) + 0.06 * Math.exp(-((u - 0.32) ** 2) * 160);
        const k = loop(t, 2.3) * 7, i = min(6, Math.floor(k)), f = k - i, a = along[i]!, b = along[i + 1]!;
        return [matrix([0, 0.75, 0], undefined, beat), matrix([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, 0.19])];
      },
    };
  },

  // Divergence 2%: a chip that talks.
  divergence() {
    return {
      foot: 0.42,
      still: join(
        box(0.8, 0.8, 0.16, NAVY, { p: [0, 0.5, 0], round: 0.35 }), box(0.54, 0.54, 0.06, 0xb9c1cb, { p: [0, 0.5, 0.075], round: 0.45 }),
        range(6, (i) => { const q = -0.3 + i * 0.12; return join(sides((s) => [box(0.12, 0.045, 0.045, YELLOW, { p: [s * 0.44, 0.5 + q, 0] }), box(0.045, 0.12, 0.045, YELLOW, { p: [q, 0.5 + s * 0.44, 0] })]).flat()); }),
      ),
      moving: [ball(1, DARK, { gloss: true, s: [0.036, 0.055, 0.02] }), ball(1, DARK, { gloss: true, s: [0.036, 0.055, 0.02] }), ball(1, DARK, { s: [0.09, 0.05, 0.02] }), ...range(3, () => ball(0.06, 0xffffff))],
      pose(t) {
        const blink = loop(t + 1, 3.1) > 0.95 ? 0.15 : 1, talk = t ? 0.25 + 0.75 * abs(sin(t * 8)) * (sin(t * 1.9) > -0.3 ? 1 : 0) : 0.25;
        return [matrix([-0.11, 0.56, 0.11], undefined, [1, blink, 1]), matrix([0.11, 0.56, 0.11], undefined, [1, blink, 1]), matrix([0, 0.42, 0.11], undefined, [1, talk, 1]),
          ...range(3, (i) => matrix([0.52 + i * 0.13, 0.93 + i * 0.09, 0.03], undefined, 0.8 + i * 0.25 + 0.25 * sin(t * 5 - i)))];
      },
    };
  },

  // Illinois: corn, a football and a frisbee.
  illinois() {
    const kernels = range(60, (n) => { const r = Math.floor(n / 6), y = 0.28 + r * 0.08, q = 0.165 * Math.sqrt(max(0, 1 - ((y - 0.62) / 0.55) ** 2)), a = ((n % 6) + (r % 2) * 0.5) * (PI / 3); return ball(1, r % 3 ? YELLOW : PALE, { p: [cos(a) * q, y, sin(a) * q], s: [0.075, 0.05, 0.075] }); });
    const patches = ([[0, 0, 1], [0.8, 0.5, 0.35], [-0.8, 0.5, 0.35], [0, 0.95, 0.25], [0.55, -0.7, 0.5], [-0.55, -0.7, 0.5], [0, 0, -1], [0.8, -0.3, -0.5], [-0.8, -0.3, -0.5], [0, 0.7, -0.7]] as V3[])
      .map((v) => { const l = Math.hypot(...v); return ball(0.062, DARK, { p: [v[0] / l * 0.152, v[1] / l * 0.152, v[2] / l * 0.152] }); });
    return {
      foot: 0.3,
      still: join(ball(1, YELLOW, { p: [0, 0.62, 0], s: [0.17, 0.53, 0.17] }), kernels,
        [0.2, 2.3, 4.4].map((a) => ball(1, GREEN, { p: [cos(a) * 0.17, 0.3, sin(a) * 0.17], r: [sin(a) * 0.35, 0, -cos(a) * 0.35], s: [0.1, 0.38, 0.07] }))),
      moving: [join(ball(0.2, WHITE), patches), join(cyl(0.18, 0.23, 0.055, 0xe8622a), ring(0.15, 0.012, PALE, { p: [0, 0.032, 0], r: [PI / 2, 0, 0] }))],
      pose(t, lift) {
        const hop = abs(sin(t * 2.4)), a = t * 1.3 + 2.6, up = smooth(lift);
        return [matrix([0.5, 0.2 + hop * 0.35 * lift, 0.25], [t * 2, 0, t]),
          // Circling overhead; with nobody watching, it glides down flat on the sand.
          matrix([-0.46 + (cos(a) * 0.62 + 0.46) * up, 0.05 + (0.97 + 0.1 * sin(t * 2)) * lift, 0.34 + (sin(a) * 0.36 - 0.1) * up], [0.2 * up, t * 9, 0.22 * up])];
      },
    };
  },

  // Science Gurus: a DNA helix with one marker lit.
  "science-gurus"() {
    const strand = (k: number) => range(21, (i): V3 => [cos(i * 0.48 + k) * 0.26, i * 0.063 - 0.06, sin(i * 0.48 + k) * 0.26]);
    const a = strand(0), b = strand(PI);
    return {
      foot: 0.3,
      moving: [join(
        tube(a, 0.05, BLUE, { per: 3 }), tube(b, 0.05, ORANGE, { per: 3 }),
        range(10, (i) => { const p = a[i * 2 + 1]!, q = b[i * 2 + 1]!, m: V3 = [0, p[1], 0], hot = i === 5, c = [RED, GREEN, YELLOW, PINK][i % 4]!;
          return join(rod(p, m, hot ? 0.038 : 0.025, hot ? PALE : c, { glow: hot }), rod(m, q, hot ? 0.038 : 0.025, hot ? PALE : TEAL, { glow: hot })); }),
      )],
      pose: (t) => [matrix(undefined, [0, t * 1.1, 0])],
    };
  },
};

/** Wheel turn, in radians for each second of the car's clock. */
export const CAR_SPIN = 9;
