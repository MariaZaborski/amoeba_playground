// Living Tachie preset links: the project as JSON, tagged with the tool, packed by core/link.ts. A link is read field
// by field: a field that is missing, of the wrong type or out of range keeps the value already in use.
import type { TachieProject } from './project';

type Check = (v: unknown) => boolean;
const between = (lo: number, hi: number): Check => (v) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const unit = between(0, 1);
const yesOrNo: Check = (v) => typeof v === 'boolean';

/** The rule for every field, with the slider ranges of Controls.svelte. */
const FIELDS: { [K in keyof TachieProject]: Check } = {
  shoulders: (v) => v === null || between(0.05, 0.9)(v),
  breath: unit,
  lean: unit,
  wave: unit,
  blinks: yesOrNo,
  length: between(3, 12),
  seed: (v) => Number.isInteger(v) && between(0, 4294967295)(v),
  target: (v) => v === 'free' || v === 'pro' || v === 'any',
  wholeCanvas: yesOrNo,
};

export function linkJson(p: TachieProject): string {
  return JSON.stringify({ version: 1, tool: 'tachie', ...p });
}

/** The project a link describes, starting from `base`; null when the text is not a version 1 Living Tachie link. */
export function projectFromLink(json: string, base: TachieProject): TachieProject | null {
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    return null;
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (o.version !== 1 || o.tool !== 'tachie') return null;
  const read = Object.entries(FIELDS).filter(([key, check]) => key in o && check(o[key]));
  return { ...base, ...Object.fromEntries(read.map(([key]) => [key, o[key]])) };
}
