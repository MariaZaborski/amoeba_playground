// A riso project: every setting of the page, as plain data. Undo snapshots it and links carry it.
import type { RisoRequest } from '../../core/contract';
import { inkHex, linearRgb, type InkId, type PaperId } from './inks';

export type LookId = 'light' | 'zine' | 'heavy';
export type WearId = 'new' | 'read' | 'old' | 'battered';

export interface RisoProject {
  inks: [InkId, InkId | null, InkId | null];
  /** One more ink that prints line art and near-black and nothing else; the other inks then make no lines. */
  lineInk: InkId | null;
  /** Each ink slot's plate density, 0 to 1.3, the line ink's last. */
  density: [number, number, number, number];
  /** Where line art and near-black print: the darkest ink in use, split like any colour, or one ink slot.
   * An ink for lines alone takes them whatever this says. */
  linePlate: 'darkest' | 'none' | 0 | 1 | 2;
  lineTexture: number;
  screen: 'grain' | 'dots';
  /** Grain or dot size in reference pixels. */
  screenSize: number;
  coverage: number;
  misregistration: number;
  grain: number;
  uneven: number;
  fibre: number;
  /** What the machine leaves on a print: roller marks, bands and pinholes in solids, lost pale tones. */
  machine: number;
  paper: PaperId;
  warp: number;
  folds: number;
  wrinkles: number;
  yellowing: number;
  tears: number;
  fade: number;
  binding: 'none' | 'left' | 'right';
  background: 'crop' | 'table' | 'grey' | 'transparent';
  boil: boolean;
  fps: number;
  seed: number;
  wearSeed: number;
}

type LookValues = Pick<RisoProject, 'misregistration' | 'grain' | 'uneven' | 'coverage' | 'lineTexture' | 'machine'>;
type WearValues = Pick<RisoProject, 'warp' | 'folds' | 'wrinkles' | 'yellowing' | 'tears' | 'fade'>;

export const LOOKS: Record<LookId, LookValues> = {
  light: { misregistration: 2, grain: 0.3, uneven: 0.25, coverage: 0.9, lineTexture: 0.1, machine: 0.2 },
  zine: { misregistration: 5, grain: 0.55, uneven: 0.45, coverage: 0.88, lineTexture: 0.3, machine: 0.45 },
  heavy: { misregistration: 10, grain: 0.8, uneven: 0.7, coverage: 0.82, lineTexture: 0.7, machine: 0.85 },
};

export const WEARS: Record<WearId, WearValues> = {
  new: { warp: 0.1, folds: 0, wrinkles: 0, yellowing: 0, tears: 0, fade: 0 },
  read: { warp: 0.3, folds: 0.3, wrinkles: 0.15, yellowing: 0.15, tears: 0.1, fade: 0.1 },
  old: { warp: 0.45, folds: 0.55, wrinkles: 0.35, yellowing: 0.5, tears: 0.35, fade: 0.3 },
  battered: { warp: 0.65, folds: 0.85, wrinkles: 0.7, yellowing: 0.8, tears: 0.7, fade: 0.5 },
};

export function defaultProject(reducedMotion: boolean): RisoProject {
  return {
    inks: ['fluorescent-pink', 'blue', null],
    lineInk: null,
    density: [1, 1, 1, 1],
    linePlate: 'darkest',
    screen: 'grain',
    screenSize: 3,
    fibre: 0.4,
    paper: 'white',
    binding: 'none',
    background: 'table',
    boil: !reducedMotion,
    fps: 6,
    seed: 1,
    wearSeed: 1,
    ...LOOKS.light,
    ...WEARS.new,
  };
}

/** One black ink with dots on newsprint, the light look: black-and-white manga. */
export function applyManga(p: RisoProject): RisoProject {
  return { ...p, inks: ['black', null, null], lineInk: null, screen: 'dots', screenSize: 6, paper: 'newsprint', ...LOOKS.light, linePlate: 'darkest' };
}

/** The inks in use, the line ink last, with the slot each one's density is in. */
export function inksInUse(p: RisoProject): { id: InkId; slot: number }[] {
  return [...p.inks, p.lineInk].flatMap((id, slot) => (id ? [{ id, slot }] : []));
}

export const activeInks = (p: RisoProject): InkId[] => inksInUse(p).map((ink) => ink.id);

const luminance = (id: InkId) => {
  const [r, g, b] = linearRgb(inkHex(id));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The index, among the inks in use, of the ink that carries line art; -1 for none. */
export function linePlateIndex(p: RisoProject): number {
  const inUse = inksInUse(p);
  if (p.lineInk) return inUse.length - 1;
  if (p.linePlate === 'none') return -1;
  if (p.linePlate === 'darkest') {
    let best = 0;
    inUse.forEach((x, i) => {
      if (luminance(x.id) < luminance(inUse[best].id)) best = i;
    });
    return best;
  }
  return inUse.findIndex((x) => x.slot === p.linePlate);
}

/** Indices of the inks in use, from the last one printed to the first, as print files order them: line art, then the
 * other inks from the darkest. */
function lastFirst(p: RisoProject): number[] {
  const inks = activeInks(p);
  const line = linePlateIndex(p);
  return inks.map((_, i) => i).sort((a, b) => Number(b === line) - Number(a === line) || luminance(inks[a]) - luminance(inks[b]));
}

/** The ink printed last, which nothing rolls over. */
export const lastInk = (p: RisoProject): number => lastFirst(p)[0];

/** The angle of each ink's dots in degrees, as print files have them: 45 for the last, then 75 and 15. An ink for
 * lines alone has next to no dots. */
export function screenAngles(p: RisoProject): number[] {
  const angles = [45, 45, 45, 0];
  const ranks = p.lineInk ? [0, 45, 75, 15] : [45, 75, 15];
  lastFirst(p).forEach((ink, rank) => (angles[ink] = ranks[rank]));
  return angles;
}

export function risoRequest(p: RisoProject): RisoRequest {
  return {
    version: 1,
    seed: p.seed,
    wearSeed: p.wearSeed,
    frames: p.boil ? 4 : 1,
    misregistration: p.misregistration,
    folds: p.folds,
    tears: p.tears,
    inks: activeInks(p).length,
    linePlate: linePlateIndex(p),
  };
}

const matches = <T extends object>(p: RisoProject, values: T) =>
  Object.entries(values).every(([k, v]) => Math.abs((p[k as keyof RisoProject] as number) - (v as number)) < 0.005);

/** The look preset the project's values match, if any. */
export function lookOf(p: RisoProject): LookId | null {
  return (Object.keys(LOOKS) as LookId[]).find((id) => matches(p, LOOKS[id])) ?? null;
}

export function wearOf(p: RisoProject): WearId | null {
  return (Object.keys(WEARS) as WearId[]).find((id) => matches(p, WEARS[id])) ?? null;
}
