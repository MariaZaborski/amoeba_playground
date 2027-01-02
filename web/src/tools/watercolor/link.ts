// Watercolor's preset links: the project as JSON, tagged with the tool, packed by core/link.ts. A link is read field by
// field: a field that is missing or out of range keeps the value already in use. The lineart and the painting are never
// in a link.
import type { WatercolorProject, WaterMix } from '../../core/contract';
import { BRUSH_RANGE, MOST_PARTS, PAPERS, STEEPEST, WELLS, partsOf } from './project';
import { PIGMENTS } from './sim/parameters';

type Check = (v: unknown) => boolean;

const between = (lo: number, hi: number): Check => (v) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const isPigment: Check = (v) => PIGMENTS.some((p) => p.key === v);
const isMix: Check = (v) =>
  v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0 && Object.keys(v).every(isPigment) &&
  Object.values(v).every((n) => Number.isInteger(n) && n >= 1) && partsOf(v as WaterMix) <= MOST_PARTS;

const FIELDS: { [K in keyof WatercolorProject]: Check } = {
  mix: isMix,
  wells: (v) => Array.isArray(v) && v.length === WELLS && v.every((mix) => mix === null || isMix(mix)),
  brush: between(...BRUSH_RANGE),
  water: between(0, 1),
  pigment: between(0, 1),
  lean: between(0, 1),
  turn: between(0, Math.PI),
  tilt: (v) => Array.isArray(v) && v.length === 2 && v.every(between(-STEEPEST, STEEPEST)) && Math.hypot(...(v as [number, number])) <= STEEPEST + 1e-6,
  paper: (v) => (PAPERS as unknown[]).includes(v),
  leak: between(0, 1),
  seed: (v) => Number.isInteger(v) && between(0, 4294967295)(v),
};

/** The project in an object's fields, starting from `base`. */
export function projectFrom(o: Record<string, unknown>, base: WatercolorProject): WatercolorProject {
  const p: Record<string, unknown> = { ...base };
  // Links of the first release hold up to four pigments instead of a mix.
  if (!('mix' in o) && Array.isArray(o.palette) && isPigment(o.palette[0])) p.mix = { [o.palette[0]]: 1 };
  for (const [key, check] of Object.entries(FIELDS)) if (key in o && check(o[key])) p[key] = o[key];
  return p as unknown as WatercolorProject;
}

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
  return o.version === 1 && o.tool === 'watercolor' ? projectFrom(o, base) : null;
}
