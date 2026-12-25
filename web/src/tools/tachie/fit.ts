// Finds the best looking settings whose files stay under a size. Every setting is measured on a few frames first, so
// that whole files are only written when they are likely to fit; a file that turns out too large sends the search on.
import type { Target } from './project';

export type Format = 'apng' | 'webp';

export interface Rung {
  /** The share of the most that the target allows. */
  size: number;
  /** Of the picture, in pixels. */
  height: number;
  /** How far, in the unit of tachieMotion's `hold`, something has to move before a new pose is drawn. */
  hold: number;
  /** APNG: palette size, 0 for every color. */
  colors: number;
  /** WebP: 0 to 1. */
  quality: number;
}

/** A CCFOLIA room's limits, with room to spare below the file size. */
export const LIMITS: Record<Target, { bytes: number; width: number; height: number }> = {
  free: { bytes: 950_000, width: 1280, height: 720 },
  pro: { bytes: 4_750_000, width: 2560, height: 1440 },
  any: { bytes: Infinity, width: 1920, height: 1920 },
};

/** From the best to the plainest: colors go first, then poses, and the size last, as a small portrait looks blurred on the board. */
const STEPS: Record<Format, [size: number, hold: number, look: number][]> = {
  apng: [
    [1, 0.004, 256], [1, 0.006, 256], [1, 0.006, 128], [1, 0.006, 64], [1, 0.009, 128], [1, 0.009, 64], [1, 0.012, 128], [1, 0.012, 64], [1, 0.012, 48],
    [0.84, 0.012, 64], [0.84, 0.016, 48], [0.7, 0.014, 64], [0.7, 0.018, 48], [0.6, 0.018, 48], [0.5, 0.02, 48], [0.4, 0.025, 32], [0.3, 0.03, 32], [0.2, 0.05, 16],
  ],
  webp: [[1, 0, 0.92], [1, 0.004, 0.86], [1, 0.006, 0.8], [1, 0.009, 0.75], [1, 0.012, 0.7], [0.84, 0.012, 0.7], [0.7, 0.014, 0.65], [0.6, 0.018, 0.6], [0.5, 0.02, 0.6], [0.4, 0.025, 0.5], [0.3, 0.03, 0.5], [0.2, 0.05, 0.4]],
};

const twelves = (n: number) => Math.max(12, Math.floor(n / 12) * 12);

/**
 * The settings to try for a picture of a shape, `most` being the height at which it is as sharp as the drawing.
 * Heights are multiples of 12: CCFOLIA shows a portrait at multiples of 24 pixels.
 */
export function rungs(format: Format, target: Target, shape: { width: number; height: number }, most: number): Rung[] {
  const limit = LIMITS[target];
  const height = Math.min(most, limit.height, (limit.width * shape.height) / shape.width);
  const steps = STEPS[format].map(([size, hold, look]) => ({
    size,
    height: twelves(height * size),
    hold,
    colors: format === 'apng' ? (target === 'any' ? 0 : look) : 0,
    quality: format === 'webp' ? look : 0,
  }));
  return target === 'any' ? [{ ...steps[0], hold: 0 }] : steps;
}

/** The output size for a frame of the drawing, and the frame widened so that both have the same shape. */
export function outputSize(frame: { x: number; y: number; width: number; height: number }, height: number) {
  const width = Math.max(12, Math.ceil((frame.width * height) / frame.height / 12) * 12);
  const wide = (width / height) * frame.height;
  return { width, height, frame: { ...frame, x: frame.x - (wide - frame.width) / 2, width: wide } };
}

/** What a kind of frame costs, in bytes: the first, one where the body moves, one where only an eye or the mouth does. */
export interface Cost { first: number; pose: number; detail: number }

export const expected = (cost: Cost, frames: { poses: number; details: number }): number => 200 + cost.first + frames.poses * cost.pose + frames.details * cost.detail;

/**
 * The first settings whose files all fit. `guess` gives the largest file to expect; `write` makes the files, or null
 * when it was stopped. `floor` is the last resort's file, however large, so a result always says whether it fits.
 */
export async function fit<T>(
  steps: Rung[],
  limit: number,
  guess: (r: Rung) => Promise<number>,
  write: (r: Rung) => Promise<{ files: T; largest: number } | null>,
): Promise<{ rung: Rung; files: T; largest: number; fits: boolean } | null> {
  for (const [i, rung] of steps.entries()) {
    const last = i === steps.length - 1;
    if (!last && (await guess(rung)) > limit) continue;
    const made = await write(rung);
    if (!made) return null;
    if (last || made.largest <= limit) return { rung, ...made, fits: made.largest <= limit };
  }
  return null;
}
