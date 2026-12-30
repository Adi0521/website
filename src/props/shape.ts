/**
 * A small kit for modelling the beach's soft-clay sprites in code: rounded
 * primitives with colours baked into their vertices, joined into one mesh.
 *
 * Every builder returns a Shape, and every one takes the same options: `p`
 * position, `r` rotation (radians, applied z then y then x), `s` scale.
 */

export type V3 = readonly [number, number, number];

export interface Shape {
  /** x y z, nx ny nz, and a packed colour, per vertex. */
  pos: number[];
  nor: number[];
  /** Linear r g b, and the finish: 0 matte .. 0.5 glossy, 1 glowing. */
  col: number[];
  idx: number[];
}

export interface Opts {
  p?: V3;
  r?: V3;
  s?: number | V3;
  /** Wet-looking: eyes. */
  gloss?: boolean;
  /** Lit from within: lamps and screens. */
  glow?: boolean;
  /** Beach sand: takes the ground's own grain (render.frag). */
  sand?: boolean;
}

/** Column-major 4x4. */
export type Mat = Float32Array;

export function matrix(p: V3 = [0, 0, 0], r: V3 = [0, 0, 0], s: number | V3 = 1): Mat {
  const [sx, sy, sz] = typeof s === "number" ? [s, s, s] : s;
  const [a, b, c, d, e, f] = [Math.cos(r[0]), Math.sin(r[0]), Math.cos(r[1]), Math.sin(r[1]), Math.cos(r[2]), Math.sin(r[2])];
  return new Float32Array([
    c * e * sx, (a * f + b * e * d) * sx, (b * f - a * e * d) * sx, 0,
    -c * f * sy, (a * e - b * f * d) * sy, (b * e + a * f * d) * sy, 0,
    d * sz, -b * c * sz, a * c * sz, 0,
    p[0], p[1], p[2], 1,
  ]);
}

export function multiply(a: Mat, b: Mat): Mat {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) o[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return o;
}

const unit = (x: number, y: number, z: number): [number, number, number] => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
const cross = (a: V3, b: V3): [number, number, number] => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
const sub = (a: V3, b: V3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const lin = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** An sRGB hex colour in the linear light the shader works in. */
export const linear = (hex: number): [number, number, number] => [
  lin((hex >> 16) / 255), lin(((hex >> 8) & 255) / 255), lin((hex & 255) / 255),
];

export function join(...shapes: (Shape | Shape[])[]): Shape {
  const out: Shape = { pos: [], nor: [], col: [], idx: [] };
  for (const s of shapes.flat()) {
    const base = out.pos.length / 3;
    // Not push(...): a big mesh overflows the argument list.
    for (const v of s.pos) out.pos.push(v);
    for (const v of s.nor) out.nor.push(v);
    for (const v of s.col) out.col.push(v);
    for (const v of s.idx) out.idx.push(v + base);
  }
  return out;
}

/** Moves a whole shape. */
export function at(shape: Shape, p?: V3, r?: V3, s?: number | V3): Shape {
  const m = matrix(p, r, s);
  const col = (k: number): V3 => [m[k * 4]!, m[k * 4 + 1]!, m[k * 4 + 2]!];
  // Normals go by the cofactors, which are right for uneven scales too.
  const n0 = cross(col(1), col(2)), n1 = cross(col(2), col(0)), n2 = cross(col(0), col(1));
  const pos: number[] = [], nor: number[] = [];
  for (let i = 0; i < shape.pos.length; i += 3) {
    const x = shape.pos[i]!, y = shape.pos[i + 1]!, z = shape.pos[i + 2]!;
    for (let k = 0; k < 3; k++) pos.push(m[k]! * x + m[4 + k]! * y + m[8 + k]! * z + m[12 + k]!);
    const a = shape.nor[i]!, b = shape.nor[i + 1]!, c = shape.nor[i + 2]!;
    nor.push(...unit(n0[0] * a + n1[0] * b + n2[0] * c, n0[1] * a + n1[1] * b + n2[1] * c, n0[2] * a + n1[2] * b + n2[2] * c));
  }
  return { pos, nor, col: shape.col, idx: shape.idx };
}

function paint(pos: number[], nor: number[], idx: number[], color: number, o: Opts): Shape {
  const c = [...linear(color), o.glow ? 1 : o.gloss ? 0.5 : o.sand ? 0.15 : 0];
  const col: number[] = [];
  for (let i = 0; i < pos.length; i += 3) col.push(c[0]!, c[1]!, c[2]!, c[3]!);
  const s = { pos, nor, col, idx };
  return o.p || o.r || o.s !== undefined ? at(s, o.p, o.r, o.s) : s;
}

/** Indices for a (m+1) x (n+1) grid of vertices. */
function grid(m: number, n: number, base = 0): number[] {
  const idx: number[] = [];
  for (let i = 0; i < m; i++)
    for (let j = 0; j < n; j++) {
      const a = base + i * (n + 1) + j, b = a + n + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  return idx;
}

/** A profile of [radius, y, normal r, normal y] spun round the y axis. */
function lathe(profile: V4[], color: number, o: Opts, around = 28): Shape {
  const pos: number[] = [], nor: number[] = [];
  for (const [r, y, nr, ny] of profile)
    for (let j = 0; j <= around; j++) {
      const a = (j / around) * Math.PI * 2;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
      nor.push(...unit(Math.cos(a) * nr, ny, Math.sin(a) * nr));
    }
  return paint(pos, nor, grid(profile.length - 1, around), color, o);
}
type V4 = [number, number, number, number];

/** An outline of [radius, y] from the top down, smoothed and spun round. */
export function turned(pts: [number, number][], color: number, o: Opts = {}): Shape {
  const P = (i: number) => pts[Math.max(0, Math.min(pts.length - 1, i))]!;
  const fine: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++)
    for (let k = 0; k < 6; k++) {
      const t = k / 6, [a, b, c, d] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
      fine.push([0, 1].map((q) => 0.5 * (2 * b[q]! + (c[q]! - a[q]!) * t + (2 * a[q]! - 5 * b[q]! + 4 * c[q]! - d[q]!) * t * t
        + (3 * b[q]! - a[q]! - 3 * c[q]! + d[q]!) * t ** 3)) as [number, number]);
    }
  fine.push(pts[pts.length - 1]!);
  return lathe(fine.map(([r, y], i): V4 => {
    const a = fine[Math.max(0, i - 1)]!, b = fine[Math.min(fine.length - 1, i + 1)]!;
    return [Math.max(0, r), y, a[1] - b[1], b[0] - a[0]];
  }), color, o);
}

export function ball(radius: number, color: number, o: Opts = {}): Shape {
  // Rounder the bigger it is: a kernel of corn needs few sides.
  const size = radius * (o.s === undefined ? 1 : typeof o.s === "number" ? o.s : Math.max(...o.s));
  const n = size < 0.045 ? 6 : size < 0.1 ? 9 : size < 0.2 ? 12 : 16;
  const profile = Array.from({ length: n + 1 }, (_, i): V4 => {
    const a = (i / n) * Math.PI;
    return [Math.sin(a) * radius, Math.cos(a) * radius, Math.sin(a), Math.cos(a)];
  });
  return lathe(profile, color, o, n * 2 - 4);
}

/** A ball whose radius in each direction is `radius(x, y, z)`. */
export function blob(radius: (x: number, y: number, z: number) => number, color: number, o: Opts = {}): Shape {
  const m = 44, n = 64;
  const on = (i: number, j: number): V3 => {
    const a = (i / m) * Math.PI, b = (j / n) * Math.PI * 2;
    const d: V3 = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
    const r = radius(...d);
    return [d[0] * r, d[1] * r, d[2] * r];
  };
  const pos: number[] = [], nor: number[] = [];
  for (let i = 0; i <= m; i++)
    for (let j = 0; j <= n; j++) {
      pos.push(...on(i, j));
      const k = Math.min(m - 0.5, Math.max(0.5, i));
      nor.push(...unit(...cross(sub(on(k, j + 0.5), on(k, j - 0.5)), sub(on(k + 0.5, j), on(k - 0.5, j)))));
    }
  return paint(pos, nor, grid(m, n), color, o);
}

/** A cylinder or cut-off cone with softened rims. Either radius may be 0. */
export function cyl(top: number, bottom: number, h: number, color: number, o: Opts = {}): Shape {
  const [ny, nr] = [(bottom - top) / h, 1];
  const l = Math.hypot(ny, nr);
  const side: [number, number] = [nr / l, ny / l];
  const b = Math.min(h * 0.3, Math.max(top, bottom) * 0.14);
  const bt = Math.min(b, top), bb = Math.min(b, bottom);
  const profile: V4[] = [];
  if (top > 0) profile.push([0, h / 2, 0, 1], [top - bt, h / 2, 0, 1]);
  const rim = (r: number, y: number, c: number, up: 1 | -1) => {
    for (let i = 0; i <= 4; i++) {
      const a = ((up > 0 ? i : 4 - i) / 4) * (Math.PI / 2);
      const nn: [number, number] = [Math.sin(a), Math.cos(a) * up];
      profile.push([r - c + c * nn[0], y - up * c + c * nn[1], nn[0] * side[0], nn[1] + side[1] * Math.sin(a)]);
    }
  };
  if (top > 0) rim(top, h / 2, bt, 1);
  else profile.push([0, h / 2, side[0], side[1]]);
  if (bottom > 0) {
    rim(bottom, -h / 2, bb, -1);
    profile.push([bottom - bb, -h / 2, 0, -1], [0, -h / 2, 0, -1]);
  } else profile.push([0, -h / 2, side[0], side[1]]);
  return lathe(profile, color, o);
}

/** A box with rounded edges; `round` is the radius as a part of its thinnest side. */
export function box(w: number, h: number, d: number, color: number, o: Opts & { round?: number } = {}): Shape {
  const r = Math.min(w, h, d) * Math.min(0.499, o.round ?? 0.3);
  const e: V3 = [w / 2 - r, h / 2 - r, d / 2 - r];
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const steps = [-1, -0.8, -0.45, 0, 0]; // half an edge's worth; mirrored below
  // Points along one side: the corner arc, then straight across, then the arc.
  const along = (k: number): [number, number][] => [
    ...steps.slice(0, 4).map((t): [number, number] => [-e[k]!, t]),
    ...steps.slice(0, 4).reverse().map((t): [number, number] => [e[k]!, -t]),
  ];
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [-1, 1]) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      const base = pos.length / 3;
      const us = along(u), vs = along(v);
      for (const [cu, tu] of us)
        for (const [cv, tv] of vs) {
          const n: [number, number, number] = [0, 0, 0];
          n[axis] = sign;
          n[u] = tu;
          n[v] = tv;
          const q = unit(...n);
          const c: [number, number, number] = [0, 0, 0];
          c[axis] = sign * e[axis]!;
          c[u] = cu;
          c[v] = cv;
          pos.push(c[0] + q[0] * r, c[1] + q[1] * r, c[2] + q[2] * r);
          nor.push(...q);
        }
      idx.push(...grid(us.length - 1, vs.length - 1, base));
    }
  return paint(pos, nor, idx, color, o);
}

/** A round tube along a smooth path through `pts`, with rounded ends. */
export function tube(pts: V3[], radius: number, color: number, o: Opts & { closed?: boolean; sharp?: boolean; per?: number } = {}): Shape {
  const n = pts.length;
  const P = (i: number): V3 => (o.closed ? pts[((i % n) + n) % n]! : pts[Math.max(0, Math.min(n - 1, i))]!);
  const per = o.sharp ? 1 : (o.per ?? 5);
  const path: V3[] = [];
  const spans = o.closed ? n : n - 1;
  for (let i = 0; i < spans; i++) {
    const [a, b, c, d] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      path.push([0, 1, 2].map((q) => o.sharp ? b[q]! : 0.5 * (2 * b[q]! + (c[q]! - a[q]!) * t
        + (2 * a[q]! - 5 * b[q]! + 4 * c[q]! - d[q]!) * t2 + (3 * b[q]! - a[q]! - 3 * c[q]! + d[q]!) * t3)) as unknown as V3);
    }
  }
  path.push(P(spans));
  const around = radius < 0.03 ? 8 : 12;
  const pos: number[] = [], nor: number[] = [];
  let side: V3 | null = null;
  let rings = 0;
  const ring = (c: V3, dir: V3, r: number, slant: number) => {
    const w = cross(dir, side!);
    for (let j = 0; j <= around; j++) {
      const a = (j / around) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a);
      const q = [0, 1, 2].map((k) => side![k]! * x + w[k]! * y);
      pos.push(c[0] + q[0]! * r, c[1] + q[1]! * r, c[2] + q[2]! * r);
      nor.push(...unit(q[0]! + dir[0] * slant, q[1]! + dir[1] * slant, q[2]! + dir[2] * slant));
    }
    rings++;
  };
  path.forEach((c, i) => {
    const last = path.length - 1;
    const dir = unit(...sub(o.closed ? path[(i + 1) % last]! : path[Math.min(last, i + 1)]!, o.closed ? path[(i - 1 + last) % last]! : path[Math.max(0, i - 1)]!));
    // Carry the last ring's frame along, so the tube never twists.
    const s: V3 = side ?? cross(dir, Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
    const dot: number = s[0] * dir[0] + s[1] * dir[1] + s[2] * dir[2];
    side = unit(s[0] - dir[0] * dot, s[1] - dir[1] * dot, s[2] - dir[2] * dot);
    const end = (sign: number, k: number) => {
      const a = (k / 3) * (Math.PI / 2);
      ring([0, 1, 2].map((q) => c[q]! + dir[q]! * sign * Math.sin(a) * radius) as unknown as V3, dir, Math.max(1e-4, Math.cos(a) * radius), sign * Math.tan(Math.min(a, 1.5)));
    };
    if (!o.closed && i === 0) for (let k = 3; k > 0; k--) end(-1, k);
    ring(c, dir, radius, 0);
    if (!o.closed && i === last) for (let k = 1; k <= 3; k++) end(1, k);
  });
  return paint(pos, nor, grid(rings - 1, around), color, o);
}

/** A straight rod with rounded ends. */
export const rod = (a: V3, b: V3, radius: number, color: number, o: Opts = {}): Shape =>
  tube([a, b], radius, color, { ...o, sharp: true });

/** A ring lying in the xy plane, or an arc of one from angle 0. */
export function ring(R: number, radius: number, color: number, o: Opts & { arc?: number } = {}): Shape {
  const full = o.arc === undefined;
  const n = full ? 14 : 9;
  const pts = Array.from({ length: full ? n : n + 1 }, (_, i): V3 => {
    const a = (i / n) * (o.arc ?? Math.PI * 2);
    return [Math.cos(a) * R, Math.sin(a) * R, 0];
  });
  return tube(pts, radius, color, { ...o, closed: full, per: 3 });
}

/** A flat outline (anticlockwise) given thickness `d` and softened edges. */
export function slab(outline: [number, number][], d: number, color: number, o: Opts & { bevel?: number } = {}): Shape {
  const n = outline.length;
  const b = Math.min(o.bevel ?? 0.02, d / 2);
  const out = outline.map((q, i): [number, number] => {
    const p = outline[(i - 1 + n) % n]!, r = outline[(i + 1) % n]!;
    const a = unit(q[1] - p[1], p[0] - q[0], 0), c = unit(r[1] - q[1], q[0] - r[0], 0);
    const m = unit(a[0] + c[0], a[1] + c[1], 0);
    return [m[0], m[1]];
  });
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const steps = 4;
  // Front edge to back edge: a quarter turn, the wall, a quarter turn.
  const rows: [number, number, number, number][] = [];
  for (let k = 0; k <= steps; k++) {
    const a = (k / steps) * (Math.PI / 2);
    rows.push([Math.sin(a) * b - b, d / 2 - b + Math.cos(a) * b, Math.sin(a), Math.cos(a)]);
  }
  for (const [off, z, nx, nz] of [...rows].reverse()) rows.push([off, -z, nx, -nz]);
  for (const [off, z, nx, nz] of rows)
    for (let i = 0; i <= n; i++) {
      const q = outline[i % n]!, m = out[i % n]!;
      pos.push(q[0] + m[0] * off, q[1] + m[1] * off, z);
      nor.push(...unit(m[0] * nx, m[1] * nx, nz));
    }
  idx.push(...grid(rows.length - 1, n));
  const inner = outline.map((q, i): [number, number] => [q[0] - out[i]![0] * b, q[1] - out[i]![1] * b]);
  for (const sign of [1, -1]) {
    const base = pos.length / 3;
    for (const [x, y] of inner) {
      pos.push(x, y, (sign * d) / 2);
      nor.push(0, 0, sign);
    }
    idx.push(...ears(inner).map((i) => i + base));
  }
  return paint(pos, nor, idx, color, o);
}

/** Ear clipping: triangles for a simple outline, hollows and all. */
function ears(poly: [number, number][]): number[] {
  const left = poly.map((_, i) => i);
  const out: number[] = [];
  const area = (a: number, b: number, c: number) =>
    (poly[b]![0] - poly[a]![0]) * (poly[c]![1] - poly[a]![1]) - (poly[c]![0] - poly[a]![0]) * (poly[b]![1] - poly[a]![1]);
  for (let guard = poly.length * poly.length; left.length > 3 && guard > 0; guard--) {
    const n = left.length;
    const k = left.findIndex((b, i) => {
      const a = left[(i - 1 + n) % n]!, c = left[(i + 1) % n]!;
      return area(a, b, c) > 0 && !left.some((p) => p !== a && p !== b && p !== c
        && area(a, b, p) >= 0 && area(b, c, p) >= 0 && area(c, a, p) >= 0);
    });
    if (k < 0) break;
    out.push(left[(k - 1 + n) % n]!, left[k]!, left[(k + 1) % n]!);
    left.splice(k, 1);
  }
  if (left.length >= 3) out.push(left[0]!, left[1]!, left[2]!);
  return out;
}

/** A thin sheet bent along its height: `bend(t)` is its z at t = 0 bottom .. 1 top. */
export function sheet(w: number, h: number, bend: (t: number) => number, color: number, o: Opts = {}): Shape {
  const n = 20;
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (const face of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const t = i / n, slope = (bend(Math.min(1, t + 0.01)) - bend(Math.max(0, t - 0.01))) / (0.02 * h);
      for (const x of [-w / 2, w / 2]) {
        pos.push(x, (t - 0.5) * h, bend(t) + face * 0.004);
        nor.push(...unit(0, -slope * face, face));
      }
    }
    idx.push(...grid(n, 1, base));
  }
  return paint(pos, nor, idx, color, o);
}
