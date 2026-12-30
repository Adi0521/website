/**
 * The message bottle beside each sign: where the sign's writing is kept.
 *
 * Opening one runs 0..1 (SignProp.open). The cork pops, the rolled note rises
 * out of the neck and turns level, and from PAGE on the note is the scroll that
 * common/sign.glsl draws unrolling, so the two must meet: same place, same
 * size. Only the glass is seen through; it goes in a pass of its own.
 */

import type { PropDraw } from "../gl/props";
import { PAGE, type SignProp } from "../about/sign";
import { axes } from "./signs";
import { ball, cyl, join, matrix, multiply, turned, type Shape, type V3 } from "./shape";

/** On a sign's axes, a touch into the sand and leaning away from the board. */
const STAND: V3 = [0.29, -0.014, 0.17];
const LEAN = -0.24;
/** Up the bottle: its cork, and the middle of the note inside. */
const CORK = 0.171, INSIDE = 0.072;
export const PAPER = 0xe6d3a8;
const NOTE_R = 0.0105;

const smooth = (v: number): number => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
const once = <T>(make: () => T): (() => T) => { let v: T | undefined; return () => (v ??= make()); };

const glass = once(() => turned([
  [0.0205, 0.170], [0.0205, 0.160], [0.0158, 0.155], [0.0150, 0.132], [0.0205, 0.119], [0.0345, 0.100], [0.0365, 0.084], [0.0365, 0.014], [0.0310, 0.002], [0, 0.002],
], 0xffffff));
const cork = once(() => cyl(0.0165, 0.0135, 0.03, 0xb98a55));
const mound = once(() => ball(1, 0xcfbd96, { sand: true, s: [0.062, 0.017, 0.055] }));
/** The note rolled up, `hw` either side of its middle, tied with a red string. */
const rolled = new Map<number, Shape>();
export const note = (hw: number, r = NOTE_R): Shape => {
  if (!rolled.has(hw)) rolled.set(hw, join(cyl(r, r, 2 * hw, PAPER), cyl(r * 1.12, r * 1.12, r * 0.5, 0xd3352b)));
  return rolled.get(hw)!;
};

export function bottle(s: SignProp): { draws: PropDraw[]; glass: PropDraw[] } {
  if (!s.scroll || !s.kind || s.kind === "letter") return { draws: [], glass: [] };
  const here = axes(s.right, s.rest.up, s.rest.normal, s.rest.foot);
  const stand = multiply(here, matrix(STAND, [0, 0, LEAN]));
  const p = s.open;
  const [, hw, , yt] = s.scroll;
  /** A point up the bottle's middle, on the sign's axes. */
  const up = (y: number): V3 => [STAND[0] - Math.sin(LEAN) * y, STAND[1] + Math.cos(LEAN) * y, STAND[2]];

  const draws: PropDraw[] = [{ shape: mound(), model: multiply(here, matrix([STAND[0], 0, STAND[2]])) }];
  // The cork eases up out of the neck, then hops off onto the sand.
  const lift = Math.min(1, p / 0.08) * 0.014, hop = Math.min(1, Math.max(0, (p - 0.08) / 0.24));
  const from = up(CORK + lift), to: V3 = [STAND[0] + 0.095, 0.012, STAND[2] + 0.05];
  draws.push({
    shape: cork(),
    model: multiply(here, matrix(
      [from[0] + (to[0] - from[0]) * hop, from[1] + (to[1] - from[1]) * hop + 0.34 * hop * (1 - hop), from[2] + (to[2] - from[2]) * hop],
      [hop * 0.5, 0, LEAN - hop * (4.5 * Math.PI + 0.15 - LEAN)],
    )),
  });
  // Straight up out of the neck, then level, where the page takes over.
  if (p <= PAGE) {
    const rise = smooth((p - 0.14) / 0.28), turn = smooth((p - 0.4) / (PAGE - 0.4));
    const out = up(INSIDE + rise * 0.16);
    const end: V3 = [s.scrollAt[0], yt - 0.0035 - NOTE_R, s.scrollAt[1]];
    draws.push({
      shape: note(hw),
      model: multiply(here, matrix(
        [0, 1, 2].map((k) => out[k]! + (end[k]! - out[k]!) * turn) as unknown as V3,
        [0, 0, LEAN + (Math.PI / 2 - LEAN) * turn],
      )),
    });
  }
  return { draws, glass: [{ shape: glass(), model: stand }] };
}
