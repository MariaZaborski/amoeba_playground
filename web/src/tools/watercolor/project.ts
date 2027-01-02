// Watercolor's project: contract/README.md, "Watercolor". The page always keeps four pigments at hand.
import type { PigmentKey, WatercolorProject, WaterPaper } from '../../core/contract';
import { PIGMENTS } from './sim/parameters';

export const PAPERS: WaterPaper[] = ['smooth', 'medium', 'rough'];
export const SLOTS = 4;
export const BRUSH_RANGE = [0.002, 0.25] as const;

export const defaultProject = (): WatercolorProject => ({
  palette: ['ultramarine', 'quinacridoneRose', 'hansaYellow', 'burntSienna'],
  paper: 'medium',
  leak: 0,
  brush: 0.03,
  seed: 1,
});

/** A palette of four from one of one to four: `base`'s pigments fill it up, then the table's. */
export function filled(palette: PigmentKey[], base: PigmentKey[]): PigmentKey[] {
  return [...new Set([...palette, ...base, ...PIGMENTS.map((p) => p.key)])].slice(0, SLOTS);
}

/** `next` on a painting that has begun: a used pigment stays in its slot, and so the whole palette does if they differ. */
export function keepingUsed(next: WatercolorProject, now: WatercolorProject, used: boolean[]): WatercolorProject {
  return used.some((u, slot) => u && next.palette[slot] !== now.palette[slot]) ? { ...next, palette: now.palette } : next;
}
