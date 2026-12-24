// Riso preset links: the whole project as JSON, tagged with the tool, packed by core/link.ts. A link is read
// field by field: a field that is missing, of the wrong type or out of range keeps the value already in use.
import { INKS, PAPERS, type InkId, type PaperId } from './inks';
import type { RisoProject } from './project';

const MAX_SEED = 4294967295;

type Check = (v: unknown) => boolean;

const between = (lo: number, hi: number): Check => (v) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const integerBetween = (lo: number, hi: number): Check => (v) => Number.isInteger(v) && between(lo, hi)(v);
const oneOf = (values: readonly unknown[]): Check => (v) => values.includes(v);

const INK_IDS: readonly InkId[] = INKS.map((i) => i.id);
const PAPER_IDS: readonly PaperId[] = PAPERS.map((p) => p.id);
const isInk = oneOf(INK_IDS);
const isInkOrNone: Check = (v) => v === null || isInk(v);
const unit = between(0, 1);

/** The rule for every field, with the slider ranges of Controls.svelte. */
const FIELDS: { [K in keyof RisoProject]: Check } = {
  inks: (v) => Array.isArray(v) && v.length === 3 && isInk(v[0]) && isInkOrNone(v[1]) && isInkOrNone(v[2]),
  lineInk: isInkOrNone,
  density: (v) => Array.isArray(v) && v.length === 4 && v.every(between(0, 1.3)),
  linePlate: oneOf(['darkest', 'none', 0, 1, 2]),
  lineTexture: unit,
  screen: oneOf(['grain', 'dots']),
  screenSize: between(1.5, 14),
  coverage: between(0.5, 1.2),
  misregistration: between(0, 16),
  grain: unit,
  uneven: unit,
  fibre: unit,
  machine: unit,
  paper: oneOf(PAPER_IDS),
  warp: unit,
  folds: unit,
  wrinkles: unit,
  yellowing: unit,
  tears: unit,
  fade: unit,
  binding: oneOf(['none', 'left', 'right']),
  background: oneOf(['crop', 'table', 'grey', 'transparent']),
  boil: (v) => typeof v === 'boolean',
  fps: integerBetween(2, 12),
  seed: integerBetween(0, MAX_SEED),
  wearSeed: integerBetween(0, MAX_SEED),
};

/** The link's JSON text: every setting of the project, tagged as a version 1 riso link. */
export function linkJson(p: RisoProject): string {
  return JSON.stringify({ version: 1, tool: 'riso', ...p });
}

/**
 * The project a link describes, starting from `base`: each good field replaces base's value, and a bad one keeps it.
 * Null when the text is not a version 1 riso link at all (garbage, a newer version, another tool's link).
 * With `reducedMotion`, the link cannot turn the boil on.
 */
export function projectFromLink(json: string, base: RisoProject, opts: { reducedMotion?: boolean } = {}): RisoProject | null {
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    return null;
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (o.version !== 1 || o.tool !== 'riso') return null;

  // Links from before there was a line ink have three densities and no line ink.
  if (!('lineInk' in o)) o.lineInk = null;
  if (Array.isArray(o.density) && o.density.length === 3) o.density.push(1);
  const p: Record<string, unknown> = { ...base };
  for (const [key, check] of Object.entries(FIELDS)) {
    if (key in o && check(o[key])) p[key] = structuredClone(o[key]);
  }
  const project = p as unknown as RisoProject;
  if (!('machine' in o)) project.machine = 0; // a link from before there were machine marks
  // A line plate on an empty slot (the inks may have come from the link, the slot from base) is the darkest ink.
  if (typeof project.linePlate === 'number' && project.inks[project.linePlate] === null) project.linePlate = 'darkest';
  // For a person who prefers reduced motion, only they turn the boil on.
  if (opts.reducedMotion && project.boil && !base.boil) project.boil = false;
  return project;
}
