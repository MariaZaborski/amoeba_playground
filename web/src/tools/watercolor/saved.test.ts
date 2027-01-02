import { expect, test } from 'vitest';
import { packProject, packed, openProject } from '../../core/project-file';
import { defaultProject } from './project';
import { openPainting, savePainting, thinned, type SavedPainting, type ToSave } from './saved';

const run = { at: [3, 4] as [number, number], spring: [3, 1] as [number, number], depth: 0.4, feed: 30, volume: 80, ink: [1, 1, 1, 0.1, 0.1, 0.1, 0.5] as SavedPainting['state']['board']['runs'][number]['ink'], pace: 1, sway: 2 };
const painting = (): ToSave => ({
  project: { ...defaultProject(), mix: { ultramarine: 2, burntSienna: 1 }, tilt: [0, 40] },
  size: { width: 300, height: 400 },
  grid: { cells: [6, 8], scale: 0.25 },
  state: { planes: [0, 1, 2, 3].map((p) => Uint16Array.from({ length: 4 * 48 }, (_, i) => p * 1000 + i)), step: 77, wet: true, board: { tilt: [0, 40], drying: false, runs: [run] } },
  line: null,
  walls: new Uint8Array(48),
  frames: [0, 10, 20].map((step) => ({ step, picture: new Blob([`picture ${step}`]) })),
});
/** The same file with some of its fields changed. */
async function changed(fields: object, sheet?: Uint16Array<ArrayBuffer>) {
  const opened = await openProject(await savePainting(painting()), 'watercolor');
  if (!opened.ok) throw new Error(opened.reason);
  const parts = [...opened.parts].filter(([name]) => name !== 'project.json').map(([name, data]) => ({ name, data }));
  if (sheet) parts[0].data = await packed(new Blob([sheet]));
  return packProject('watercolor', { ...opened.json, ...fields }, parts);
}
const reason = async (file: Blob, maxSide = 8192) => {
  const opened = await openPainting(file, maxSide);
  return opened.ok ? 'fine' : opened.reason;
};

test('a painting comes back from its file as it was, still wet, runs and all', async () => {
  const was = painting();
  const opened = await openPainting(await savePainting(was), 8192);
  if (!opened.ok) throw new Error(opened.reason);
  const { frames, ...rest } = opened.painting;
  const { frames: before, ...expected } = was;
  expect(rest).toEqual(expected);
  expect(frames.map((f) => f.step)).toEqual(before.map((f) => f.step));
  expect(await frames[1].picture.text()).toBe('picture 10');
});

test('a file that does not add up is refused', async () => {
  expect(await reason(await changed({}))).toBe('fine');
  const wrong: object[] = [
    { cells: [6, 9] }, { cells: [6.5, 8] }, { cells: [1e6, 8] }, { size: [300] }, { size: [0, 400] }, { scale: null }, { scale: 9 }, { step: -1 }, { wet: 'yes' }, { film: [0, 10, 20, 30] },
    { film: [0, 20, 10] }, { board: null }, { board: { tilt: [90, 0], runs: [] } }, { board: { tilt: [0, 0], runs: Array(13).fill(run) } }, { board: { tilt: [0, 0], runs: [{ ...run, volume: null }] } }, { reading: 'alpha' }, { project: 3 },
  ];
  for (const fields of wrong) expect(await reason(await changed(fields)), JSON.stringify(fields)).toBe('broken');
  for (const bad of [0x7c00, 0xfc00, 0x7e00]) expect(await reason(await changed({}, new Uint16Array(16 * 48).fill(bad, 100, 101)))).toBe('broken'); // endless, or no number
  expect(await reason(await changed({}), 256)).toBe('large');
});

test('settings a file has out of range fall back to the usual ones', async () => {
  const opened = await openPainting(await changed({ project: { ...defaultProject(), paper: 'silk', water: 0.9 } }), 8192);
  expect(opened.ok && opened.painting.project).toEqual({ ...defaultProject(), water: 0.9 });
});

test('a long timelapse is thinned out evenly to fit', () => {
  const frames = Array.from({ length: 100 }, (_, step) => ({ step, picture: { size: 10 } as Blob }));
  expect(thinned(frames, 1000).length).toBe(100);
  expect(thinned(frames, 300).map((f) => f.step)).toEqual(Array.from({ length: 25 }, (_, i) => 4 * i));
});
