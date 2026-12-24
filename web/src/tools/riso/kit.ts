// The riso print kit's settings, the starting points for them, and the job that the print module gets
// (contract/README.md, "Print kits"). What studios ask for: docs/research/2026-12-24-riso-print-shops.md.
import type { KitLanguage, RisoFile, RisoJob } from '../../core/contract';
import { isBoolean, matches, numberIn, oneOf, someOf } from '../../core/print/settings';
import { inkHex, paperHex, type InkId } from './inks';
import { activeInks, linePlateIndex, type RisoProject } from './project';

export const FILES: readonly RisoFile[] = ['pdf', 'psd', 'png', 'together', 'proof', 'info'];

type Size = { width: number; height: number };
const size = (width: number, height: number): Size => ({ width, height });

/** Sheets, and what a studio's machine prints on them. Millimetres, upright. */
export const SHEETS = {
  a3: size(297, 420),
  a4: size(210, 297),
  tabloid: size(279.4, 431.8),
  letter: size(215.9, 279.4),
} as const;
export type SheetId = keyof typeof SHEETS;

/** The border a studio leaves blank, in millimetres; 10 on A3 gives the 277 x 400 that most of them ask for. */
export const BORDERS = [3, 5, 7, 8, 10, 12.7, 20] as const;
export const DPI = [300, 600] as const;
export const SOLID_LIMITS = [1, 0.9, 0.85, 0.75, 0.7] as const;
export const BLEEDS = [0, 3, 4, 5] as const;
export const LPI = [43, 71, 106] as const;
/** Nobody has checked a Japanese sheet, and a riso kit has no layers to name. */
export const LANGUAGES: readonly KitLanguage[] = ['en', 'pt'];
export const SIDE = [20, 420] as const;

/** Finished sizes to choose from; `own` is any other. */
export const TRIMS = {
  a3: size(297, 420),
  a4: size(210, 297),
  a5: size(148, 210),
  a6: size(105, 148),
  b5: size(182, 257),
  letter: size(215.9, 279.4),
} as const;
export type TrimId = keyof typeof TRIMS;

type Options = RisoJob['options'];

export interface RisoKit extends Pick<Options, 'fill' | 'bleed' | 'page' | 'marks' | 'dpi' | 'solidLimit' | 'dots' | 'lpi' | 'listed' | 'language' | 'files'> {
  sheet: SheetId;
  border: number;
  trimWidth: number;
  trimHeight: number;
  /** Files are called after the ink's English name, or after the short codes on Japanese ink charts. */
  codes: boolean;
}

const shop = {
  sheet: 'a3',
  border: 10,
  bleed: 3,
  page: 'sheet',
  marks: 'registration',
  dpi: 600,
  solidLimit: 0.85,
  dots: false,
  listed: false,
  codes: false,
  language: 'en',
  files: ['pdf', 'proof', 'info'],
} satisfies Partial<RisoKit>;

export type ProfileId = 'everything' | 'europe' | 'border' | 'japan' | 'brazil' | 'america';

/** Each profile sets every option but the ones about the print itself: its size, how it fits, and the dots' size. */
export const PROFILES: Record<ProfileId, Partial<RisoKit>> = {
  everything: { ...shop, files: [...FILES] },
  europe: shop,
  border: { ...shop, page: 'printable', marks: 'none' },
  japan: { ...shop, page: 'bleed', marks: 'none', codes: true, files: ['psd', 'proof', 'info'] },
  brazil: { ...shop, dpi: 300, language: 'pt' },
  america: { ...shop, sheet: 'tabloid' },
};

export const defaultKit = (): RisoKit => ({ ...shop, files: [...FILES], trimWidth: 210, trimHeight: 297, fill: false, lpi: 71 });

export const profileOf = (kit: RisoKit): ProfileId | null => (Object.keys(PROFILES) as ProfileId[]).find((id) => matches(kit, PROFILES[id])) ?? null;

export const trimOf = (kit: RisoKit): TrimId | null => (Object.keys(TRIMS) as TrimId[]).find((id) => TRIMS[id].width === kit.trimWidth && TRIMS[id].height === kit.trimHeight) ?? null;

export const KIT_CHECKS: { [K in keyof RisoKit]: (v: unknown) => boolean } = {
  sheet: oneOf(Object.keys(SHEETS)),
  border: oneOf(BORDERS),
  trimWidth: numberIn(...SIDE),
  trimHeight: numberIn(...SIDE),
  fill: isBoolean,
  bleed: oneOf(BLEEDS),
  page: oneOf(['sheet', 'printable', 'bleed']),
  marks: oneOf(['none', 'crop', 'registration']),
  dpi: oneOf(DPI),
  solidLimit: oneOf(SOLID_LIMITS),
  dots: isBoolean,
  lpi: oneOf(LPI),
  listed: isBoolean,
  codes: isBoolean,
  language: oneOf(LANGUAGES),
  files: someOf(FILES),
};

/** The codes on Japanese ink charts, for the inks that have a sure one there. The others keep their names. */
const CODES: Partial<Record<InkId, string>> = {
  'fluorescent-pink': 'K-P',
  'fluorescent-orange': 'K-O',
  blue: 'Ao',
  yellow: 'Ki',
  black: 'Ku',
  'bright-red': 'Ak',
  orange: 'Dai',
  green: 'Mid',
  purple: 'Mu',
  aqua: 'Aqa',
  burgundy: 'Brd',
  'light-gray': 'Hai',
};

/** An ink's name as studios write it, in English whatever the page's language. */
export const inkName = (id: InkId) => id.split('-').map((word) => word[0].toUpperCase() + word.slice(1)).join(' ');

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

export function risoJob(p: RisoProject, kit: RisoKit, name: string, picture: Size, small: Size): RisoJob {
  const sheet = SHEETS[kit.sheet];
  const slots = p.inks.flatMap((id, slot) => (id ? [slot] : []));
  return {
    version: 1,
    tool: 'riso',
    name,
    picture,
    small,
    inks: activeInks(p).map((id, i) => ({ file: (kit.codes && CODES[id]) || id, name: inkName(id), rgb: rgb(inkHex(id)), density: p.density[slots[i]] })),
    linePlate: linePlateIndex(p),
    paper: rgb(paperHex(p.paper)),
    options: {
      sheet,
      printable: size(sheet.width - 2 * kit.border, sheet.height - 2 * kit.border),
      trim: size(kit.trimWidth, kit.trimHeight),
      fill: kit.fill,
      bleed: kit.bleed,
      page: kit.page,
      marks: kit.page === 'bleed' ? 'none' : kit.marks,
      dpi: kit.dpi,
      solidLimit: kit.solidLimit,
      dots: kit.dots,
      lpi: kit.lpi,
      listed: kit.listed,
      language: kit.language,
      files: kit.files,
    },
  };
}

/** Longest side of the small copy a plan looks at. */
export const SMALL_SIDE = 384;
