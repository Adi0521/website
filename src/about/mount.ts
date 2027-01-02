/**
 * Binds the About DOM to the scene — PRD §8.1.
 *
 * One-way, deliberately: the <h1> is the source of truth for what the name says
 * and how big it is, and the sculpture is rasterized from it. §12 requires the
 * page to stand as real text with the canvas removed, so nothing here generates
 * content — the heading IS the content, and the scene is measured off it.
 *
 * §8.2's footprint trail is pressed into the sand as one mask stamp — see
 * src/about/trail.ts for why that, and not the pointer's brush. The hover and
 * scrub behaviour is not built yet; the list stays plain content until it is.
 * The trail starts at a wooden signpost cut from the "Timeline" heading
 * (src/about/sign.ts), the same one-way binding the name uses.
 */

import type { Beach } from "../beach";
import { HeroName, DEFAULT_HERO } from "./hero";
import { CASTLE_Z, NameCastle } from "./castle";
import { FootprintTrail, DEFAULT_TRAIL } from "./trail";
import { SignPosts } from "./sign";
import { MILESTONES } from "./milestones";
import { beachHeight } from "../sand/params";
import { DEFAULT_SCROLL } from "../scroll";
import { DEFAULT_CAMERA } from "../beach";
import { AT_PLOT, LETTER, WALK, WALK_SIGNS, pageOf, printCentre } from "./layout";
import { Walker, openingDistance } from "./walker";
import { SpriteYard } from "../props/sprites";

export class AboutStations {
  private readonly hero: HeroName;
  /** What carries the name in the walking layout instead. */
  private readonly castle: NameCastle | null = null;
  private readonly trail: FootprintTrail;
  private readonly signs: SignPosts;
  private lastFrame = performance.now();
  private lastDraw = performance.now();
  /** The scroll being read, or -1; and whether it is on its way back. */
  private reading = -1;
  private closing = false;
  /** The scroll to open once this one is put away, or -1. */
  private next = -1;
  /** What the page shows while a scroll is open (walking layout). */
  private ui: Record<"text" | "links" | "close" | "map", HTMLElement> | null = null;
  /**
   * The milestone whose prints are under the pointer, and the one the keyboard
   * is on (§8.2: "hover or scrub presses a footprint deeper and surfaces its
   * label. Keyboard-navigable as a list"). Keyboard wins while it has focus.
   */
  private hoverPrint = -1;
  private focusPrint = -1;
  /** The avatar, in the walking layout (layout.ts). */
  private readonly walker: Walker | null = null;
  /** The clay sprites beside the signs (walking layout). */
  private readonly sprites: SpriteYard | null = null;
  /** The board under the pointer, if not a milestone's, or -1 (walking layout). */
  private hoverBoard = -1;
  /** Scroll events before this time are ours, not the visitor's. */
  private ownScrollUntil = 0;
  /** The "Timeline" heading the sign's word is cut from. */
  private signEl: HTMLElement | null = null;
  private detach: (() => void) | null = null;
  /** True while About's DOM is in the document. */
  private live = false;
  /** The heading the mask is built from, while it is in the document. */
  private el: HTMLElement | null = null;
  /** Set when the element had no layout yet, so the build has to be retried. */
  private pending = false;

  constructor(private readonly beach: Beach) {
    this.hero = new HeroName(beach.gl);
    // Installed for the life of the session and goes quiet when About is not
    // mounted. Installing and removing it per navigation would let the renderer
    // read a prop from a station already torn down, one frame later.
    if (WALK) this.castle = new NameCastle(beach.gl);
    beach.textProp = () => (this.castle ? this.castle.prop() : this.hero.ready ? this.hero.prop() : null);

    // The trail does not depend on the DOM, so it is built once. It presses
    // only while About is mounted: off About the prints are left to the wind,
    // and coming back presses them in again. (Focus pages suppress the mask
    // anyway — see Beach — since §10 takes no new marks there.)
    this.trail = new FootprintTrail(beach.gl);
    this.trail.build(MILESTONES);
    beach.maskStamp = () => (this.live ? this.trail.stamp() : null);

    // Like the name, the sign stays put across navigation (it is part of the
    // scene, not a mark), and is rebuilt from the heading on each mount.
    this.signs = new SignPosts(beach.gl);
    beach.signProp = () => this.signs.near(this.beach.camera.target[0], this.beach.camera.target[2]);
    if (WALK) {
      this.walker = new Walker(beach, {
        open: (i) => this.openSign(i),
        reading: () => this.reading >= 0,
        close: () => { this.closing = true; },
      });
      this.sprites = new SpriteYard((z) => beachHeight(z, beach.config.water));
      beach.props = () => {
        const [x, , z] = beach.camera.target;
        const scene = this.sprites!.scene(x, z, this.signs.near(x, z)?.signs ?? []);
        const now = performance.now(), dt = Math.min(0.1, (now - this.lastDraw) / 1000);
        this.lastDraw = now;
        if (Math.abs(x) < CASTLE_SEEN) scene.draws.push(...this.castle!.draws(this.signs.set?.signs[LETTER], dt));
        return scene;
      };
      // The bird's own prints come first; the car's tracks fill the gaps.
      const prints = beach.footStamp;
      beach.footStamp = () => prints?.() ?? this.sprites!.stamp;
    }
    // Clicking a milestone scroll unrolls it and the camera glides in to
    // read it; while reading, a click anywhere glides back out and rolls it
    // up again. Only while About is showing.
    beach.picker = (ro, rd, click) => {
      if (!this.live) return false;
      if (this.reading >= 0) {
        if (click) this.closing = true;
        return true;
      }
      this.hoverBoard = -1;
      const i = this.signs.pick(ro, rd);
      if (i < 0 && WALK && !this.beach.pointer.down) {
        // The whole board is the target, not just its small scroll.
        const b = this.signs.pickBoard(ro, rd);
        const sign = this.signs.set?.signs[b];
        if (sign?.scroll) {
          this.hoverPrint = sign.milestone;
          this.hoverBoard = sign.milestone < 0 ? b : -1;
          if (click) this.openSign(b);
          return true;
        }
      }
      if (i >= 0) {
        this.hoverPrint = -1;
        if (this.signs.set!.signs[i]!.milestone < 0) this.hoverBoard = i;
        if (click) this.openSign(i);
        return true;
      }
      // Not on a scroll: over a pair of footprints? Then the pointer presses
      // that print deeper instead of denting the sand (picker returning true
      // turns the pointer's own brush off), and a click opens its scroll.
      // Mid-drag the prints are just sand: a press dragged into them digs
      // (and releases them, sim.frag) rather than being swallowed as a hover.
      if (!click && this.beach.pointer.down) {
        this.hoverPrint = -1;
        return false;
      }
      // The note on the castle stands for the letter it points at.
      if (this.castle?.overNote(ro, rd) && Math.abs(beach.camera.target[0]) < CASTLE_SEEN) {
        this.hoverPrint = -1;
        this.hoverBoard = LETTER;
        if (click) this.openSign(LETTER);
        return true;
      }
      const m = this.printAt(ro, rd);
      this.hoverPrint = m;
      if (m < 0) return false;
      if (click) this.openSign(this.signs.signOf(m));
      return true;
    };
  }

  /**
   * Called by the router once About's DOM is in the document.
   *
   * Re-binding rather than binding once: the router replaces `#app` wholesale
   * on every navigation, so the element measured here is a new one each time.
   */
  mount(container: HTMLElement): void {
    this.unbind();
    this.live = true;
    this.el = container.querySelector<HTMLElement>("[data-carve]");
    this.signEl = container.querySelector<HTMLElement>("#timeline-h");
    this.pending = true;
    this.rebuild();
    this.walker?.mount(container);
    const part = (name: string) => container.querySelector<HTMLElement>(`[data-${name}]`);
    const [text, links, close, map] = [part("scroll-text"), part("scroll-links"), part("scroll-close"), part("map-bar")];
    this.ui = text && links && close && map ? { text, links, close, map } : null;

    // Rebuilt on resize, because the heading is `clamp(2.5rem, 9vw, 6rem)` —
    // its size is a function of the viewport, so the sculpture has to be too,
    // or the name stops matching the element it was measured from.
    const onResize = () => {
      this.pending = true;
    };
    addEventListener("resize", onResize);
    // Scrolling the page, or Escape, while reading a scroll leaves it —
    // unless the scroll is our own, bringing a focused milestone into view.
    const leave = () => {
      if (this.reading >= 0 && performance.now() > this.ownScrollUntil) this.closing = true;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") leave();
    };
    addEventListener("scroll", leave, { passive: true });
    addEventListener("keydown", onKey);
    const onClose = () => { this.closing = true; };
    close?.addEventListener("click", onClose);
    const letter = container.querySelector<HTMLElement>("[data-letter]");
    const onLetter = () => this.openSign(LETTER);
    letter?.addEventListener("click", onLetter);
    // The keyboard path through the timeline: each milestone is a button.
    // Focus brings its sign into view and presses its prints as a hover
    // would; Enter (a click) opens its scroll; Escape closes it.
    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>("[data-milestone]"));
    const offs: (() => void)[] = [];
    buttons.forEach((btn) => {
      const i = Number(btn.dataset.milestone);
      const onFocus = () => {
        this.focusPrint = i;
        this.bringIntoView(i);
      };
      const onBlur = () => {
        if (this.focusPrint === i) this.focusPrint = -1;
      };
      const onClick = () => {
        const s = this.signs.signOf(i);
        if (this.reading === s) this.closing = true;
        else if (this.reading < 0) this.openSign(s);
      };
      btn.addEventListener("focus", onFocus);
      btn.addEventListener("blur", onBlur);
      btn.addEventListener("click", onClick);
      offs.push(() => {
        btn.removeEventListener("focus", onFocus);
        btn.removeEventListener("blur", onBlur);
        btn.removeEventListener("click", onClick);
      });
    });
    this.detach = () => {
      removeEventListener("resize", onResize);
      removeEventListener("scroll", leave);
      removeEventListener("keydown", onKey);
      close?.removeEventListener("click", onClose);
      letter?.removeEventListener("click", onLetter);
      offs.forEach((off) => off());
    };

    // Fonts arriving late change the metrics under us. §5 fixes the display
    // face as Mattone, and a mask rasterized before it loads is the fallback
    // face standing in the scene — permanently, since nothing rebuilds it.
    if ("fonts" in document) {
      void document.fonts.ready.then(() => {
        this.pending = true;
      });
    }
  }

  /** Opens sign `i` — in the walking layout, once the avatar has walked up. */
  private openSign(i: number): void {
    if (!this.walker || i === LETTER) return this.openScroll(i);
    this.walker.goToSign(i, () => this.openScroll(i));
  }

  /**
   * A link to one of the pages, followed from the beach: goes to the sign with
   * the same content and opens it, so nothing leaves the beach. False if there
   * is no such sign here, and the link should do what links do.
   */
  visit(path: string): boolean {
    if (!this.walker || !this.live) return false;
    // Off the link, or the next Enter would follow it again instead of
    // opening the sign just arrived at.
    if (path === "/work" || WALK_SIGNS.some((s) => s.path === path)) {
      (document.activeElement as HTMLElement | null)?.blur();
    }
    if (path === "/work") {
      this.walker.travel(AT_PLOT);
      return true;
    }
    const i = WALK_SIGNS.findIndex((s) => s.path === path);
    if (i < 0) return false;
    if (this.reading !== i || this.closing) this.walker.travel(i, () => this.openScroll(i));
    return true;
  }

  /** Swaps the Map button for Close and the scroll's links, and back. */
  private showReading(i: number): void {
    const ui = this.ui;
    if (!ui) return;
    const page = pageOf(i);
    ui.map.hidden = !!page;
    document.documentElement.toggleAttribute("data-reading", !!page);
    ui.close.hidden = !page;
    // The ink is only pixels, so the words go in the document too (§12). The
    // milestones' are there already, as their buttons' descriptions.
    ui.text.textContent = page ? `${page.title}. ${page.sub}. ${page.body.replace(/\n/g, ". ")}` : "";
    ui.links.replaceChildren(...(page?.links ?? []).map((l) => {
      const a = document.createElement("a");
      a.href = l.href;
      a.textContent = l.label;
      if (!l.href.startsWith("mailto:")) a.target = "_blank";
      a.rel = "noopener";
      return a;
    }));
    // Not off a milestone's own button: there Enter already closes it.
    if (page && !document.activeElement?.matches("[data-milestone]")) ui.close.focus({ preventScroll: true });
  }

  /** Unrolls sign `i`'s scroll and glides the camera in to read it. */
  private openScroll(i: number): void {
    if (this.reading >= 0) {
      this.closing = true;
      this.next = i;
      return;
    }
    const view = this.signs.zoomView(i, this.beach.camera.fovDeg);
    if (!view) return;
    this.reading = i;
    this.closing = false;
    this.signs.setTarget(i, 1);
    this.beach.zoomView = view;
    this.showReading(i);
  }

  /**
   * Which milestone's pair of prints the ray lands on, or -1. Against the
   * bare ramp plane — the prints are a few centimetres deep at most, far
   * under what a pointer can tell apart — with a box round each pair.
   */
  private printAt(ro: readonly number[], rd: readonly number[]): number {
    const { shoreZ, slope } = this.beach.config.water;
    const den = slope * rd[2]! - rd[1]!;
    if (Math.abs(den) < 1e-6) return -1;
    const t = (ro[1]! - (ro[2]! - shoreZ) * slope) / den;
    if (t <= 0) return -1;
    const x = ro[0]! + rd[0]! * t;
    const z = ro[2]! + rd[2]! * t;
    const o = DEFAULT_TRAIL;
    const hz = o.stride / 2 + o.footLength * 0.6 + 0.05;
    // The walking layout's pairs lie at an angle, so they get a square box.
    const hx = WALK ? hz : o.stance / 2 + o.footWidth + 0.05;
    return MILESTONES.findIndex((_, i) => {
      const p = printCentre(i, o.x);
      return Math.abs(x - p.x) < hx && Math.abs(z - p.z) < hz;
    });
  }

  /**
   * The hovered (or focused) milestone, eased: its prints sink to a fresh
   * depth, its sign's paint catches the light, and its scroll gives a small
   * half-unroll (its cork, a small lift) to say it opens. Everything else eases back.
   */
  private stepHover(dt: number): void {
    if (!this.beach.pointer.inside) this.hoverPrint = this.hoverBoard = -1;
    // Standing at a sign lights it the way hovering does.
    const at = this.walker?.near ?? -1;
    const here = this.hoverPrint >= 0 ? this.hoverPrint : (WALK_SIGNS[at]?.milestone ?? -1);
    const active = this.focusPrint >= 0 ? this.focusPrint : this.reading >= 0 ? -1 : here;
    const k = 1 - Math.exp(-5 * dt);
    const signs = this.signs.set?.signs;
    for (let i = 0; i < this.trail.boost.length; i++) {
      const want = i === active ? 1 : 0;
      this.trail.boost[i]! += (want - this.trail.boost[i]!) * k;
      const at = this.signs.signOf(i);
      const s = signs?.[at];
      if (!s) continue;
      s.hot += (want - s.hot) * k;
      // The tease, on every sign but the one being read.
      if (at !== this.reading) s.scrollTarget = want ? (s.kind ? 0.07 : 0.3) : 0;
    }
    signs?.forEach((s, i) => {
      if (s.milestone >= 0 || !s.scroll) return;
      const want = this.reading < 0 && (i === this.hoverBoard || i === at) ? 1 : 0;
      s.hot += (want - s.hot) * k;
      if (i !== this.reading) s.scrollTarget = want ? (s.kind ? 0.07 : 0.3) : 0;
    });
  }

  /**
   * The read sequence, in order: unroll, THEN glide in once the page is
   * mostly open; on the way back, glide out, THEN roll up once the camera has
   * mostly pulled away — so neither motion hides the other.
   */
  private stepReading(): void {
    const i = this.reading;
    if (i < 0) return;
    if (!this.closing) {
      if (this.signs.readable(i)) this.beach.zoomTarget = 1;
      return;
    }
    this.beach.zoomTarget = 0;
    if (this.beach.zoomAmount < 0.35) this.signs.setTarget(i, 0);
    if (this.beach.zoomAmount <= 0 && this.signs.openness(i) <= 0) {
      this.reading = -1;
      this.closing = false;
      this.beach.zoomView = null;
      const next = this.next;
      this.next = -1;
      if (next >= 0) this.openScroll(next);
      else this.showReading(-1);
    }
  }

  /**
   * Scrolls the page so milestone `i`'s sign stands a little ahead of the
   * camera's look point — the scroll position is the camera position on
   * About (scroll.ts), so this is the inverse of that mapping.
   */
  private bringIntoView(i: number): void {
    const m = MILESTONES[i];
    if (!m) return;
    if (this.walker) {
      this.walker.goToSign(this.signs.signOf(i));
      return;
    }
    const { startZ, endZ } = DEFAULT_SCROLL;
    const p = Math.min(1, Math.max(0, (m.z - 0.6 - startZ) / (endZ - startZ)));
    const top = p * (document.documentElement.scrollHeight - innerHeight);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.ownScrollUntil = performance.now() + 1500;
    scrollTo({ top, behavior: reduce ? "instant" : "smooth" });
  }

  /** Called by the router before About's DOM is replaced. */
  unmount(): void {
    this.walker?.unmount();
    this.hoverPrint = -1;
    this.hoverBoard = -1;
    this.focusPrint = -1;
    // Leaving mid-read: drop the close-up at once and roll the page back up.
    if (this.reading >= 0) {
      this.signs.setTarget(this.reading, 0);
      this.reading = -1;
      this.closing = false;
      this.beach.resetZoom();
    }
    this.next = -1;
    document.documentElement.removeAttribute("data-reading");
    this.ui = null;
    this.live = false;
    this.el = null;
    this.signEl = null;
    this.unbind();
  }

  private unbind(): void {
    this.detach?.();
    this.detach = null;
  }

  /**
   * Rasterizes the mask, if the element has a box to measure yet.
   *
   * A heading with no layout is a real state during a route change rather than
   * an error — `offsetWidth` is 0 until the browser has laid the new DOM out —
   * so this leaves `pending` set and the frame loop tries again.
   */
  private rebuild(): void {
    if (!this.live || !this.el) return;
    const water = this.beach.config.water;
    const sand = beachHeight(DEFAULT_HERO.z, water);
    // The signs have no layout dependency, only a font one, so they are
    // simply rebuilt whenever the name is (and again when their face loads).
    this.signs.build(this.signEl, MILESTONES, (z) => beachHeight(z, water));
    if (this.castle) {
      const letter = this.signs.set?.signs[LETTER];
      if (!this.castle.build(this.el, water.seaLevel, aimX(CASTLE_Z), roomAt(CASTLE_Z)) || !letter) return;
      this.castle.placeLetter(letter);
      this.pending = false;
    } else if (this.hero.build(this.el, sand, water.seaLevel, aimX(DEFAULT_HERO.z), roomAt(DEFAULT_HERO.z))) this.pending = false;
  }

  /**
   * Driven from `Beach.onFrame`, so it runs on the same clock as the camera.
   *
   * The only per-frame work is turning the quad to face the viewer. The mask
   * itself is rebuilt only when something it was measured from has changed.
   */
  update(): void {
    if (!this.live) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.walker?.update(dt);
    if (this.walker) this.sprites?.update(dt, this.walker);
    this.signs.animate(dt);
    this.stepHover(dt);
    this.lastFrame = now;
    this.stepReading();
    if (this.signs.stale) {
      this.signs.stale = false;
      this.pending = true;
    }
    if (this.pending) this.rebuild();
    if (this.hero.ready) this.hero.orient(this.beach.basis);
  }

  /** Diagnostics for the smoke test. */
  get state(): { ready: boolean; label: string } {
    const name = this.castle ?? this.hero;
    return { ready: name.ready, label: name.label };
  }

  dispose(): void {
    this.unbind();
    this.hero.dispose();
    this.castle?.dispose();
    this.trail.dispose();
    this.signs.dispose();
    this.beach.textProp = null;
    this.beach.signProp = null;
    this.beach.props = null;
    this.beach.picker = null;
    this.beach.maskStamp = null;
  }
}

/** The sandcastle is out of view from further along the beach than this. */
const CASTLE_SEEN = 7;

/** Width of beach the opening view shows at depth `z`, less a margin. */
function roomAt(z: number): number {
  const aspect = innerWidth / innerHeight;
  const distance = WALK ? openingDistance(aspect) : DEFAULT_CAMERA.distance;
  const depth = distance + (DEFAULT_SCROLL.startZ - z) * Math.cos(DEFAULT_CAMERA.elevation);
  return 0.92 * aspect * depth * Math.tan((DEFAULT_CAMERA.fovDeg * Math.PI) / 360);
}

/**
 * World x where the middle of the screen crosses depth `z`, with the camera as
 * it is at the top of the page — which is where the name is seen first.
 *
 * The camera looks slightly sideways (its azimuth is not π/2), so world x = 0
 * is not quite screen centre away from the camera target; a name stood off the
 * target drifts sideways in frame.
 * Derived from the camera and scroll settings rather than tuned by eye, so
 * changing either keeps the name centred.
 */
function aimX(z: number): number {
  const az = DEFAULT_CAMERA.azimuth - DEFAULT_SCROLL.arc / 2; // scroll position 0
  const target = DEFAULT_CAMERA.target;
  const startZ = DEFAULT_SCROLL.startZ;
  // The eye sits at target + (cos az, sin az)·r, looking back through target.
  return target[0] + ((z - startZ) * Math.cos(az)) / Math.sin(az);
}
