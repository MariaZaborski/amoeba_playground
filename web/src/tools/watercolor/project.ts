// Watercolor's project: contract/README.md, "Watercolor".
import type { PigmentKey, WatercolorProject, WaterMix, WaterPaper } from '../../core/contract';

export const PAPERS: WaterPaper[] = ['smooth', 'medium', 'rough'];
export const WELLS = 3;
/** The brush's radius, as a share of the sheet's shorter side. */
export const BRUSH_RANGE = [0.002, 0.25] as const;
/** The steepest board, in degrees. */
export const STEEPEST = 80;
/** The most parts in one mix. */
export const MOST_PARTS = 8;

export const defaultProject = (): WatercolorProject => ({
  mix: { ultramarine: 1 },
  wells: [null, null, null],
  brush: 0.04,
  water: 0.6,
  pigment: 0.5,
  lean: 0.35,
  turn: 0.6,
  tilt: [0, 15],
  paper: 'medium',
  leak: 0,
  seed: 1,
});

export const partsOf = (mix: WaterMix): number => Object.values(mix).reduce((sum, n) => sum + n, 0);

/** A mix with one more part of a pigment; the same one when it is full. */
export const withPart = (mix: WaterMix, key: PigmentKey): WaterMix => (partsOf(mix) >= MOST_PARTS ? mix : { ...mix, [key]: (mix[key] ?? 0) + 1 });

/** Whether two mixes hold the same parts. */
export const sameMix = (a: WaterMix, b: WaterMix): boolean => {
  const keys = Object.keys({ ...a, ...b }) as PigmentKey[];
  return keys.every((key) => a[key] === b[key]);
};

/** A tilt no steeper than the board goes, in whole degrees. */
export function tiltWithin([x, y]: [number, number]): [number, number] {
  const k = Math.min(1, STEEPEST / (Math.hypot(x, y) || 1));
  return [Math.trunc(k * x), Math.trunc(k * y)];
}
