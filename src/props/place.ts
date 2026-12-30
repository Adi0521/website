/** Where a sprite stands by its sign, and how it is turned. Shared by the yard
 *  that stands them there and by any that walk about (models.ts). */

import { AZIMUTH } from "../about/walker";

/** Beach units to one of a model's. */
export const SCALE = 0.2;
/** Beside the sign, clear of its post. */
export const BESIDE = { x: -0.42, z: 0.1 };
/** Facing the camera, turned a little toward the reader. */
export const TURN = Math.PI / 2 - AZIMUTH + 0.28;

/** A point given from the sign, in a sprite's own space. */
export function fromSign(dx: number, dz: number): [number, number] {
  const x = (dx - BESIDE.x) / SCALE, z = (dz - BESIDE.z) / SCALE;
  const c = Math.cos(TURN), s = Math.sin(TURN);
  return [x * c - z * s, x * s + z * c];
}
