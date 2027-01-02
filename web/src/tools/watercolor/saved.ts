// A painting as a project file, and back: contract/README.md, "Watercolor", "Saved paintings". Everything in a file is
// checked before the painting on the page is replaced.
import type { WatercolorProject } from '../../core/contract';
import { packProject, packed, openProject, unpacked, type Opened } from '../../core/project-file';
import { callWorker } from '../../core/rpc';
import { projectFrom } from './link';
import type { Lineart } from './lineart';
import type { PaintState } from './painting';
import { defaultProject, STEEPEST } from './project';
import type { Board } from './sim/stage';
import type { Run } from './sim/runs';
import type { Size } from './sim/simulation';
import type { Frame } from './timelapse';

export interface SavedPainting {
  project: WatercolorProject;
  size: Size;
  grid: { cells: [number, number]; scale: number };
  state: PaintState;
  line: Lineart | null;
  walls: Uint8Array;
  frames: readonly Frame[];
}

/** A painting on its way to a file, where a worker can have it: its lineart is a PNG already. */
export type ToSave = Omit<SavedPainting, 'line'> & { line: { png: Blob; reading: Lineart['reading'] } | null };

const PLANES = 4;
/** The most the timelapse's pictures take in a file, in bytes. */
const FILM_BYTES = 30e6;

/** Every other picture goes until the rest fit. */
export function thinned(frames: readonly Frame[], most = FILM_BYTES): readonly Frame[] {
  return frames.length > 1 && frames.reduce((sum, f) => sum + f.picture.size, 0) > most ? thinned(frames.filter((_, i) => i % 2 === 0), most) : frames;
}

const filmName = (i: number) => `timelapse/${String(i).padStart(5, '0')}.jpg`;

export async function savePainting({ project, size, grid, state, line, walls, frames }: ToSave): Promise<Blob> {
  const film = thinned(frames);
  const parts = [{ name: 'sheet.gz', data: await packed(new Blob(state.planes)) }];
  if (line) {
    parts.push({ name: 'lineart.png', data: line.png });
    parts.push({ name: 'walls.gz', data: await packed(new Blob([new Uint8Array(walls)])) });
  }
  film.forEach((f, i) => parts.push({ name: filmName(i), data: f.picture }));
  const { step, wet, board } = state;
  return packProject('watercolor', { project, size: [size.width, size.height], ...grid, step, wet, board, reading: line?.reading ?? null, film: film.map((f) => f.step) }, parts);
}

/** Makes the file in a worker of its own: packing it takes a while, and the brush must not wait for it. */
export async function startSaver(): Promise<(painting: SavedPainting) => Promise<Blob>> {
  const worker = new Worker(new URL('./save.worker.ts', import.meta.url), { type: 'module' });
  const far = await callWorker<{ savePainting: typeof savePainting }>(worker, ['savePainting']);
  return async ({ line, ...rest }) => far.savePainting({ ...rest, line: line && { png: await line.picture.convertToBlob({ type: 'image/png' }), reading: line.reading } });
}

const whole = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const number = (v: unknown, most = 1e6): v is number => typeof v === 'number' && Math.abs(v) <= most;
const list = (v: unknown, length: number, each: (v: unknown) => boolean) => Array.isArray(v) && v.length === length && v.every(each);
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
/** Stops at the first thing in a file that is not as it should be. */
function must(ok: unknown): asserts ok {
  if (!ok) throw new Error('not a painting of ours');
}

function runFrom(v: unknown): Run {
  must(object(v) && list(v.at, 2, (n) => number(n)) && list(v.spring, 2, (n) => number(n)) && list(v.ink, 7, (n) => number(n)));
  must((['depth', 'feed', 'volume', 'pace', 'sway'] as const).every((key) => number(v[key]) && (v[key] as number) >= 0));
  const { at, spring, depth, feed, volume, ink, pace, sway } = v as unknown as Run;
  return { at, spring, depth, feed, volume, ink, pace, sway };
}

function boardFrom(v: unknown): Board {
  must(object(v) && list(v.tilt, 2, (n) => number(n)) && Math.hypot(...(v.tilt as [number, number])) <= STEEPEST + 1e-6 && Array.isArray(v.runs) && v.runs.length <= 12);
  return { tilt: v.tilt as [number, number], drying: false, runs: (v.runs as unknown[]).map(runFrom) };
}

/** Whether a half float is a number, not endless or broken. */
const isNumber = (half: number) => (half & 0x7c00) !== 0x7c00;

/** The painting in a file. `maxSide` is the graphics card's; a painting it cannot hold counts as too large. */
export async function openPainting(file: Blob, maxSide: number): Promise<{ ok: true; painting: SavedPainting } | (Opened & { ok: false }) | { ok: false; reason: 'large' }> {
  const opened = await openProject(file, 'watercolor');
  if (!opened.ok) return opened;
  const { json: o, parts } = opened;
  try {
    must(list(o.size, 2, (n) => whole(n, 1, 4096)) && list(o.cells, 2, (n) => whole(n, 1, 2048)) && object(o.project));
    const [[width, height], cells] = [o.size, o.cells] as [number, number][];
    must(width * height <= 16_000_000 && number(o.scale) && o.scale >= 0.25 && o.scale <= 4 && whole(o.step, 0, 2 ** 31) && typeof o.wet === 'boolean');
    if (Math.max(width, height) > maxSide) return { ok: false, reason: 'large' };
    const count = cells[0] * cells[1];
    const sheet = new Uint16Array((await unpacked(part(parts, 'sheet.gz'), PLANES * 8 * count)).buffer);
    must(sheet.every(isNumber));
    const planes = Array.from({ length: PLANES }, (_, i) => sheet.slice(4 * count * i, 4 * count * (i + 1)));
    const board = boardFrom(o.board);

    let [line, walls]: [Lineart | null, Uint8Array] = [null, new Uint8Array(count)];
    if (o.reading !== null) {
      must(o.reading === 'alpha' || o.reading === 'luminance');
      walls = await unpacked(part(parts, 'walls.gz'), count);
      const image = await createImageBitmap(part(parts, 'lineart.png'));
      must(image.width === width && image.height === height);
      const picture = new OffscreenCanvas(width, height);
      picture.getContext('2d', { willReadFrequently: true })!.drawImage(image, 0, 0);
      image.close();
      line = { picture, width, height, reading: o.reading, reduced: false };
    }

    must(Array.isArray(o.film) && o.film.length <= 1e5 && o.film.every((n, i, all) => whole(n, i ? all[i - 1] : 0, 2 ** 31)));
    const frames = (o.film as number[]).map((step, i) => ({ step, picture: part(parts, filmName(i)).slice(0, undefined, 'image/jpeg') }));
    const state = { planes, step: o.step, board, wet: o.wet };
    return { ok: true, painting: { project: projectFrom(o.project, defaultProject()), size: { width, height }, grid: { cells, scale: o.scale }, state, line, walls, frames } };
  } catch {
    return { ok: false, reason: 'broken' };
  }
}

function part(parts: Map<string, Blob>, name: string): Blob {
  const found = parts.get(name);
  must(found);
  return found;
}
