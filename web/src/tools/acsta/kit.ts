// The print shop kit's settings, the starting points for them, and the job that the print module gets
// (contract/README.md, "Print kits"). What shops ask for: docs/research/2026-12-24-acrylic-print-shops.md.
import type { AcstaFile, AcstaJob, KitLanguage, PictureSize } from '../../core/contract';
import { isBoolean, matches, numberIn, oneOf, someOf } from '../../core/print/settings';
import type { Drawing } from './drawing';
import { plateRequest, type AcstaProject } from './project';

export type AcstaKit = AcstaJob['options'];

export const FILES: readonly AcstaFile[] = ['pdf', 'psd', 'pages', 'art', 'white', 'svg', 'dxf', 'cutline', 'preview', 'info'];
export const DPI = [300, 350, 400, 600] as const;
/** Millimetres: 0.25 and 0.3 points, then what a line drawn into a picture needs to be seen. */
export const CUT_WIDTHS = [0.09, 0.1, 0.25, 0.35, 1] as const;
export const LANGUAGES: readonly KitLanguage[] = ['en', 'ja', 'pt'];
export const WHITE_SHRINK = [0, 0.5] as const;
export const PLAY = [0, 0.5] as const;

const everything: AcstaKit = {
  inks: 'cmyk',
  press: 'fogra39',
  blackOnly: true,
  dpi: 350,
  whiteShades: false,
  whiteShrink: 0.1,
  spots: false,
  redCut: false,
  cutWidth: 0.1,
  joined: true,
  mirrored: false,
  baseApart: false,
  play: 0.1,
  inches: false,
  language: 'en',
  notes: true,
  files: [...FILES],
};

export type ProfileId = 'everything' | 'japan' | 'drawnLine' | 'picture' | 'international' | 'america' | 'brazil';

/** Each profile sets every option but the ones about the piece itself: the play of the slot and the white's shades. */
export const PROFILES: Record<ProfileId, Partial<AcstaKit>> = (() => {
  const { play: _play, whiteShades: _shades, ...common } = everything;
  return {
    everything: common,
    japan: { ...common, language: 'ja', files: ['psd', 'pdf', 'art', 'preview', 'info'] },
    drawnLine: { ...common, inks: 'rgb', language: 'ja', redCut: true, cutWidth: 0.35, notes: false, files: ['psd', 'art', 'white', 'cutline', 'preview', 'info'] },
    picture: { ...common, inks: 'rgb', files: ['art', 'preview'] },
    international: { ...common, dpi: 300, files: ['pdf', 'art', 'white', 'svg', 'preview', 'info'] },
    america: { ...common, inks: 'rgb', press: 'gracol', dpi: 300, whiteShrink: 0, inches: true, files: ['art', 'white', 'svg', 'pdf', 'preview', 'info'] },
    brazil: { ...common, dpi: 300, language: 'pt', files: ['pages', 'art', 'svg', 'dxf', 'preview', 'info'] },
  } satisfies Record<ProfileId, Partial<AcstaKit>>;
})();

export const defaultKit = (): AcstaKit => ({ ...everything });

export const profileOf = (kit: AcstaKit): ProfileId | null => (Object.keys(PROFILES) as ProfileId[]).find((id) => matches(kit, PROFILES[id])) ?? null;

export const KIT_CHECKS: { [K in keyof AcstaKit]: (v: unknown) => boolean } = {
  inks: oneOf(['cmyk', 'rgb']),
  press: oneOf(['fogra39', 'gracol']),
  blackOnly: isBoolean,
  dpi: oneOf(DPI),
  whiteShades: isBoolean,
  whiteShrink: numberIn(...WHITE_SHRINK),
  spots: isBoolean,
  redCut: isBoolean,
  cutWidth: oneOf(CUT_WIDTHS),
  joined: isBoolean,
  mirrored: isBoolean,
  baseApart: isBoolean,
  play: numberIn(...PLAY),
  inches: isBoolean,
  language: oneOf(LANGUAGES),
  notes: isBoolean,
  files: someOf(FILES),
};

/** Where the drawing lies in its file's own pixels, from its place in the picture as it was opened. */
export function sourceCrop(crop: Drawing['crop'], natural: { width: number; height: number }) {
  const span = (from: number, size: number, whole: number) => {
    const start = Math.min(whole - 1, Math.floor(from * whole));
    return { start, length: Math.max(1, Math.min(whole, Math.ceil((from + size) * whole)) - start) };
  };
  const across = span(crop.x, crop.width, natural.width);
  const down = span(crop.y, crop.height, natural.height);
  return { x: across.start, y: down.start, width: across.length, height: down.length };
}

/** The sizes of the job's pictures; null for the ones it does not have. */
export interface Pictures { art: PictureSize; back: PictureSize | null; baseArt: PictureSize | null; whiteMask: PictureSize | null }

export function acstaJob(p: AcstaProject, kit: AcstaKit, name: string, drawing: Pick<Drawing, 'grid'>, pictures: Pictures): AcstaJob {
  return {
    version: 1,
    tool: 'acsta',
    name,
    plate: plateRequest(p, drawing.grid),
    thickness: p.thickness,
    white: p.white,
    base: p.base,
    ...pictures,
    options: kit,
  };
}
