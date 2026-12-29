/**
 * Where things stand on the beach.
 *
 * Two layouts:
 *
 *   default          scrolling backs the camera up the beach past the timeline.
 *   ?walk=avatar     TEST. Visitors walk an avatar round a compact beach
 *                    (src/about/walker.ts): work along the water to the right,
 *                    then the timeline as a trail curving up the beach; resume
 *                    and contact to the left.
 *
 * Two rules placed these. The sun is low and to the left, so a sign's shadow
 * runs ~3 units right and seaward: nothing tall stands up-left of the opening
 * view. And signs stand on the SEAWARD side of where you walk, so one never
 * comes between the camera and the avatar.
 *
 * Read once at load. In-app links keep the layout (nothing reloads); a full
 * reload of a URL without the flag goes back to the default. Reduced motion
 * always gets the default, which is static (PRD §12).
 */

import { MILESTONES } from "./milestones";
import { PROJECTS } from "../routes/projects";

export const WALK =
  typeof location !== "undefined" &&
  new URLSearchParams(location.search).get("walk") === "avatar" &&
  !matchMedia("(prefers-reduced-motion: reduce)").matches;

if (WALK) document.documentElement.dataset.walk = "avatar";

export interface WalkSign {
  x: number;
  z: number;
  /** Lines on the board: one is a section heading, more is a full board. */
  lines: string[];
  yaw: number;
  /** Where opening it goes. */
  href?: string;
  /** Index into MILESTONES, for the signs that carry a scroll. */
  milestone?: number;
  /** Which local side the scroll hangs on: +1 right, -1 left. */
  scrollSide?: number;
  /** Name for the jump links. */
  jump?: string;
}

/** Where the avatar starts, and the box it may walk in. The low edge of z is
 *  in the swash, so waves send it running; the high one keeps the camera on the
 *  sloped part of the beach (scroll.ts, endZ). */
export const START = { x: 0, z: 2.5 };
export const BOUNDS = { x0: -3.4, x1: 11.8, z0: 1.0, z1: 7 };

/** The timeline's curve: along the beach, bending up it. `i` may be fractional. */
const trailAt = (i: number): { x: number; z: number } => ({
  x: 6.0 + i * 0.86,
  z: 3.3 + 1.9 * Math.sin((i / Math.max(1, MILESTONES.length - 1)) * (Math.PI / 2)),
});
/** Signs stand this far seaward of the trail. */
const SIGN_BACK = 0.5;

/** Every sign, in the order the mouse wheel's guided walk visits them. */
export const WALK_SIGNS: WalkSign[] = [
  // Its edge is in the opening frame on a desktop screen.
  { x: 0.82, z: 2.35, lines: ["Work"], yaw: 0, href: "/work", jump: "Work" },
  ...PROJECTS.map((p, i): WalkSign => ({
    x: 1.85 + i * 1.05,
    z: i % 2 ? 2.35 : 2.6,
    lines: ["PROJECT", p.title, "Read more"],
    yaw: i % 2 ? 0.08 : -0.08,
    href: `/work/${p.slug}`,
  })),
  { x: 5.05, z: 2.55, lines: ["Timeline"], yaw: 0, jump: "Timeline" },
  ...MILESTONES.map((m, i): WalkSign => {
    const p = trailAt(i);
    return {
      x: p.x,
      z: p.z - SIGN_BACK,
      lines: [m.label.toUpperCase(), m.org, m.role],
      yaw: i % 2 ? 0.08 : -0.08,
      milestone: i,
      scrollSide: 1,
    };
  }),
  { x: -1.45, z: 2.5, lines: ["Resume"], yaw: 0, href: "/resume", jump: "Resume" },
  { x: -2.5, z: 2.4, lines: ["Contact"], yaw: 0, href: "/contact", jump: "Contact" },
];

/** Where the avatar stands to read sign `s`: square in front, clear of it. */
export const readingSpot = (s: WalkSign): { x: number; z: number } => ({ x: s.x, z: s.z + 0.5 });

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
