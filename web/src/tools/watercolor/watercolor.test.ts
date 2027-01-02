import { expect, test } from 'vitest';
import type { PigmentKey, StrokeEvent } from '../../core/contract';
import exampleJson from '../../../../contract/watercolor/example.project.json';
import { lineartSize, readingOf, trouble } from './lineart';
import { linkJson, projectFromLink } from './link';
import { createPainting } from './painting';
import { defaultProject, filled, keepingUsed } from './project';
import type { Simulation } from './sim/simulation';
import { besideLine, dabsAlong } from './strokes';
import { washColor } from './swatch';
import { createTimelapse, frameSize, spread } from './timelapse';
import { createUndo, strokesWithin } from './undo';

// ---------- links ----------

test('a link gives back the project it was made from', () => {
  const p = { ...defaultProject(), paper: 'rough' as const, leak: 0.4, seed: 9 };
  expect(projectFromLink(linkJson(p), defaultProject())).toEqual(p);
});

test('the contract\'s example opens, with its palette filled up to four', () => {
  const p = projectFromLink(JSON.stringify(exampleJson), defaultProject())!;
  expect(p.palette).toEqual(filled(exampleJson.palette as PigmentKey[], defaultProject().palette));
  expect(p.palette.length).toBe(4);
  expect(p.brush).toBe(exampleJson.brush);
});

test('a link\'s bad fields keep what is in use, and other tools\' links are refused', () => {
  const base = defaultProject();
  const bad = { version: 1, tool: 'watercolor', palette: ['ultramarine', 'ultramarine'], paper: 'silk', leak: 2, brush: '1', seed: -1 };
  expect(projectFromLink(JSON.stringify(bad), base)).toEqual(base);
  expect(projectFromLink(JSON.stringify({ version: 1, tool: 'cel' }), base)).toBeNull();
  expect(projectFromLink('not json', base)).toBeNull();
});

test('a palette is filled without repeating, and used pigments stay where they are', () => {
  expect(filled(['burntSienna'], defaultProject().palette)).toEqual(['burntSienna', 'ultramarine', 'quinacridoneRose', 'hansaYellow']);
  const now = defaultProject();
  const next = { ...now, leak: 1, palette: [...now.palette].reverse() };
  expect(keepingUsed(next, now, [false, false, false, false])).toEqual(next);
  expect(keepingUsed(next, now, [true, false, false, false])).toEqual({ ...next, palette: now.palette });
});

test('a pigment\'s swatch is paler where it is thin', () => {
  const [thick, thin] = [1, 0.2].map((x) => washColor('ultramarine', x).match(/\d+/g)!.map(Number));
  expect(thick.every((v, c) => v < thin[c])).toBe(true);
  expect(thick[2]).toBeGreaterThan(thick[0]);
});

// ---------- strokes ----------

test('a drag leaves dabs a quarter of the radius apart and waits for the rest', () => {
  expect(dabsAlong([0, 0], [7, 0], 8)).toEqual([[2, 0], [4, 0], [6, 0]]);
  expect(dabsAlong([0, 0], [1, 0], 8)).toEqual([]);
  expect(dabsAlong([5, 5], [5, 5], 8)).toEqual([]);
});

test('a click on a line goes to the nearest place that can be painted', () => {
  const walls = new Uint8Array(10 * 10);
  for (let y = 0; y < 10; y++) walls.fill(255, y * 10 + 4, y * 10 + 7); // a line over x = 4, 5 and 6
  const cells: [number, number] = [10, 10];
  expect(besideLine([2.2, 5.5], walls, cells, 4)).toEqual([2.2, 5.5]);
  expect(besideLine([4.6, 5.5], walls, cells, 4)).toEqual([3.5, 5.5]);
  expect(besideLine([6.4, 5.5], walls, cells, 4)).toEqual([7.5, 5.5]);
  expect(besideLine([5.5, 5.5], walls, cells, 1)).toEqual([5.5, 5.5]); // nothing within reach
});

// ---------- lineart ----------

test('linearts keep their size up to what can be painted; tiny ones are refused', () => {
  expect(lineartSize({ width: 1600, height: 1200 }, 8192)).toEqual({ width: 1600, height: 1200, reduced: false });
  expect(lineartSize({ width: 6000, height: 400 }, 8192)).toEqual({ width: 4096, height: 273, reduced: true });
  expect(lineartSize({ width: 1600, height: 1200 }, 1024)?.width).toBe(1024);
  expect(lineartSize({ width: 1, height: 1 }, 8192)).toBeNull();
  const big = lineartSize({ width: 4096, height: 4096 }, 8192)!;
  expect(big.width * big.height).toBeLessThanOrEqual(16_000_000);
});

test('a line is read by alpha only where the picture is see-through', () => {
  const picture = (clear: number) => Uint8ClampedArray.from({ length: 4000 }, (_, i) => (i % 4 === 3 && i / 4 < clear ? 0 : 255));
  expect(readingOf(picture(500))).toBe('alpha');
  expect(readingOf(picture(0))).toBe('luminance');
  expect(readingOf(picture(5))).toBe('luminance'); // a few stray pixels
});

test('the page speaks up when there is nowhere to paint, or no line', () => {
  const ok = (walls: number) => ({ ok: true, version: 1, walls }) as const;
  expect(trouble(ok(99), new Uint8Array(100).fill(255), 0)).toBe('dark');
  expect(trouble(ok(0), new Uint8Array(100), 0)).toBe('noLines');
  expect(trouble(ok(0), new Uint8Array(100), 1)).toBe('allLeaks'); // thin lines hold nothing at 100%
  expect(trouble(ok(0), new Uint8Array(100).fill(80, 0, 9), 1)).toBeNull(); // a leaky line still holds some
});

// ---------- undo ----------

test('undo keeps as many strokes as fit in its budget, and frees the rest', () => {
  expect(strokesWithin(512e6, 8.4e6)).toBe(20);
  expect(strokesWithin(160e6, 33.5e6)).toBe(4);
  expect(strokesWithin(1, 33.5e6)).toBe(1);
  const freed: string[] = [];
  const undo = createUndo<number, string>(2, (k) => void freed.push(k));
  expect(['a', 'b'].map((kept) => undo.push({ kind: 'stroke', kept }))).toEqual([false, false]);
  undo.push({ kind: 'settings', before: 1, after: 2 });
  expect(undo.push({ kind: 'stroke', kept: 'c' })).toBe(true);
  expect(freed).toEqual(['a']);
  expect(undo.undo(() => 'c later')).toEqual({ kind: 'stroke', kept: 'c' });
  expect(undo.undo(() => 'never')).toEqual({ kind: 'settings', before: 1, after: 2 });
  expect(undo.redo(() => 'never')).toEqual({ kind: 'settings', before: 1, after: 2 });
  expect(undo.redo(() => 'c again')).toEqual({ kind: 'stroke', kept: 'c later' });
  undo.undo(() => 'c once more');
  undo.push({ kind: 'stroke', kept: 'd' }); // what was undone is gone for good
  expect(freed).toEqual(['a', 'c once more']);
  undo.clear();
  expect(freed.sort()).toEqual(['a', 'b', 'c once more', 'd']);
});

// ---------- the painting ----------

/** A simulation that only remembers how much was painted and when it dries. */
function pretend() {
  const state = { paint: 0, steps: 0, dryAt: 100 };
  const live = new Set<object>();
  const sim = {
    start: () => void Object.assign(state, { paint: 0, steps: 0 }),
    clear: () => void (state.paint = 0),
    setPaper() {}, setPalette() {},
    dab: (events: StrokeEvent[]) => void (state.paint += events.length),
    step: (n: number) => void (state.steps += n),
    wet: () => state.steps < state.dryAt,
    snapshot: () => { const s = { paint: state.paint, textures: [] }; live.add(s); return s; },
    restore: (s: { paint: number }) => void (state.paint = s.paint),
    release: (s: object) => void live.delete(s),
  } as unknown as Simulation;
  return { sim, state, live };
}
const blob = (size: number) => ({ size }) as Blob;
const drop = (x: number, slot = 0) => ({ kind: 'drop' as const, at: [x, 5] as [number, number], radius: 3, slot, amount: 1 });
const grid = { cells: [40, 30] as [number, number], scale: 1 };

test('a painting records its dabs, and undo takes them out again', () => {
  const { sim, state, live } = pretend();
  const p = createPainting(sim, grid, defaultProject(), 1e9, createTimelapse(10, 1e9));
  p.begin();
  p.dab([drop(1)]);
  p.advance(30);
  p.begin();
  p.dab([drop(2, 2), drop(3, 2)]);
  expect([p.begun, p.used, state.paint]).toEqual([true, [true, false, true, false], 3]);
  expect(p.recording()!.events.map((e) => [e.step, e.slot])).toEqual([[0, 0], [1, 2], [1, 2]]);
  p.advance(30);
  p.undo();
  expect([state.paint, p.recording()!.events.length, p.step]).toEqual([1, 1, 1]);
  p.redo();
  expect([state.paint, p.recording()!.events.length]).toEqual([3, 3]);
  p.free();
  expect(live.size).toBe(0);
});

test('a stroke that was called off leaves nothing to undo or redo', () => {
  const { sim, state, live } = pretend();
  const p = createPainting(sim, grid, defaultProject(), 1e9, createTimelapse(10, 1e9));
  p.begin();
  p.dab([drop(1)]);
  p.cancel();
  expect([state.paint, p.begun, p.canUndo, p.canRedo, live.size]).toEqual([0, false, false, false, 0]);
});

test('the clock stops when the paper is dry, and starts with the next dab', () => {
  const { sim, state } = pretend();
  const p = createPainting(sim, grid, defaultProject(), 1e9, createTimelapse(10, 1e9));
  expect(p.advance(16)).toBe(false);
  p.begin();
  p.dab([drop(1)]);
  for (let i = 0; i < 400; i++) p.advance(17);
  expect(p.wet).toBe(false);
  const stopped = state.steps;
  p.advance(1000);
  expect(state.steps).toBe(stopped);
  p.dab([drop(2)]);
  expect(p.advance(5000)).toBe(true);
  expect(state.steps - stopped).toBeLessThanOrEqual(3); // a long pause is not made up for at once
});

test('settings and a washed sheet can be undone', () => {
  const { sim, state } = pretend();
  const first = defaultProject();
  const p = createPainting(sim, grid, first, 1e9, createTimelapse(10, 1e9));
  p.begin();
  p.dab([drop(1)]);
  const rough = { ...first, paper: 'rough' as const };
  p.show(rough);
  p.settle(first, rough);
  p.wash();
  expect([p.begun, state.paint]).toEqual([false, 0]);
  p.undo();
  expect([p.begun, state.paint]).toEqual([true, 1]);
  expect(p.undo()).toEqual(first);
  expect(p.redo()).toEqual(rough);
});

test('a painting the graphics card lost is painted again from its strokes', async () => {
  const { sim, state } = pretend();
  const p = createPainting(sim, grid, defaultProject(), 1e9, createTimelapse(10, 1e9));
  for (let i = 0; i < 40; i++) {
    p.begin();
    p.dab([drop(i)]);
    p.advance(17);
    p.advance(17);
  }
  const [paint, steps] = [state.paint, p.step];
  const seen: number[] = [];
  await p.repaint(async (done) => void seen.push(done));
  expect([state.paint, state.steps, p.canUndo]).toEqual([paint, steps, false]);
  expect(seen.at(-1)).toBe(steps);
});

test('undo and redo bring the timelapse along, over a cleared paper too', () => {
  const { sim } = pretend();
  const lapse = createTimelapse(1, 1e9);
  const p = createPainting(sim, grid, defaultProject(), 1e9, lapse);
  const paint = (x: number) => {
    p.begin();
    p.dab([drop(x)]);
    for (let i = 0; i < 5; i++) if (p.advance(17) && lapse.due(p.step)) lapse.add(p.step, blob(1));
  };
  const steps = () => lapse.frames.map((f) => f.step);
  paint(1);
  const one = steps();
  paint(2);
  const two = steps();
  expect(two.length).toBeGreaterThan(one.length);
  p.undo();
  expect(steps()).toEqual(one);
  p.redo();
  expect(steps()).toEqual(two);
  p.wash();
  expect(steps()).toEqual([]);
  p.undo();
  expect(steps()).toEqual(two);
});

// ---------- timelapse ----------

test('the timelapse takes a picture every few steps, and thins out when its budget is full', () => {
  const lapse = createTimelapse(10, 1000);
  const taken = [];
  for (let step = 0; step < 400; step++) if (lapse.due(step)) { taken.push(step); lapse.add(step, blob(100)); }
  expect(taken.slice(0, 5)).toEqual([0, 10, 20, 30, 40]);
  expect(lapse.frames.length).toBeLessThanOrEqual(10);
  const gaps = lapse.frames.slice(1).map((f, i) => f.step - lapse.frames[i].step);
  expect(lapse.frames[0].step).toBe(0);
  expect(new Set(gaps).size).toBe(1); // still evenly spaced
  expect(lapse.frames.at(-1)!.step).toBeGreaterThan(300);
});

test('a timelapse goes back to earlier pictures, also with one still on its way', () => {
  const lapse = createTimelapse(10, 1e9);
  for (const step of [0, 10, 20]) { lapse.due(step); lapse.add(step, blob(1)); }
  lapse.due(30);
  lapse.show(lapse.frames.slice(0, 2));
  lapse.add(30, blob(1));
  expect(lapse.frames.map((f) => f.step)).toEqual([0, 10]);
  expect(lapse.due(20)).toBe(true);
});

test('a timelapse lasts as long as asked, whatever was painted', () => {
  for (const [count, seconds] of [[5, 10], [600, 10], [5000, 120]] as const) {
    const { frames, frameTimes, durationUs } = spread(count, seconds);
    expect(durationUs).toBe(seconds * 1e6);
    expect([frames[0], frames.at(-1)]).toEqual([0, count - 1]);
    expect(frames.length).toBeLessThanOrEqual(seconds * 30);
    expect(frameTimes.every((v, i) => i === 0 || v > frameTimes[i - 1])).toBe(true);
    expect(durationUs - frameTimes.at(-1)!).toBeGreaterThan(1e6); // the painting rests at the end
  }
  expect(spread(1, 10)).toEqual({ frames: [0], frameTimes: [0], durationUs: 1e7 });
});

test('timelapse pictures are small and even', () => {
  expect(frameSize({ width: 1600, height: 1200 })).toEqual({ width: 720, height: 540 });
  expect(frameSize({ width: 1200, height: 3000 })).toEqual({ width: 512, height: 1280 });
  expect(frameSize({ width: 101, height: 77 })).toEqual({ width: 102, height: 78 });
});
