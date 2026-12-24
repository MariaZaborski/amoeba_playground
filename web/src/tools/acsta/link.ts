// Acsta preset links: the whole project as JSON, tagged with the tool, packed by core/link.ts. A link is read
// field by field: a field that is missing, of the wrong type or out of range keeps the value already in use.
import type { AcstaProject } from './project';

type Check = (v: unknown) => boolean;

const between = ([lo, hi]: readonly [number, number]): Check => (v) => typeof v === 'number' && v >= lo && v <= hi;
const oneOf = (...values: unknown[]): Check => (v) => values.includes(v);

/** The least and greatest value of every slider, for the controls and for links. */
export const RANGES = {
  size: [50, 150],
  thickness: [2, 10],
  margin: [1, 6],
  baseWidth: [30, 150],
  baseDepth: [20, 100],
  holeAt: [0, 1],
  holeDiameter: [2, 6],
  white: [0, 1],
  lightTurn: [-180, 180],
  lightStrength: [0, 2],
  tableLight: [0, 25],
  pitch: [2, 50],
} as const;

/** Widths of the tab to choose from; 0 is automatic. Shops use 10, 15, 18, 20 and 25. */
export const TABS = [0, 10, 15, 18, 20, 25] as const;

const FIELDS: { [K in keyof AcstaProject]: Check } = {
  piece: oneOf('standee', 'keychain'),
  size: between(RANGES.size),
  thickness: between(RANGES.thickness),
  margin: between(RANGES.margin),
  base: oneOf('oval', 'rectangle', 'rounded'),
  baseWidth: (v) => v === 0 || between(RANGES.baseWidth)(v),
  baseDepth: (v) => v === 0 || between(RANGES.baseDepth)(v),
  tab: oneOf(...TABS),
  holeAt: between(RANGES.holeAt),
  holeDiameter: between(RANGES.holeDiameter),
  white: between(RANGES.white),
  back: oneOf('same', 'white'), // nobody else has the picture of an own one
  lightTurn: between(RANGES.lightTurn),
  lightStrength: between(RANGES.lightStrength),
  tableLight: between(RANGES.tableLight),
  background: oneOf('mat', 'color', 'transparent'),
  backgroundColor: (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v),
  frame: oneOf('square', '4:5', '9:16'),
  turn: Number.isFinite,
  pitch: between(RANGES.pitch),
  spinning: (v) => typeof v === 'boolean',
};

/** The link's JSON text: every setting of the project, tagged as a version 1 Acsta link. */
export function linkJson(p: AcstaProject): string {
  return JSON.stringify({ version: 1, tool: 'acsta', ...p });
}

/**
 * The project a link describes, starting from `base`: each good field replaces base's value, and a bad one keeps it.
 * Null when the text is not a version 1 Acsta link at all (garbage, a newer version, another tool's link).
 * With `reducedMotion`, the link cannot start the turn.
 */
export function projectFromLink(json: string, base: AcstaProject, opts: { reducedMotion?: boolean } = {}): AcstaProject | null {
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    return null;
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (o.version !== 1 || o.tool !== 'acsta') return null;

  const p: Record<string, unknown> = { ...base };
  for (const [key, check] of Object.entries(FIELDS)) {
    if (key in o && check(o[key])) p[key] = o[key];
  }
  const project = p as unknown as AcstaProject;
  project.turn %= 2 * Math.PI; // or dragging would vanish in the rounding of a huge angle
  // For a person who prefers reduced motion, only they start the turn.
  if (opts.reducedMotion && !base.spinning) project.spinning = false;
  return project;
}
