/**
 * The signs' timber, as clay: planks hung from a frame, and arrows on a post.
 *
 * Only the wood is here. Each piece is placed on its sign's own axes
 * (about/sign.ts), so a plank swings with its words and its scroll; the words
 * themselves are painted on by the shader, from the signs' atlas.
 */

import type { PropDraw } from "../gl/props";
import type { SignProp } from "../about/sign";
import { cyl, join, rod, slab, type Mat, type Shape, type V3 } from "./shape";

const WOOD = 0x7f5a3c, POST = 0x73503a, ROPE = 0xd9c59a, YELLOW = 0xf7b50c, TEAL = 0x2f9c95, CORAL = 0xe0654a;

/** The hanging frame, on a sign's axes. The right-hand post stands clear of
 *  the scroll at the plank's end. */
export const FRAME = { left: -0.232, right: 0.327, bar: 0.392 };

/** An outline with its corners rounded off, `r` from each. */
function soften(pts: [number, number][], r: number): [number, number][] {
  return pts.flatMap((q, i) => {
    const toward = (p: [number, number]): [number, number] => {
      const l = Math.hypot(p[0] - q[0], p[1] - q[1]), k = Math.min(r, l * 0.45) / l;
      return [q[0] + (p[0] - q[0]) * k, q[1] + (p[1] - q[1]) * k];
    };
    const a = toward(pts[(i + pts.length - 1) % pts.length]!), b = toward(pts[(i + 1) % pts.length]!);
    return [0, 0.25, 0.5, 0.75, 1].map((t): [number, number] => {
      const u = 1 - t;
      return [u * u * a[0] + 2 * u * t * q[0] + t * t * b[0], u * u * a[1] + 2 * u * t * q[1] + t * t * b[1]];
    });
  });
}

const made = new Map<string, Shape>();
const once = (key: string, make: () => Shape): Shape => {
  if (!made.has(key)) made.set(key, make());
  return made.get(key)!;
};

/** The plank and the ropes it hangs by. */
const plank = (bw: number, bh: number, bt: number, y: number): Shape => {
  const rope = (s: number): Shape => join(
    rod([s * 0.135, y + bh - 0.006, 0], [s * 0.135, FRAME.bar, 0], 0.0042, ROPE),
    cyl(0.0165, 0.0165, 0.011, ROPE, { p: [s * 0.135, FRAME.bar, 0], r: [0, 0, Math.PI / 2] }),
  );
  return join(
    slab(soften([[-bw, y - bh], [bw, y - bh], [bw, y + bh], [-bw, y + bh]], 0.03), 2 * bt, WOOD, { bevel: 0.008 }),
    rope(-1), rope(1),
  );
};

const frame = (): Shape => join(
  cyl(0.0105, 0.0135, 0.54, POST, { p: [FRAME.left, 0.155, 0], r: [0, 0, -0.02] }),
  cyl(0.0105, 0.0135, 0.54, POST, { p: [FRAME.right, 0.155, 0], r: [0, 0, 0.02] }),
  cyl(0.0095, 0.0105, FRAME.right - FRAME.left + 0.075, POST, { p: [(FRAME.left + FRAME.right) / 2, FRAME.bar, 0], r: [0, 0, Math.PI / 2 + 0.012] }),
);

/** `way`: +1 points right. The notched tail is at the other end. */
const arrow = (way: number, color: number, bw: number, bh: number, bt: number, y: number): Shape => {
  const h = bh * 1.08;
  const pts: [number, number][] = [[-bw - 0.02, -h], [bw - 0.01, -h], [bw + 0.085, 0], [bw - 0.01, h], [-bw - 0.02, h], [-bw + 0.012, 0]];
  const out = way > 0 ? pts : pts.map(([x, v]): [number, number] => [-x, v]).reverse();
  return join(
    slab(soften(out, 0.022).map(([x, v]): [number, number] => [x, v + y]), 2 * bt, color, { bevel: 0.008 }),
    cyl(0.0125, 0.0155, y + bh + 0.13, POST, { p: [0, (y + bh + 0.03) / 2 - 0.035, -bt - 0.011] }),
  );
};

const axes = (r: V3, u: V3, n: V3, p: V3): Mat => new Float32Array([...r, 0, ...u, 0, ...n, 0, ...p, 1]);

/** What to draw for one sign, if it is a clay one. */
export function timber(s: SignProp): PropDraw[] {
  if (!s.kind) return [];
  const [bw, bh, bt, y] = s.board;
  const here = axes(s.right, s.up, s.normal, s.foot);
  if (s.kind === "hanging") {
    return [
      { shape: once("frame", frame), model: axes(s.right, s.rest.up, s.rest.normal, s.rest.foot) },
      { shape: once(`plank${bh}`, () => plank(bw, bh, bt, y)), model: here },
    ];
  }
  const right = s.kind === "right";
  // The furthest one is coral, so the two to the left are told apart.
  const color = right ? YELLOW : s.foot[0] < -2 ? CORAL : TEAL;
  return [{ shape: once(`${s.kind}${color}`, () => arrow(right ? 1 : -1, color, bw, bh, bt, y)), model: here }];
}

/** Where its posts go into the sand, on its own axis. */
export const postsOf = (kind: SignProp["kind"]): [number, number] =>
  kind === "hanging" ? [FRAME.left, FRAME.right] : [0, 0];
