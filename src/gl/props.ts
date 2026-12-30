/**
 * Draws the clay sprites (src/props) ahead of the main pass.
 *
 * The beach is raymarched and has no triangles to draw them among (PRD §6.3),
 * so they go into textures of their own, colour, normal and depth, which the
 * main pass reads and lights as it does everything else. That keeps one copy
 * of the lighting, and lets a ray stop at a sprite instead of marching on to
 * the sand behind it. A second, depth-only draw from the sun gives shadows.
 */

import type { CameraBasis } from "./camera";
import { createProgram, type Program } from "./program";
import type { Mat, Shape } from "../props/shape";
import vertSrc from "./shaders/prop.vert";
import fragSrc from "./shaders/prop.frag";

/** One rigid piece, and where it is this frame. */
export interface PropDraw {
  shape: Shape;
  model: Mat;
}

export interface PropScene {
  draws: PropDraw[];
  /** x, z, radius and darkness of each one's contact with the sand; at most 8. */
  feet: [number, number, number, number][];
  /** Clear glass: seen through, so it is drawn apart. */
  glass?: PropDraw[];
}

const NEAR = 0.05;
const FAR = 24;
const SUN_SIZE = 1536;
/** Half the width of beach the shadow map covers, and half its depth. */
const SUN_SPAN = 3.4;
const SUN_DEPTH = 7;

interface Mesh { vao: WebGLVertexArrayObject; count: number }

export class PropPass {
  private readonly prog: Program;
  private readonly meshes = new Map<Shape, Mesh>();
  private readonly screenVao: WebGLVertexArrayObject | null;
  private readonly fb: WebGLFramebuffer;
  private readonly sunFb: WebGLFramebuffer;
  private readonly col: WebGLTexture;
  private readonly nor: WebGLTexture;
  private readonly depth: WebGLTexture;
  private readonly sun: WebGLTexture;
  /** The nearest glass at each pixel: which way it faces, and how far. */
  private readonly glassFb: WebGLFramebuffer;
  private readonly glassNor: WebGLTexture;
  private readonly glassDepth: WebGLTexture;
  private glassOn = false;
  private w = 0;
  private h = 0;
  private on = false;
  private toSun: Mat = new Float32Array(16);

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.prog = createProgram(gl, vertSrc, fragSrc, "prop");
    this.screenVao = gl.getParameter(gl.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject | null;
    const texture = (filter: number): WebGLTexture => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.col = texture(gl.NEAREST);
    this.nor = texture(gl.NEAREST);
    this.depth = texture(gl.NEAREST);
    this.glassNor = texture(gl.NEAREST);
    this.glassDepth = texture(gl.NEAREST);
    this.glassFb = gl.createFramebuffer()!;
    this.sun = texture(gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SUN_SIZE, SUN_SIZE);
    this.fb = gl.createFramebuffer()!;
    this.sunFb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sunFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.sun, 0);
    gl.drawBuffers([gl.NONE]);
    this.resize(1, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private resize(w: number, h: number): void {
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    const gl = this.gl;
    const set = (t: WebGLTexture, inner: number, format: number, type: number) => {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, format, type, null);
    };
    set(this.col, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    set(this.nor, gl.RGB10_A2, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV);
    set(this.depth, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.col, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.nor, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depth, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    set(this.glassNor, gl.RGB10_A2, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV);
    set(this.glassDepth, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.glassFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.glassNor, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.glassDepth, 0);
    gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]);
  }

  /** Uploaded the first time it is drawn. */
  private mesh(s: Shape): Mesh {
    const known = this.meshes.get(s);
    if (known) return known;
    const gl = this.gl;
    const n = s.pos.length / 3;
    const data = new ArrayBuffer(n * 20);
    const f = new Float32Array(data), b = new Int8Array(data), u = new Uint8Array(data);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        f[i * 5 + k] = s.pos[i * 3 + k]!;
        b[i * 20 + 12 + k] = Math.round(s.nor[i * 3 + k]! * 127);
      }
      // Square-rooted, so eight bits are enough for dark colours.
      for (let k = 0; k < 3; k++) u[i * 20 + 16 + k] = Math.round(Math.sqrt(s.col[i * 4 + k]!) * 255);
      u[i * 20 + 19] = Math.round(s.col[i * 4 + 3]! * 255);
    }
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.vertexAttribPointer(1, 3, gl.BYTE, true, 20, 12);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 20, 16);
    for (let k = 0; k < 3; k++) gl.enableVertexAttribArray(k);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(s.idx), gl.STATIC_DRAW);
    const m = { vao, count: s.idx.length };
    this.meshes.set(s, m);
    return m;
  }

  /**
   * `sun` is the unit vector toward it and `centre` the point on the beach the
   * camera looks at. Leaves no framebuffer bound.
   */
  draw(scene: PropScene | null, c: CameraBasis, w: number, h: number, sun: readonly number[], centre: readonly number[]): void {
    this.on = !!scene?.draws.length;
    this.glassOn = this.on && !!scene?.glass?.length;
    if (!scene || !this.on) return;
    const gl = this.gl;
    this.resize(w, h);
    // Looked up first: a new mesh binds buffers of its own.
    const ready = (draws: PropDraw[]) => draws.map((d) => ({ m: this.mesh(d.shape), model: d.model }));
    const list = ready(scene.draws), glass = ready(scene.glass ?? []);

    // The main pass's rays, as a projection (render.frag, main).
    const a = (2 * c.fov * h) / w, b = 2 * c.fov;
    const zz = (FAR + NEAR) / (FAR - NEAR), zw = (-2 * FAR * NEAR) / (FAR - NEAR);
    const dot = (u: readonly number[], v: readonly number[]) => u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!;
    const row = (u: readonly number[], k: number, o: number) => [u[0]! * k, u[1]! * k, u[2]! * k, -dot(u, c.ro) * k + o];
    const eye = columns(row(c.uu, a, 0), row(c.vv, b, 0), row(c.ww, zz, zw), row(c.ww, 1, 0));

    // From the sun, straight down its light; snapped to whole texels, or the
    // shadows' edges would crawl as the camera moves.
    const sl = Math.hypot(sun[0]!, sun[2]!) || 1;
    const r = [sun[2]! / sl, 0, -sun[0]! / sl];
    const u = [-sun[0]! * sun[1]! / sl, sl, -sun[2]! * sun[1]! / sl];
    const texel = (2 * SUN_SPAN) / SUN_SIZE;
    const snap = (v: number) => Math.round(v / texel) * texel;
    const line = (v: readonly number[], k: number, o: number) => [v[0]! * k, v[1]! * k, v[2]! * k, o * k];
    const rows = [
      line(r, 1 / SUN_SPAN, -snap(dot(r, centre))),
      line(u, 1 / SUN_SPAN, -snap(dot(u, centre))),
      line(sun, -1 / SUN_DEPTH, -dot(sun, centre)),
    ];
    const light = columns(rows[0]!, rows[1]!, rows[2]!, [0, 0, 0, 1]);
    const half = (q: number[], bias = 0) => [q[0]! / 2, q[1]! / 2, q[2]! / 2, q[3]! / 2 + 0.5 - bias];
    this.toSun = columns(half(rows[0]!), half(rows[1]!), half(rows[2]!, 0.0006), [0, 0, 0, 1]);

    const all = (these = list) => {
      for (const { m, model } of these) {
        this.prog.m4("uModel", model);
        gl.bindVertexArray(m.vao);
        gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0);
      }
    };
    this.prog.use();
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sunFb);
    gl.viewport(0, 0, SUN_SIZE, SUN_SIZE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(2, 2);
    this.prog.m4("uClip", light);
    all();
    gl.disable(gl.POLYGON_OFFSET_FILL);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.prog.m4("uClip", eye);
    all();

    if (this.glassOn) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.glassFb);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      all(glass);
    }

    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.screenVao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Hands the result to the main pass. Bound even with nothing drawn: an
   *  unset sampler would read whatever is on unit 0, and a shadow sampler
   *  there is an error. */
  bind(prog: Program, scene: PropScene | null): void {
    prog.tex("uPropCol", 4, this.col);
    prog.tex("uPropNor", 5, this.nor);
    prog.tex("uPropDepth", 6, this.depth);
    prog.tex("uPropSun", 7, this.sun);
    prog.tex("uGlassNor", 8, this.glassNor);
    prog.tex("uGlassDepth", 9, this.glassDepth);
    prog.f("uPropOn", this.on ? 1 : 0);
    prog.f("uGlassOn", this.glassOn ? 1 : 0);
    if (!scene || !this.on) return;
    prog.f2("uPropNF", NEAR, FAR);
    prog.m4("uPropToSun", this.toSun);
    const feet = new Float32Array(32);
    scene.feet.slice(0, 8).forEach((f, i) => feet.set(f, i * 4));
    prog.f4v("uPropFoot", feet);
  }
}

/** A matrix from its four rows. */
function columns(...rows: number[][]): Mat {
  const m = new Float32Array(16);
  rows.forEach((r, i) => r.forEach((v, j) => (m[j * 4 + i] = v)));
  return m;
}
