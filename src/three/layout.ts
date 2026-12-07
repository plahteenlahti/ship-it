// Board geometry shared by the scene and the label painter.
import { N } from '../game/board';

export const R_IN = 10;
export const R_OUT = 14.2;
export const SPAN = (Math.PI * 2) / N;
export const GAP = 0.012;
/** The dice arena in the middle. */
export const ARENA_R = R_IN - 1.75;
/** The pieces walk around the outside of the tiles, on this circle. */
export const TRACK_R = R_OUT + 1.6;
/** Outer edge of the dark base everything sits on. */
export const BASE_R = R_OUT + 3.3;

/**
 * A label canvas is wrapped onto a wedge, so a pixel covers less board near the
 * centre than at the rim. This is the horizontal stretch that keeps letters in
 * proportion at a given height on the canvas (0 = inner edge, 1 = outer edge).
 */
export function stretchAt(yFrac: number, w: number, h: number): number {
  const r = R_IN + (R_OUT - R_IN) * yFrac;
  const across = w / (r * (SPAN - GAP * 2));
  const along = h / (R_OUT - R_IN);
  return across / along;
}
