// Anime Cel's preset links: the whole project as JSON, tagged with the tool, packed by core/link.ts. A link is read
// field by field: a field that is missing, of the wrong type or out of range keeps the value already in use.
// Drawings, an own background and paint are never in a link.
import type { CelProject } from './project';

type Check = (v: unknown) => boolean;

const between = (lo: number, hi: number): Check => (v) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const integerBetween = (lo: number, hi: number): Check => (v) => Number.isInteger(v) && between(lo, hi)(v);
const oneOf = (values: readonly unknown[]): Check => (v) => values.includes(v);
const color: Check = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const unit = between(0, 1);

/** The rule for every field; Controls.svelte takes its sliders' ranges from RANGES. */
export const RANGES = {
  size: [0.25, 3],
  x: [-1, 1],
  y: [-1, 1],
  seconds: [1, 10],
  shadow: [0, 40],
  shift: [0, 8],
  weave: [0, 8],
  grain: [0, 16],
  grainSize: [1, 6],
  softness: [0, 4],
} as const;

const ranged = (key: keyof typeof RANGES) => between(RANGES[key][0], RANGES[key][1]);

const FIELDS: { [K in keyof CelProject]: Check } = {
  frame: oneOf(['drawing', '4:3', '16:9', '1:1']),
  size: ranged('size'),
  x: ranged('x'),
  y: ranged('y'),
  backdrop: oneOf(['painted', 'color', 'image']),
  color,
  skyTop: color,
  skyLow: color,
  clouds: unit,
  brush: unit,
  hold: oneOf([1, 2, 3, 4]),
  seconds: integerBetween(...RANGES.seconds),
  shadow: ranged('shadow'),
  shadowDepth: unit,
  lamps: oneOf(['both', 'one']),
  trace: unit,
  shift: ranged('shift'),
  celDust: unit,
  backgroundDust: unit,
  light: (v) => typeof v === 'boolean',
  lightKey: color,
  lightRange: unit,
  lightColor: color,
  lightStrength: unit,
  lightGlow: unit,
  weave: ranged('weave'),
  grain: ranged('grain'),
  grainSize: ranged('grainSize'),
  filmDirt: unit,
  softness: ranged('softness'),
  halation: unit,
  film: unit,
  fade: unit,
  seed: integerBetween(0, 4294967295),
};

export function linkJson(p: CelProject): string {
  return JSON.stringify({ version: 1, tool: 'cel', ...p });
}

/** The project a link describes, starting from `base`; null when the text is not a version 1 link of this tool. */
export function projectFromLink(json: string, base: CelProject): CelProject | null {
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    return null;
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (o.version !== 1 || o.tool !== 'cel') return null;
  const p: Record<string, unknown> = { ...base };
  for (const [key, check] of Object.entries(FIELDS)) if (key in o && check(o[key])) p[key] = o[key];
  return p as unknown as CelProject;
}
