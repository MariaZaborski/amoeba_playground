// Preset links: the project's settings in the URL hash (#p=...), compressed, so an artist can share their effect.
// The link holds settings only, never the picture. Its timeline part (impacts, holds, the intense flag) is read and
// fitted to the open picture by the timeline core (Amoeba.Link, contract/README.md "Preset links"); the web part
// (looks, mask, background) is read here. A web field that is missing or invalid keeps its default.
import type { Impact, LinkResult } from '../../core/contract';
import { DEFAULT_BACKGROUND, type BackgroundSettings } from './background';
import { DEFAULT_LOOK, type Look } from './look';
import { DEFAULT_MASK, type MaskSettings } from './mask';
import type { Project } from './project';

export interface WebPart {
  looks: Look[];
  mask: MaskSettings;
  background: BackgroundSettings;
}

/** The link's JSON text. A background image stays on this device, so the link says no background instead. */
export function linkJson(project: Project): string {
  const impacts: Impact[] = project.impacts.map((imp) => ({
    at: imp.at,
    preset: imp.preset,
    sliders: { intensity: imp.intensity, length: imp.length },
    center: [imp.center[0], imp.center[1]],
    shake: { ...imp.shake },
  }));
  const background = project.background.kind === 'image' ? { ...project.background, kind: 'none' as const } : project.background;
  return JSON.stringify({
    version: 1,
    intense: project.intense,
    impacts,
    holds: [...project.holds].sort((a, b) => a.at - b.at),
    web: { looks: project.impacts.map((imp) => imp.look), mask: project.mask, background },
  });
}


// ---------- the web part ----------

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
const inRange = (lo: number, hi: number) => (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const oneOf =
  <T extends string>(...values: T[]) =>
  (v: unknown): v is T =>
    values.includes(v as T);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';

/** Each field of `defaults`, taken from `v` where its check passes. */
function fields<T extends object>(v: unknown, defaults: T, checks: { [K in keyof T]: (x: unknown) => boolean }): T {
  const out = { ...defaults };
  if (!isObject(v)) return out;
  for (const k of Object.keys(checks) as (keyof T)[]) if (checks[k](v[k as string])) out[k] = v[k as string] as T[keyof T];
  return out;
}

const unit = inRange(0, 1);
const LOOK_CHECKS: { [K in keyof Look]: (x: unknown) => boolean } = {
  emission: oneOf('all', 'cone'),
  direction: inRange(0, 359),
  spread: inRange(10, 360),
  rim: unit,
  reach: unit,
  glow: unit,
  shade: unit,
  castShadows: isBool,
  lineDetail: unit,
  lines: oneOf('spikes', 'rays', 'speed', 'none'),
  lineLength: unit,
  smear: unit,
  dark: isColor,
  light: isColor,
};
const MASK_CHECKS: { [K in keyof MaskSettings]: (x: unknown) => boolean } = {
  source: oneOf('auto', 'background', 'luma', 'alpha', 'all'),
  tolerance: inRange(0, 0.6),
  closeGaps: (x) => Number.isInteger(x) && inRange(0, 8)(x),
  luma: unit,
  lumaInvert: isBool,
};
const BACKGROUND_CHECKS: { [K in keyof BackgroundSettings]: (x: unknown) => boolean } = {
  kind: oneOf('none', 'color', 'gradient'),
  color: isColor,
  from: isColor,
  to: isColor,
  shape: oneOf('vertical', 'horizontal', 'radial'),
};

/** The web part of a link's JSON text, with one look per link impact (`impactCount` of them). */
export function readWebPart(json: string, impactCount: number): WebPart {
  let web: unknown;
  try {
    const v: unknown = JSON.parse(json);
    web = isObject(v) ? v.web : undefined;
  } catch {
    web = undefined;
  }
  const w = isObject(web) ? web : {};
  const looks = Array.isArray(w.looks) ? w.looks : [];
  return {
    looks: Array.from({ length: impactCount }, (_, k) => fields(looks[k], DEFAULT_LOOK, LOOK_CHECKS)),
    mask: fields(w.mask, DEFAULT_MASK, MASK_CHECKS),
    background: fields(w.background, DEFAULT_BACKGROUND, BACKGROUND_CHECKS),
  };
}

/** How many impacts the link itself lists, before any were dropped; 0 when it cannot be read. */
export function linkImpactCount(json: string): number {
  try {
    const v: unknown = JSON.parse(json);
    return isObject(v) && Array.isArray(v.impacts) ? v.impacts.length : 0;
  } catch {
    return 0;
  }
}

/**
 * The project a fitted link gives. Intense mode stays off: a link never turns it on by itself (spec 7.5), so the page
 * asks first when `fit.intense` is set.
 */
export function projectFromLink(fit: Extract<LinkResult, { ok: true }>, web: WebPart): Project {
  return {
    impacts: fit.impacts.map((imp, j) => ({
      at: imp.at,
      preset: imp.preset,
      intensity: imp.sliders.intensity,
      length: imp.sliders.length,
      center: [imp.center[0], imp.center[1]],
      look: { ...(web.looks[fit.keptImpacts[j]] ?? DEFAULT_LOOK) },
      shake: { ...imp.shake },
    })),
    intense: false,
    mask: { ...web.mask },
    holds: fit.holds.map((h) => ({ ...h })),
    background: { ...web.background },
  };
}
