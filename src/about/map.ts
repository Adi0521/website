/**
 * The map: a drawn sheet over the beach, with every place on it.
 *
 * Walking is the fun way round; this is the sure one. So it is plain DOM: a
 * modal <dialog> whose places are real buttons in walking order, which gives
 * the keyboard and screen readers the whole beach without the scene.
 *
 * Everything on it is placed from layout.ts, the same numbers the signs stand
 * at, so moving a sign moves its pin. Each pin carries its position as two
 * fractions and page.css decides which is across and which is down: a wide
 * screen has the sea along the top, a tall one turns the sheet so the sea is
 * down the left and the labels still have room.
 */

import { AT_PLOT, AT_START, PLOTS, START, WALK_SIGNS, fenceRuns, type Plot } from "./layout";

/** The part of the beach on the sheet, world units, and drawing units per
 *  world unit: a little more up the beach than along it, which is mostly
 *  length. page.css's .map-sheet aspect ratio is W / H. */
const VIEW = { x0: -3.5, x1: 21.7, z0: -2.1, z1: 6.3 };
const ALONG = 100;
const UP = 118;
const W = (VIEW.x1 - VIEW.x0) * ALONG;
const H = (VIEW.z1 - VIEW.z0) * UP;

const frac = (x: number, z: number): string =>
  `--x:${((x - VIEW.x0) / (VIEW.x1 - VIEW.x0)).toFixed(4)};` +
  `--z:${((z - VIEW.z0) / (VIEW.z1 - VIEW.z0)).toFixed(4)}`;

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** The sheet's drawing: paper, sea, shoreline, ripples, the route, the name. */
function drawing(tall: boolean): string {
  const [w, h] = tall ? [H, W] : [W, H];
  // A sheet point, from distance along the beach and distance up it.
  const pt = (along: number, up: number): string => {
    const [a, b] = tall ? [up, along] : [along, up];
    return `${a.toFixed(1)} ${b.toFixed(1)}`;
  };
  const world = (x: number, z: number): string => pt((x - VIEW.x0) * ALONG, (z - VIEW.z0) * UP);
  const line = (pts: string[]): string => `M${pts.join("L")}`;

  // Torn edge: a rectangle walked round in short steps, each nudged inward.
  const edge: string[] = [];
  const nudge = (i: number) => 5 + 4 * Math.sin(i * 2.3) + 3 * Math.sin(i * 5.1 + 1);
  let n = 0;
  for (let a = 0; a < w; a += 26) edge.push(`${a} ${nudge(n++).toFixed(1)}`);
  for (let b = 0; b < h; b += 26) edge.push(`${(w - nudge(n++)).toFixed(1)} ${b}`);
  for (let a = w; a > 0; a -= 26) edge.push(`${a} ${(h - nudge(n++)).toFixed(1)}`);
  for (let b = h; b > 0; b -= 26) edge.push(`${nudge(n++).toFixed(1)} ${b}`);
  const id = tall ? "map-paper-tall" : "map-paper-wide";

  const shore = (off: number): string[] => {
    const out: string[] = [];
    for (let a = -10; a <= W + 10; a += 20) {
      out.push(pt(a, (0.75 - VIEW.z0) * UP + off + 13 * Math.sin(a / 90) + 7 * Math.sin(a / 37 + 1)));
    }
    return out;
  };
  const sea = `${line([pt(-10, -10), ...shore(0), pt(W + 10, -10)])}Z`;

  // Short strokes: crests out at sea, wind ripples up the beach.
  const strokes = (count: number, u0: number, u1: number, len: number, bow: number): string => {
    let d = "";
    for (let i = 0; i < count; i++) {
      const a = (i * 0.618034 * W) % W;
      const u = u0 + ((i * 0.754878) % 1) * (u1 - u0);
      d += `M${pt(a, u)}Q${pt(a + len / 2, u - bow)} ${pt(a + len, u)}`;
    }
    return d;
  };

  // The way round: past the first plot's gate, along the timeline, and on to
  // the second's.
  const [first, last] = [PLOTS[0]!, PLOTS[1]!];
  const front = first.fence.z1 + 0.28;
  const stops = [
    START,
    { x: first.fence.x0 - 0.35, z: front },
    { x: first.spot.x, z: front },
    { x: first.fence.x1 + 0.3, z: front },
    ...WALK_SIGNS.filter((s) => s.milestone !== undefined || s.jump === "Timeline")
      .map((s) => ({ x: s.x, z: s.z + 0.3 })),
    { x: last.fence.x0, z: front },
    { x: last.spot.x, z: front },
  ].map((p) => ({ along: (p.x - VIEW.x0) * ALONG, up: (p.z - VIEW.z0) * UP }));
  // Rounded off: each stop pulls the curve, the midpoints are on it.
  let route = `M${pt(stops[0]!.along, stops[0]!.up)}`;
  stops.slice(1, -1).forEach((p, i) => {
    const n = stops[i + 2]!;
    const end = i === stops.length - 3 ? n : { along: (p.along + n.along) / 2, up: (p.up + n.up) / 2 };
    route += `Q${pt(p.along, p.up)} ${pt(end.along, end.up)}`;
  });

  // The plots: raked ground, two rails, and a post every so often.
  let ground = "";
  let rails = "";
  let posts = "";
  let raked = "";
  for (const { fence } of PLOTS) {
    const { x0, z0, x1, z1 } = fence;
    ground += `M${[[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => world(x!, z!)).join("L")}Z`;
    for (const [ax, az, bx, bz] of fenceRuns(fence)) {
      rails += line([world(ax, az), world(bx, bz)]);
      const count = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 0.33));
      for (let k = 0; k <= count; k++) {
        const [a, b] = world(ax + ((bx - ax) * k) / count, az + ((bz - az) * k) / count).split(" ").map(Number);
        const tip = 2.5 * Math.sin(k * 2.7 + ax);
        posts += `M${(a! + tip).toFixed(1)} ${(b! - 14).toFixed(1)}L${a} ${b! + 6}`;
      }
    }
    for (let z = z0 + 0.16; z < z1 - 0.05; z += 0.16) raked += line([world(x0 + 0.12, z), world(x1 - 0.12, z)]);
  }

  const spur = line([START, ...WALK_SIGNS.slice(-2).map((s) => ({ x: s.x, z: s.z + 0.3 }))]
    .map((p) => world(p.x, p.z)));

  const [nx, ny] = world(tall ? 2.6 : -0.9, -0.95).split(" ");
  const name = `<text x="${nx}" y="${ny}" text-anchor="middle" dominant-baseline="middle"
    ${tall ? `transform="rotate(-90 ${nx} ${ny})"` : ""}>Adi Kewalram</text>`;

  return `<svg class="${tall ? "map-tall" : "map-wide"}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
    <clipPath id="${id}"><path d="${line(edge)}Z"/></clipPath>
    <g clip-path="url(#${id})">
      <rect class="map-sand" width="${w}" height="${h}"/>
      <path class="map-sea" d="${sea}"/>
      <path class="map-crest" d="${strokes(50, 30, 270, 46, 14)}"/>
      <path class="map-foam" d="${line(shore(4))}"/>
      <path class="map-foam faint" d="${line(shore(20))}"/>
      <path class="map-ripple" d="${strokes(50, 760, 970, 70, 9)}"/>
      <path class="map-route" d="${route}"/><path class="map-route" d="${spur}"/>
      <path class="map-plot" d="${ground}"/><path class="map-raked" d="${raked}"/>
      <path class="map-rail" d="${rails}"/><path class="map-post" d="${posts}"/>
      ${name}
    </g>
  </svg>`;
}

/** The dialog, for the page's markup. */
export function mapMarkup(): string {
  const pin = (i: number, label: string, x: number, z: number, kind: string, full = label) =>
    `<li><button type="button" class="pin ${kind}" data-place="${i}" style="${frac(x, z)}"
       ${full === label ? "" : `aria-label="${esc(full)}"`}><span>${esc(label)}</span></button></li>`;
  // A plot's name, then its projects, listed inside the fence: there is no room
  // to write each at its own sign. Hence the list carries the fence's corners.
  const plotPins = (p: Plot, k: number): string => {
    const { x0, z0, x1, z1 } = p.fence;
    const at = (n: string, v: number, lo: number, hi: number) => `--${n}:${((v - lo) / (hi - lo)).toFixed(4)}`;
    return `${pin(AT_PLOT - k, p.label, p.spot.x, z0 - 0.4, "plot")}
      <li class="plot-names" style="${[
        at("x0", x0, VIEW.x0, VIEW.x1), at("x1", x1, VIEW.x0, VIEW.x1),
        at("z0", z0, VIEW.z0, VIEW.z1), at("z1", z1, VIEW.z0, VIEW.z1),
        `--cols:${p.projects.length > 6 ? 2 : 1}`,
      ].join(";")}"><ol aria-label="${esc(p.label)}">
        ${WALK_SIGNS.map((s, i) => (s.plot === k ? pin(i, s.lines[1]!, s.x, s.z, "project") : "")).join("")}
      </ol></li>`;
  };
  return `
    <dialog class="map" aria-labelledby="map-title">
      <div class="map-sheet">
        ${drawing(false)}${drawing(true)}
        <h2 id="map-title" class="visually-hidden">Map of the beach</h2>
        <ol>
          ${pin(AT_START, "Start", START.x, START.z, "place")}
          ${WALK_SIGNS.map((s, i) => {
            if (s.milestone !== undefined) {
              return pin(i, s.lines[1]!, s.x, s.z, "step",
                `${s.lines[1]}, ${s.lines[0]}`);
            }
            return s.jump
              ? pin(i, s.jump, s.x, s.z, "place")
              : "";
          }).join("")}
          ${PLOTS.map((p, k) => plotPins(p, k)).join("")}
        </ol>
        <p class="you" aria-hidden="true">
          <svg viewBox="0 0 40 40">
            <path d="M17 30v7M23 30v7" stroke="#3a2212" stroke-width="2.4"/>
            <path d="M31 13l8 2-8 2z" fill="#3a2212"/>
            <path d="M3 21l9-1v7z" fill="#dd8a10"/>
            <ellipse cx="18" cy="24" rx="12" ry="8.5" fill="#f7b21b"/>
            <circle cx="26" cy="14" r="7" fill="#f7b21b"/>
            <circle cx="28.5" cy="13" r="1.4" fill="#1a1208"/>
            <path d="M19 19q6 5 13 0M20 20l-7 6" fill="none" stroke="#1f55b5" stroke-width="4"/>
            <path d="M18 8.5h15M21 7V3h9v4z" fill="#c2281f" stroke="#c2281f" stroke-width="2.4"/>
          </svg><span>You</span></p>
        <button type="button" class="map-close" data-map-close>Close</button>
      </div>
    </dialog>`;
}

export interface MapHooks {
  /** Where the avatar is, asked each time the map opens. */
  position(): { x: number; z: number };
  /** The map opened or closed. */
  onToggle(open: boolean): void;
  /** Go to sign `i`, or one of layout.ts's AT_ places. */
  go(i: number): void;
}

/** Wires the dialog and its button. Bound per mount, like the rest of the page. */
export class BeachMap {
  private readonly dialog: HTMLDialogElement;
  private readonly button: HTMLElement;
  private readonly offs: (() => void)[] = [];

  constructor(container: HTMLElement, private readonly hooks: MapHooks) {
    this.dialog = container.querySelector<HTMLDialogElement>("dialog.map")!;
    this.button = container.querySelector<HTMLElement>("[data-map-open]")!;
    const on = <E extends Event>(t: EventTarget, type: string, fn: (e: E) => void) => {
      t.addEventListener(type, fn as EventListener);
      this.offs.push(() => t.removeEventListener(type, fn as EventListener));
    };
    on(this.button, "click", () => this.open());
    on<MouseEvent>(this.dialog, "click", (e) => {
      const el = e.target as Element;
      const place = el.closest<HTMLElement>("[data-place]");
      if (place) {
        this.dialog.close();
        // Off the map button, or the next Enter would reopen the map instead
        // of opening the sign just arrived at.
        (document.activeElement as HTMLElement | null)?.blur();
        this.hooks.go(Number(place.dataset.place));
      } else if (el === this.dialog || el.closest("[data-map-close]")) {
        this.dialog.close(); // the backdrop counts as the dialog itself
      }
    });
    on(this.dialog, "close", () => this.hooks.onToggle(false));
    on<KeyboardEvent>(window, "keydown", (e) => {
      if (e.code !== "KeyM" || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (this.dialog.open) this.dialog.close();
      else this.open();
    });
  }

  private open(): void {
    if (this.dialog.open) return;
    const { x, z } = this.hooks.position();
    this.dialog.querySelector<HTMLElement>(".you")!.style.cssText = frac(x, z);
    this.hooks.onToggle(true);
    this.dialog.showModal();
    // A tall sheet can be longer than the screen: start where the bird is.
    this.dialog.querySelector(".you")!.scrollIntoView({ block: "center" });
  }

  dispose(): void {
    if (this.dialog.open) this.dialog.close();
    this.offs.forEach((off) => off());
  }
}
