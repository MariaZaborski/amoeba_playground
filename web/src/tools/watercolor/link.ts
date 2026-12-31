// Watercolor's preset links: the project as JSON, tagged with the tool, packed by core/link.ts. A link is read field by
// field: a field that is missing or out of range keeps the value already in use. The lineart and the painting are never
// in a link.
import type { PigmentKey, WatercolorProject } from '../../core/contract';
import { BRUSH_RANGE, PAPERS, SLOTS, filled } from './project';
import { PIGMENTS } from './sim/parameters';

type Check = (v: unknown) => boolean;

const between = (lo: number, hi: number): Check => (v) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

const FIELDS: { [K in keyof WatercolorProject]: Check } = {
  palette: (v) => Array.isArray(v) && v.length >= 1 && v.length <= SLOTS && new Set(v).size === v.length && v.every((key) => PIGMENTS.some((p) => p.key === key)),
  paper: (v) => (PAPERS as unknown[]).includes(v),
  leak: between(0, 1),
  brush: between(...BRUSH_RANGE),
  seed: (v) => Number.isInteger(v) && between(0, 4294967295)(v),
};

export function linkJson(p: WatercolorProject): string {
  return JSON.stringify({ version: 1, tool: 'watercolor', ...p });
}

/** The project a link describes, starting from `base`; null when the text is not a version 1 link of this tool. */
export function projectFromLink(json: string, base: WatercolorProject): WatercolorProject | null {
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    return null;
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (o.version !== 1 || o.tool !== 'watercolor') return null;
  const p: Record<string, unknown> = { ...base };
  for (const [key, check] of Object.entries(FIELDS)) if (key in o && check(o[key])) p[key] = o[key];
  return { ...p, palette: filled(p.palette as PigmentKey[], base.palette) } as WatercolorProject;
}
