/**
 * Where things stand on the beach.
 *
 * Two layouts:
 *
 *   default       visitors walk a bird round a compact beach
 *                 (src/about/walker.ts): the top projects in a fenced
 *                 plot to the right, then the timeline as a trail curving up
 *                 the beach, then the other projects in a plot of their own;
 *                 resume and contact to the left. Every sign is read off its
 *                 own scroll, so nothing here leaves the beach.
 *   ?walk=off     the earlier layout: scrolling backs the camera up the beach
 *                 past the timeline. Reduced motion always gets this one, held
 *                 static (PRD §12), so it has to keep working.
 *
 * Two rules placed these. The sun is low and to the left, so a sign's shadow
 * runs ~3 units right and seaward: nothing tall stands up-left of the opening
 * view. And signs stand on the SEAWARD side of where you walk, so one never
 * comes between the camera and the avatar.
 *
 * Read once at load; in-app links keep the layout, since nothing reloads.
 */

import { MILESTONES } from "./milestones";
import { OTHER_PROJECTS, TOP_PROJECTS, type Project } from "../routes/projects";
import { CONTACT_LINKS, JOBS } from "../routes/resume";

export const WALK =
  typeof location !== "undefined" &&
  new URLSearchParams(location.search).get("walk") !== "off" &&
  !matchMedia("(prefers-reduced-motion: reduce)").matches;

if (WALK) document.documentElement.dataset.walk = "avatar";

/** What is written on a sign's scroll. A newline in `body` starts a new line. */
export interface SignScroll {
  title: string;
  sub: string;
  body: string;
  /** Shown as real links while the scroll is open: ink cannot be clicked. */
  links?: { label: string; href: string }[];
}

export interface WalkSign {
  x: number;
  z: number;
  /** Lines on the board: one is a section heading, more is a full board. */
  lines: string[];
  yaw: number;
  /** Every sign but the Timeline heading has one. */
  scroll?: SignScroll;
  /** The page with the same content. A link to it, followed from the beach,
   *  goes to this sign instead. */
  path?: string;
  /** Index into MILESTONES, for the timeline's signs. */
  milestone?: number;
  /** Name for the map. */
  jump?: string;
  /** Index into PLOTS, for the projects. */
  plot?: number;
}

/** Where the avatar starts, and the box it may walk in. The low edge of z is
 *  in the swash, so waves send it running; the high one keeps the camera on the
 *  sloped part of the beach (scroll.ts, endZ). */
export const START = { x: 0, z: 2.5 };
export const BOUNDS = { x0: -3.4, x1: 21.5, z0: 1.0, z1: 7 };

/** A fenced plot of projects (common/fence.glsl draws the fence). */
export interface Plot {
  label: string;
  /** Corners, and the gap in the landward side to walk in by. */
  fence: { x0: number; z0: number; x1: number; z1: number; gate0: number; gate1: number };
  /** Where to stand to see most of it: just in at the gate. */
  spot: { x: number; z: number };
  projects: Project[];
  /** Sign to sign along the beach. Alternate ones stand a row further up it,
   *  so each has clear sand round it and none hides another. */
  step: number;
}

const plot = (label: string, projects: Project[], x0: number, step: number): Plot => {
  const x1 = x0 + 1.65 + (projects.length - 1) * step;
  const mid = (x0 + x1) / 2;
  return {
    label, projects, step,
    fence: { x0, z0: 2.0, x1, z1: 4.9, gate0: mid - 0.32, gate1: mid + 0.32 },
    spot: { x: mid, z: 4.4 },
  };
};
/** Rows of signs within a plot, and how far its first is from the fence. */
const ROWS = [2.75, 3.85];
const INSET = 0.75;

export const PLOTS: Plot[] = [
  // Its near corner is in the opening frame.
  plot("Projects", TOP_PROJECTS, 0.8, 0.88),
  // A little further than everything else, past the timeline's end.
  plot("Other projects", OTHER_PROJECTS, 14.6, 0.6),
];

const plotSigns = (k: number): WalkSign[] => PLOTS[k]!.projects.map((p, i) => ({
  x: PLOTS[k]!.fence.x0 + INSET + i * PLOTS[k]!.step,
  z: ROWS[i % 2]!,
  lines: [p.tag.toUpperCase(), p.title],
  yaw: i % 2 ? 0.08 : -0.08,
  path: `/work/${p.slug}`,
  plot: k,
  scroll: { title: p.title, sub: p.stack.slice(0, 4).join(" \u00b7 "), body: p.story, links: p.links },
}));

/** Places that are not signs, as the map and walker number them. Plot k is
 *  AT_PLOT - k. */
export const AT_START = -1;
export const AT_PLOT = -2;

/** The timeline's curve: along the beach, bending up it. `i` may be fractional. */
const trailAt = (i: number): { x: number; z: number } => ({
  x: 7.0 + i * 0.86,
  z: 3.3 + 1.9 * Math.sin((i / Math.max(1, MILESTONES.length - 1)) * (Math.PI / 2)),
});
/** Signs stand this far seaward of the trail. */
const SIGN_BACK = 0.5;

/** Every sign, in the order the mouse wheel's guided walk visits them. */
export const WALK_SIGNS: WalkSign[] = [
  ...plotSigns(0),
  { x: 6.0, z: 2.55, lines: ["Timeline"], yaw: 0, jump: "Timeline" },
  ...MILESTONES.map((m, i): WalkSign => {
    const p = trailAt(i);
    return {
      x: p.x,
      z: p.z - SIGN_BACK,
      lines: [m.label.toUpperCase(), m.org, m.role],
      yaw: i % 2 ? 0.08 : -0.08,
      milestone: i,
      scroll: { title: m.org, sub: `${m.label} \u00b7 ${m.role}`, body: m.story },
    };
  }),
  ...plotSigns(1),
  {
    x: -1.45, z: 2.5, lines: ["Resume"], yaw: 0, path: "/resume", jump: "Resume",
    scroll: {
      title: "Resume",
      sub: "CS + Bioengineering, Illinois",
      body: JOBS.map((j) => `${j.org}, ${j.dates.replace(/ \d{4}(?= –)/, (y) => (j.dates.endsWith(y) ? "" : y))}`).join("\n"),
      links: [{ label: "Read it in full", href: "/resume" }],
    },
  },
  {
    x: -2.5, z: 2.4, lines: ["Contact"], yaw: 0, path: "/contact", jump: "Contact",
    scroll: {
      title: "Contact",
      sub: "Say hello",
      body: "The best places to find me are the buttons below.",
      links: CONTACT_LINKS,
    },
  },
];

/** The letter pinned to the sandcastle (castle.ts). Numbered after the signs,
 *  since it opens as they do, but it is not a place to walk to. */
export const LETTER = WALK_SIGNS.length;
export const LETTER_PAGE: SignScroll = {
  title: "Hi, I'm Adi",
  sub: "Welcome to my beach",
  body: "I study CS and bioengineering at Illinois, and I like building things where the two meet: neural simulations, protein design, medical devices.\n" +
    "The signs along the beach tell the story. Tap one to walk over, or open the map.\n" +
    "Thanks for stopping by!",
};
/** What is written at sign `i`, or in the letter. */
export const pageOf = (i: number): SignScroll | undefined => (i === LETTER ? LETTER_PAGE : WALK_SIGNS[i]?.scroll);

/** Where the avatar stands to read sign `s`: square in front, clear of it. */
export const readingSpot = (s: WalkSign): { x: number; z: number } => ({ x: s.x, z: s.z + 0.5 });

/** The little car: the one sprite that drives about, so it is never in the way. */
export const CAR_PATH = "/work/car";
/** Whether a sprite stands still beside it, and whether its board hangs from
 *  two posts or is an arrow on one. */
const hasSprite = (s: WalkSign): boolean => (s.plot !== undefined || s.milestone !== undefined) && s.path !== CAR_PATH;
const hangs = (s: WalkSign): boolean => s.lines.length > 1;

/** How far a sign, the sprite to its left and the bottle to its right reach
 *  either side of its middle. */
export const wallOf = (s: WalkSign): [number, number] => {
  return [hasSprite(s) ? -0.5 : hangs(s) ? -0.24 : -0.22, s.scroll ? 0.35 : 0.22];
};

/** Something to go round: a circle the bird's middle keeps out of, and how high
 *  it must be to clear it. */
export interface Obstacle { x: number; z: number; r: number; top: number }
const obstaclesOf = (s: WalkSign): Obstacle[] => [
  ...(hangs(s) ? [-0.232, 0.232] : [0]).map((x) => ({ x: s.x + x, z: s.z, r: 0.062, top: 0.43 })),
  ...(hasSprite(s) ? [{ x: s.x - 0.42, z: s.z + 0.1, r: 0.165, top: 0.3 }] : []),
  ...(s.scroll ? [{ x: s.x + 0.29, z: s.z + 0.17, r: 0.085, top: LOW_TOP }] : []),
];
/** The bottles: low enough to hop over just for fun. */
export const LOW_TOP = 0.2;
export const OBSTACLES: Obstacle[] = WALK_SIGNS.flatMap(obstaclesOf);

/** The sign whose board is overhead, or nearly: there is only room to duck. */
export const underBoard = (x: number, z: number): WalkSign | undefined =>
  WALK_SIGNS.find((s) => Math.abs(x - s.x) < 0.25 && Math.abs(z - s.z) < 0.13);

/** Centre of milestone `i`'s pair of prints. */
export function printCentre(i: number, trailX: number): { x: number; z: number } {
  if (!WALK) return { x: trailX, z: MILESTONES[i]!.z };
  return trailAt(i);
}

/** Which way milestone `i`'s toes point, radians from seaward, clockwise. They
 *  walk toward the newest, so in the walking layout they follow the curve. */
export function printHeading(i: number): number {
  if (!WALK) return 0;
  const a = trailAt(i - 0.5);
  const b = trailAt(i + 0.5);
  return Math.atan2(a.x - b.x, b.z - a.z);
}

/** A fence as straight runs, corner to corner: x, z, x, z. */
export const fenceRuns = ({ x0, z0, x1, z1, gate0, gate1 }: Plot["fence"]): [number, number, number, number][] => [
  [x0, z0, x1, z0], [x0, z0, x0, z1], [x1, z0, x1, z1],
  [x0, z1, gate0, z1], [gate1, z1, x1, z1],
];
const RUNS = PLOTS.flatMap((p) => fenceRuns(p.fence));

/** The plot nearest `x`. They are too far apart to be in view together. */
export const plotNear = (x: number): Plot =>
  PLOTS.reduce((a, b) => (Math.abs(b.spot.x - x) < Math.abs(a.spot.x - x) ? b : a));

/** Distance to the nearest fence, and the direction straight away from it. */
export function fromFence(x: number, z: number): { d: number; nx: number; nz: number } {
  let best = { d: Infinity, nx: 0, nz: 1 };
  for (const [ax, az, bx, bz] of RUNS) {
    const dx = x - Math.min(bx, Math.max(ax, x));
    const dz = z - Math.min(bz, Math.max(az, z));
    const d = Math.hypot(dx, dz);
    if (d >= best.d) continue;
    // Standing exactly on it: landward, whichever way it runs.
    best = d < 1e-4 ? { d, nx: ax === bx ? 1 : 0, nz: ax === bx ? 0 : 1 } : { d, nx: dx / d, nz: dz / d };
  }
  return best;
}
