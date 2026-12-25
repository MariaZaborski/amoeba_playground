// Where a portrait's moving parts are, and how far they may go. The amounts for each moment come from tachieMotion;
// these are the lengths they are taken of, in units: a head (from the top
// of the figure to its shoulders), or a quarter of the figure if that is less. `travel` in Motion.hs knows them too.
import type { TachieFrame } from '../../core/contract';

export interface Bounds { x0: number; y0: number; x1: number; y1: number }

/** The most that each amount moves: a full breath, a full lean in radians, the tip of a lock of hair. */
export const RISE = 0.05;
export const WIDEN = 0.02;
export const TILT = 0.03;
export const SWAY = 0.075;

/** The landmarks the shader moves the drawing by, in the drawing's pixels. */
export interface Pose { unit: number; head: number; axis: number; shoulders: number; waist: number }

/** The smallest rectangle around everything that shows; the whole picture when nothing does. */
export function visibleBounds(alpha: ArrayLike<number>, width: number, height: number): Bounds {
  let [x0, y0, x1, y1] = [width, height, 0, 0];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (alpha[y * width + x] >= 8) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x + 1);
        y0 = Math.min(y0, y);
        y1 = y + 1;
      }
  return x1 > x0 ? { x0, y0, x1, y1 } : { x0: 0, y0: 0, x1: width, y1: height };
}

/** `shoulders` is a share of the figure's height, from its top. */
export function poseOf(b: Bounds, shoulders: number, axis = (b.x0 + b.x1) / 2): Pose {
  const line = b.y0 + shoulders * (b.y1 - b.y0);
  const head = Math.max(1, line - b.y0);
  const below = b.y1 - line;
  // A cut-off bust moves down to its edge; a whole figure stands still from the waist down.
  const waist = line + Math.max(1, Math.min(1.3 * head, Math.max(0.55 * below, Math.min(below, 0.6 * head))));
  return { unit: Math.min(head, (b.y1 - b.y0) / 4), head, axis, shoulders: line, waist };
}

/**
 * A first guess for the shoulders. The eyes sit a little below the middle of the head, hat and hair included, so the
 * chin is about as far again under them; without eyes, a figure of six heads.
 */
export function guessShoulders(b: Bounds, eyes: number | null): number {
  const height = b.y1 - b.y0;
  if (eyes === null) return height > 2 * (b.x1 - b.x0) ? 0.2 : 0.4;
  return Math.min(0.85, Math.max(0.08, (1.62 * (eyes - b.y0)) / height));
}

/** The part of the picture to show: the figure with room to move, or the canvas as the artist framed it. */
export function frameOf(b: Bounds, size: { width: number; height: number }, pose: Pose, amounts: { breath: number; lean: number; wave: number }, wholeCanvas: boolean): { x: number; y: number; width: number; height: number } {
  if (wholeCanvas) return { x: 0, y: 0, width: size.width, height: size.height };
  const side = 2 + amounts.lean * TILT * 1.7 * pose.head + amounts.wave * SWAY * 1.7 * pose.unit;
  const top = 2 + amounts.breath * RISE * pose.unit + amounts.lean * TILT * 0.6 * pose.head;
  return { x: b.x0 - side, y: b.y0 - top, width: b.x1 - b.x0 + 2 * side, height: b.y1 - b.y0 + top + 1 };
}

/** The frame that shows at a time, frames being sorted by their start. */
export function frameAt(frames: readonly TachieFrame[], timeUs: number): number {
  let [low, high] = [0, frames.length - 1];
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (frames[middle].timeUs <= timeUs) low = middle;
    else high = middle - 1;
  }
  return low;
}
