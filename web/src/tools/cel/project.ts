// An Anime Cel project: every setting of the page, as plain data. Undo snapshots it and links carry it. Lengths are
// reference pixels, for a picture 1440 px on its longer side (docs/research/2026-12-25-anime-cel.md).
import type { CelRequest } from '../../core/contract';
import { fitWithin } from '../../core/still';

export const FPS = 24;
export const REFERENCE_LONG_SIDE = 1440;
/** Contract limit. */
export const MAX_DRAWINGS = 24;

export type MediumId = 'tv16' | 'film35' | 'broadcast' | 'remaster' | 'exaggerated';
export type SkyId = 'noon' | 'morning' | 'sunset' | 'night' | 'pastel';
export type FrameShape = 'drawing' | '4:3' | '16:9' | '1:1';
export type GelId = 'white' | 'gold' | 'red' | 'green' | 'blue' | 'violet';
export type BackdropKind = 'painted' | 'color' | 'image';

export interface CelProject {
  frame: FrameShape;
  /** The cel's size, 1 filling the frame, and how far its middle is from the frame's, in fractions of the frame. */
  size: number;
  x: number;
  y: number;

  backdrop: BackdropKind;
  color: string;
  /** The painted sky's colors, at the top and at the horizon. */
  skyTop: string;
  skyLow: string;
  clouds: number;
  brush: number;

  hold: 1 | 2 | 3 | 4;
  /** The least length of the loop. */
  seconds: number;

  /** Width of the shadow, and how much of the lamps' light it takes. */
  shadow: number;
  shadowDepth: number;
  lamps: 'both' | 'one';
  /** How rough the traced line is. */
  trace: number;
  shift: number;
  celDust: number;
  backgroundDust: number;

  /** Light from below through a part of the drawing, exposed on its own: the part in the color `lightKey`. */
  light: boolean;
  lightKey: string;
  /** How far a color may be from the key and still let light through. */
  lightRange: number;
  /** The gel's color. */
  lightColor: string;
  lightStrength: number;
  lightGlow: number;

  weave: number;
  /** Standard deviation of the grain in levels of 255, and the size of a grain. */
  grain: number;
  grainSize: number;
  filmDirt: number;
  softness: number;
  halation: number;
  /** The film's own tone curve, and the lifted, reddish, faded color of an old transfer. */
  film: number;
  fade: number;

  seed: number;
}

export type MediumValues = Pick<
  CelProject,
  'shadow' | 'shadowDepth' | 'lamps' | 'trace' | 'shift' | 'celDust' | 'backgroundDust' | 'weave' | 'grain' | 'grainSize' | 'filmDirt' | 'softness' | 'halation' | 'film' | 'fade'
>;

const STAND = { shadow: 1.5, shadowDepth: 0.5, lamps: 'both', trace: 0.35, shift: 0.5, celDust: 0.25, backgroundDust: 0.25 } as const;

/** Where the research has a number, it is the number here: weave, grain, shadow and dirt. The rest is by eye. */
export const MEDIUMS: Record<MediumId, MediumValues> = {
  tv16: { ...STAND, weave: 0.6, grain: 4, grainSize: 2.4, filmDirt: 0.4, softness: 1.5, halation: 0.3, film: 0.6, fade: 0.12 },
  film35: { ...STAND, shadow: 1, shift: 0.3, celDust: 0.15, backgroundDust: 0.15, weave: 0.4, grain: 2, grainSize: 1.5, filmDirt: 0.15, softness: 0.8, halation: 0.25, film: 0.7, fade: 0 },
  broadcast: { ...STAND, weave: 0.8, grain: 4.5, grainSize: 3, filmDirt: 0.5, softness: 2.2, halation: 0.35, film: 0.6, fade: 0.75 },
  remaster: { ...STAND, weave: 0, grain: 1, grainSize: 1.5, filmDirt: 0, softness: 0.4, halation: 0.1, film: 0.35, fade: 0 },
  exaggerated: { shadow: 14, shadowDepth: 0.75, lamps: 'one', trace: 0.7, shift: 2.5, celDust: 0.8, backgroundDust: 0.7, weave: 1.8, grain: 9, grainSize: 3, filmDirt: 0.7, softness: 1.8, halation: 0.7, film: 0.8, fade: 0.35 },
};

type SkyValues = Pick<CelProject, 'skyTop' | 'skyLow' | 'clouds'>;

/** Muted, as poster color on paper is: a screen's blue would be too strong. */
export const SKIES: Record<SkyId, SkyValues> = {
  noon: { skyTop: '#3f7fae', skyLow: '#bcd8d6', clouds: 0.6 },
  morning: { skyTop: '#7ea3b8', skyLow: '#f2d9b8', clouds: 0.35 },
  sunset: { skyTop: '#7a4a6b', skyLow: '#eb9a5b', clouds: 0.5 },
  night: { skyTop: '#1f2b4d', skyLow: '#5a6f94', clouds: 0.3 },
  pastel: { skyTop: '#d9b8cf', skyLow: '#f4e6d4', clouds: 0.45 },
};

/** Gels for the light. By eye. */
export const GELS: Record<GelId, string> = { white: '#fff6e6', gold: '#ffc659', red: '#ff4a35', green: '#58ff9a', blue: '#5cb4ff', violet: '#c67bff' };

export function defaultProject(): CelProject {
  return {
    frame: 'drawing',
    size: 1,
    x: 0,
    y: 0,
    backdrop: 'painted',
    color: '#c9bfa8',
    ...SKIES.noon,
    brush: 0.6,
    hold: 3,
    seconds: 3,
    ...MEDIUMS.tv16,
    light: false,
    lightKey: '#ffffff',
    lightRange: 0.1,
    lightColor: GELS.gold,
    lightStrength: 0.6,
    lightGlow: 0.5,
    seed: 1,
  };
}

/** What the page asks Haskell for. `lit` is the share of the picture that the light covers in each drawing. */
export function celRequest(p: CelProject, drawings: number, lit: number[] = []): CelRequest {
  const { seed, hold, weave, shift, celDust, backgroundDust, filmDirt } = p;
  return { version: 1, seed, drawings, hold, length: p.seconds * FPS, weave, shift, celDust, backgroundDust, filmDirt, lit };
}

const same = <T extends object>(p: CelProject, values: T) =>
  Object.entries(values).every(([k, v]) => {
    const own = p[k as keyof CelProject];
    return typeof v === 'number' ? Math.abs((own as number) - v) < 0.005 : own === v;
  });

/** The medium the project's values match, if any. */
export const mediumOf = (p: CelProject): MediumId | null => (Object.keys(MEDIUMS) as MediumId[]).find((id) => same(p, MEDIUMS[id])) ?? null;

export const skyOf = (p: CelProject): SkyId | null => (Object.keys(SKIES) as SkyId[]).find((id) => same(p, SKIES[id])) ?? null;

export interface Size { width: number; height: number }

/**
 * The finished picture, both sides even for H.264. A fixed shape has a size of its own; the drawing's own shape keeps
 * the drawing's size, brought up to 1080 px on its longer side, since grain finer than a pixel cannot be drawn.
 */
export function outputSize(shape: FrameShape, drawing: Size): Size {
  if (shape === '4:3') return { width: 1440, height: 1080 };
  if (shape === '16:9') return { width: 1920, height: 1080 };
  if (shape === '1:1') return { width: 1080, height: 1080 };
  const k = Math.max(1, 1080 / Math.max(drawing.width, drawing.height));
  return fitWithin(drawing.width * k, drawing.height * k);
}

/**
 * The size of a single picture, before any limit of the device: the picture's shape, large enough for every pixel of
 * the drawing where it lies whole.
 */
export function stillSize(shape: FrameShape, natural: Size): Size {
  const out = outputSize(shape, natural);
  const k = Math.max(natural.width / out.width, natural.height / out.height);
  if (k <= 1) return out;
  return shape === 'drawing' ? natural : { width: Math.round(out.width * k), height: Math.round(out.height * k) };
}

/** Where the drawing lies on the picture, in its pixels, y-down: whole at size 1, and in the middle at 0, 0. */
export function placement(p: Pick<CelProject, 'size' | 'x' | 'y'>, drawing: Size, out: Size): { x: number; y: number; width: number; height: number } {
  const k = Math.min(out.width / drawing.width, out.height / drawing.height) * p.size;
  const [width, height] = [drawing.width * k, drawing.height * k];
  return { x: (out.width - width) / 2 + p.x * out.width, y: (out.height - height) / 2 + p.y * out.height, width, height };
}
