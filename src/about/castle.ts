/**
 * Adi's name on a sandcastle, in the surf where the beach begins (the walking
 * layout; the old one still stands the letters up by themselves, hero.ts).
 *
 * The castle is clay-style meshes shaded as sand. The name is engraved in its
 * wall by the shader (textCarve in common/text.glsl), from a mask painted off the
 * page's own <h1>, so the heading stays the one source of the words and their
 * face. A letter is pinned to the right-hand tower, with an arrow bobbing over
 * it: it opens as the bottles do, being one more sign as far as sign.ts knows.
 */

import type { PropDraw } from "../gl/props";
import type { TextProp } from "./hero";
import type { SignProp } from "./sign";
import { PAGE } from "./sign";
import { AZIMUTH } from "./walker";
import { note } from "../props/bottle";
import { axes } from "../props/signs";
import { ball, box, cyl, join, matrix, multiply, rod, slab, type Mat, type Shape, type V3 } from "../props/shape";

/** World z of its wall, and how far under still water it is founded. */
export const CASTLE_Z = -0.3;
const FOUND = 0.05;

/** The wall's half thickness, and how far its towers stand off its ends. */
const WALL = 0.085, OFF = 0.13;
const TOWER = 0.185;
/** How much taller than the wall its towers and its keep are, and the cones on
 *  them and the flagpoles: squat on a wide screen, where there is only a strip
 *  of sky to stand in, and as tall as they like on a phone. */
const SQUAT = { rise: 0.045, keep: 0.1, cone: 0.42, pole: 0.105 };
const TALL = { rise: 0.16, keep: 0.4, cone: 1.1, pole: 0.14 };
type Build = typeof TALL;
const SAND = 0xd2bd92, DAMP = 0xb9a27a, SLIT = 0x6f5c42;
/** Letters, in the castle's own units: one line's ink width, and two lines'. */
const INK = { one: 1.95, two: 1.2 };
/** Where the name starts above the foot of the wall, and the gap between lines. */
const BASELINE = 0.17, MARGIN = 0.085;

/** The envelope, on the tower: half width, half height, middle. */
const LETTER = { hw: 0.1, hh: 0.068, y: 0.31, z: TOWER + 0.022 };
/** Its page, the same shape as a bottle's note but bigger. */
const PAGE_HW = 0.0765, PAGE_LEN = 0.221;

const smooth = (v: number): number => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
const range = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));

const cone = (r: number, h: number, p: V3): Shape => cyl(0, r, h, SAND, { sand: true, p });
const tower = (x: number, z: number, r: number, h: number, b: Build): Shape => join(
  cyl(r * 0.88, r, h + 0.12, SAND, { sand: true, p: [x, h / 2 - 0.06, z] }),
  cyl(r * 1.02, r * 0.92, 0.055, SAND, { sand: true, p: [x, h + 0.01, z] }),
  // Eight teeth, as a bucket leaves them, and a cone dribbled on top.
  range(8, (i) => box(0.075, 0.062, 0.05, SAND, {
    sand: true, round: 0.3, p: [x + Math.sin((i / 8) * 2 * Math.PI) * r * 0.86, h + 0.06, z + Math.cos((i / 8) * 2 * Math.PI) * r * 0.86],
    r: [0, (i / 8) * 2 * Math.PI, 0],
  })),
  cone(r * 0.72, r * b.cone, [x, h + 0.035 + (r * b.cone) / 2, z]),
);
const slit = (x: number, y: number, z: number): Shape => join(
  box(0.036, 0.07, 0.02, SLIT, { sand: true, p: [x, y, z] }), cyl(0.018, 0.018, 0.02, SLIT, { sand: true, p: [x, y + 0.034, z], r: [Math.PI / 2, 0, 0] }),
);
const shell = (x: number, y: number, z: number, c: number): Shape => ball(1, c, { p: [x, y, z], s: [0.021, 0.018, 0.011] });
/** Top of a tower `h` tall, where its flag is planted. */
const peak = (r: number, h: number, b: Build): number => h + 0.035 + r * b.cone;

/** Built for a wall `w` wide and `h` high. */
function castle(w: number, h: number, b: Build): Shape {
  const n = Math.round(w / 0.2), x = w / 2 + OFF;
  return join(
    box(w + 0.1, h + 0.12, WALL * 2, SAND, { sand: true, round: 0.12, p: [0, h / 2 - 0.06, 0] }),
    // A footing the waves have rounded off.
    box(w + 0.2, 0.17, WALL * 2 + 0.09, DAMP, { sand: true, round: 0.45, p: [0, -0.005, 0] }),
    range(n, (i) => box(0.115, 0.1, WALL * 2, SAND, { sand: true, round: 0.22, p: [((i + 0.5) / n - 0.5) * w, h + 0.035, 0] })),
    tower(-x, 0, TOWER, h + b.rise, b), tower(x, 0, TOWER, h + b.rise, b),
    // The keep, behind.
    tower(-w * 0.13, -0.34, 0.2, h + b.keep, b), tower(w * 0.2, -0.3, 0.13, h + b.keep * 0.6, b),
    slit(-x, h * 0.55, TOWER * 0.93), b === TALL ? [slit(-w * 0.13, h + 0.2, -0.34 + 0.18), slit(w * 0.2, h + 0.12, -0.3 + 0.115)] : [],
    [[-x - 0.09, 0.27, 0.146], [-x + 0.09, 0.27, 0.146], [-x, 0.235, 0.177]].map(([a, b, c], i) => shell(a!, b!, c!, [0xf3b7a4, 0xffffff, 0xf3b7a4][i]!)),
    ball(1, DAMP, { sand: true, p: [-x - 0.05, -0.02, 0.06], s: [0.3, 0.07, 0.25] }),
    ball(1, DAMP, { sand: true, p: [x + 0.05, -0.02, 0.06], s: [0.3, 0.07, 0.25] }),
    [[-x, 0, peak(TOWER, h + b.rise, b)], [x, 0, peak(TOWER, h + b.rise, b)], ...(b === TALL ? [[-w * 0.13, -0.34, peak(0.2, h + b.keep, b)]] : [])].map(([a, c, y]) => rod([a!, y! - 0.05, c!], [a!, y! + b.pole, c!], 0.007, 0xf3ead6)),
  );
}
const pennant = (c: number): Shape => slab([[0, -0.042], [0.15, 0], [0, 0.042]], 0.012, c, { bevel: 0.005 });

const CREAM = 0xf8efd9, FOLD = 0xd9c7a0;
const envelope = (): Shape => {
  const { hw, hh } = LETTER;
  return join(
    box(2 * hw, 2 * hh, 0.012, CREAM, { round: 0.4 }),
    rod([-hw + 0.006, -hh + 0.006, 0.0062], [0, 0.004, 0.0062], 0.0018, FOLD), rod([hw - 0.006, -hh + 0.006, 0.0062], [0, 0.004, 0.0062], 0.0018, FOLD),
  );
};
/** Its flap and seal, hinged along the top. */
const flap = (): Shape => join(
  slab([[-LETTER.hw + 0.004, 0], [0, -0.086], [LETTER.hw - 0.004, 0]], 0.006, 0xfbf5e6, { bevel: 0.0025, p: [0, 0, 0.004] }),
  cyl(0.02, 0.02, 0.009, 0xc9281f, { gloss: true, p: [0, -0.07, 0.009], r: [Math.PI / 2, 0, 0] }),
  ball(1, 0xe2483c, { gloss: true, p: [0, -0.07, 0.0135], s: [0.011, 0.011, 0.004] }),
);
const pin = (): Shape => join(ball(0.0155, 0x2a6ff0, { gloss: true, p: [0, LETTER.hh - 0.01, 0.03] }), rod([0, LETTER.hh - 0.01, 0], [0, LETTER.hh - 0.01, 0.028], 0.004, 0xb9c4cc));
/** Points down; its tip is at the origin. */
const arrow = (): Shape => slab([[0, 0], [0.085, 0.085], [0.036, 0.085], [0.036, 0.19], [-0.036, 0.19], [-0.036, 0.085], [-0.085, 0.085]], 0.045, 0xf0503a, { bevel: 0.014 });

export class NameCastle {
  private tex: WebGLTexture | null = null;
  private text = "";
  private frame: Mat = matrix();
  private scale = 1;
  private wall = { w: 0, h: 0, build: TALL };
  private shapes: { castle: Shape; key: string } | null = null;
  private quad = { x: 0, y: 0, z: 0, halfW: 1, halfH: 1, px: 1 };
  private readonly parts = { envelope: envelope(), flap: flap(), pin: pin(), arrow: arrow(), flags: [pennant(0xe23b2e), pennant(0x2a6ff0), pennant(0xf7b50c)] };
  private time = 0;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  get ready(): boolean { return this.tex !== null; }
  get label(): string { return this.text; }

  /**
   * Paints the name and raises the castle round it, `room` wide at most and
   * centred on `x`. Where that is narrow the name goes on two lines, which
   * keeps the letters big. False while the heading has no layout yet.
   */
  build(el: HTMLElement, seaY: number, x: number, room: number): boolean {
    const label = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    if (el.offsetHeight < 4 || !label) return false;
    this.text = label;
    const lines = room < 1.9 ? label.split(" ") : [label];
    const ink = lines.length > 1 ? INK.two : INK.one;

    const cs = getComputedStyle(el), px = 200;
    const cv = document.createElement("canvas"), g = cv.getContext("2d");
    if (!g) return false;
    const setup = () => {
      g.font = `${cs.fontWeight} ${px}px ${cs.fontFamily}`;
      g.textAlign = "center";
      g.textBaseline = "alphabetic";
      g.fillStyle = "#fff";
    };
    setup();
    const size = lines.map((l) => g.measureText(l));
    const wide = Math.max(...size.map((m) => m.width));
    const asc = Math.max(...size.map((m) => m.actualBoundingBoxAscent)), lead = asc * 1.22;
    const pad = Math.round(px * 0.2);
    cv.width = Math.round(wide) + 2 * pad;
    cv.height = Math.round(asc + lead * (lines.length - 1) + 0.12 * px) + 2 * pad;
    g.fillStyle = "#000";
    g.fillRect(0, 0, cv.width, cv.height);
    setup();
    lines.forEach((l, i) => g.fillText(l, cv.width / 2, pad + asc + lead * i));

    const gl = this.gl;
    this.tex ??= gl.createTexture();
    if (!this.tex) return false;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);

    const unit = ink / wide;
    const w = ink + 2 * MARGIN, h = BASELINE + (asc + lead * (lines.length - 1)) * unit + MARGIN;
    this.wall = { w, h, build: innerWidth / innerHeight < 0.6 ? TALL : SQUAT };
    this.scale = Math.min(1, room / (w + 2 * (OFF + TOWER)));
    // Pixel row pad + asc + lead(n-1) is the lowest baseline.
    const low = pad + asc + lead * (lines.length - 1);
    this.quad = { x: 0, y: BASELINE + (low - cv.height / 2) * unit, z: WALL, halfW: (cv.width * unit) / 2, halfH: (cv.height * unit) / 2, px: cv.width };

    const c = Math.cos(AZIMUTH), s = Math.sin(AZIMUTH);
    // A small castle stands higher, or the swash would cover most of it.
    const foot: V3 = [x, seaY - FOUND + 0.07 * Math.max(0, 1 - this.scale), CASTLE_Z];
    this.frame = multiply(axes([s, 0, -c], [0, 1, 0], [c, 0, s], foot), matrix([0, 0, 0], [0, 0, 0], this.scale));
    return true;
  }

  private at(p: V3): [number, number, number] {
    const m = this.frame;
    return [0, 1, 2].map((k) => m[k]! * p[0] + m[4 + k]! * p[1] + m[8 + k]! * p[2] + m[12 + k]!) as [number, number, number];
  }
  private axis(i: number): [number, number, number] {
    return [0, 1, 2].map((k) => this.frame[i * 4 + k]! / this.scale) as [number, number, number];
  }

  /** Pins the letter where the castle now has it. */
  placeLetter(s: SignProp): void {
    const k = this.scale;
    s.foot = this.at([this.wall.w / 2 + OFF, 0, LETTER.z]);
    [s.right, s.up, s.normal] = [this.axis(0), this.axis(1), this.axis(2)];
    s.rest = { foot: [...s.foot], up: [...s.up], normal: [...s.normal] };
    s.board = [LETTER.hw * k, LETTER.hh * k, 0.012 * k, LETTER.y * k];
    s.post = [0.01 * k, 0, 0.5 * k];
    s.scroll = [1, PAGE_HW * k, PAGE_LEN * k, (LETTER.y + 0.155) * k];
    s.scrollAt = [0, 0.06 * k];
  }

  /** The wall's engraving, for the shader. */
  prop(): TextProp | null {
    if (!this.tex) return null;
    const q = this.quad, k = this.scale;
    return {
      texture: this.tex, carve: true, centre: this.at([q.x, q.y, q.z]),
      right: this.axis(0), up: this.axis(1), normal: this.axis(2),
      halfW: q.halfW * k, halfH: q.halfH * k, thickness: 0.02 * k, px: q.px,
      collar: [(this.wall.w / 2 + OFF) * k, TOWER * k, WALL * k],
      solid: false, cut: 0.5, erode: 0, soft: 0, strength: 0, crumble: 0, relief: 0,
    };
  }

  /** The castle, its flags, and the letter `s` as far open as it is. */
  draws(s: SignProp | undefined, dt: number): PropDraw[] {
    if (!this.tex) return [];
    this.time += dt;
    const { w, h, build: b } = this.wall, t = this.time, p = this.parts;
    const key = `${w} ${h}`;
    if (this.shapes?.key !== key) this.shapes = { key, castle: castle(w, h, b) };
    const x = w / 2 + OFF;
    const put = (shape: Shape, m: Mat): PropDraw => ({ shape, model: multiply(this.frame, m) });
    const flag = (i: number, a: number, y: number, z: number): PropDraw =>
      put(p.flags[i]!, matrix([a, y + b.pole - 0.045, z], [0, 0.25 * Math.sin(t * 3.1 + i * 2) + 0.1, 0.05 * Math.sin(t * 4.3 + i)]));
    const out = [
      put(this.shapes.castle, matrix()),
      flag(0, -x, peak(TOWER, h + b.rise, b), 0), flag(1, x, peak(TOWER, h + b.rise, b), 0),
      // Squat, the keep's would be behind the page's menu.
      ...(b === TALL ? [flag(2, -w * 0.13, peak(0.2, h + b.keep, b), -0.34)] : []),
    ];
    if (!s) return out;
    const o = s.open, open = smooth(o / 0.26);
    const hang = multiply(matrix([x, LETTER.y, LETTER.z]), matrix([0, 0, 0], [0, 0, 0.05 * Math.sin(t * 1.3)]));
    out.push(put(p.envelope, hang), put(p.pin, hang), put(p.flap, multiply(hang, matrix([0, LETTER.hh - 0.004, 0.004], [-2.7 * open, 0, 0]))));
    // The arrow bobs over it, and gets out of the way once it is opened.
    const show = 1 - smooth((o - 0.08) / 0.15);
    if (show > 0.01) out.push(put(p.arrow, matrix(
      [x, LETTER.y + LETTER.hh + 0.035 + (0.022 + 0.014 * s.hot) * (1 + Math.sin(t * (3.4 + 1.2 * s.hot))), LETTER.z + 0.05], [0, 0.35 * Math.sin(t * 1.7), 0], show)));
    if (o > 0.16 && o <= PAGE) {
      const rise = smooth((o - 0.16) / 0.26), fore = smooth((o - 0.36) / (PAGE - 0.36));
      const top = (s.scroll![3] - 0.0135) / this.scale;
      out.push(put(note(PAGE_HW, 0.0105), multiply(
        matrix([x, LETTER.y + (top - LETTER.y) * rise, LETTER.z - 0.004 + 0.064 * fore]), matrix([0, 0, 0], [0, 0, Math.PI / 2]))));
    }
    return out;
  }

  dispose(): void {
    if (this.tex) this.gl.deleteTexture(this.tex);
    this.tex = null;
  }
}
