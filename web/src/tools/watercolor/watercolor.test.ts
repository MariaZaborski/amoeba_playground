import { expect, test } from 'vitest';
import type { PigmentKey, WaterDab, WaterEvent } from '../../core/contract';
import exampleJson from '../../../../contract/watercolor/example.project.json';
import { fitted, lineartSize, readingOf, trouble } from './lineart';
import { linkJson, projectFromLink } from './link';
import { createPainting } from './painting';
import { defaultProject, sameMix, tiltWithin, withPart } from './project';
import type { Trace } from './sim/runs';
import type { Simulation } from './sim/simulation';
import { besideLine, dabsAlong, handOf } from './strokes';
import { washColor } from './swatch';
import { createTimelapse, frameSize, spread } from './timelapse';
import { createUndo, strokesWithin } from './undo';

// ---------- links ----------

test('a link gives back the project it was made from', () => {
  const p = { ...defaultProject(), mix: { ultramarine: 2, burntSienna: 1 }, wells: [null, { hansaYellow: 1 }, null], tilt: [-20, 40] as [number, number], paper: 'rough' as const, leak: 0.4, seed: 9 };
  expect(projectFromLink(linkJson(p), defaultProject())).toEqual(p);
});

test('the contract\'s example opens', () => {
  const { version: _v, tool: _t, ...project } = exampleJson;
  expect(projectFromLink(JSON.stringify(exampleJson), defaultProject())).toEqual(project);
});

test('a link of the first release opens, with its first pigment in the brush', () => {
  const old = { version: 1, tool: 'watercolor', palette: ['burntSienna', 'phthaloBlue'], paper: 'smooth', leak: 0.2, brush: 0.1, seed: 5 };
  expect(projectFromLink(JSON.stringify(old), defaultProject())).toEqual({ ...defaultProject(), mix: { burntSienna: 1 }, paper: 'smooth', leak: 0.2, brush: 0.1, seed: 5 });
});

test('a link\'s bad fields keep what is in use, and other tools\' links are refused', () => {
  const base = defaultProject();
  const bad = { version: 1, tool: 'watercolor', mix: { ultramarine: 9 }, wells: [null, { gold: 1 }, null], tilt: [70, 70], turn: 9, water: 2, paper: 'silk', leak: 2, brush: '1', seed: -1 };
  expect(projectFromLink(JSON.stringify(bad), base)).toEqual(base);
  for (const mix of [{}, [], null, { ultramarine: 0.5 }, { ultramarine: -1, burntSienna: 3 }, { constructor: 1 }]) expect(projectFromLink(JSON.stringify({ ...bad, mix }), base)!.mix).toEqual(base.mix);
  expect(projectFromLink(JSON.stringify({ version: 1, tool: 'cel' }), base)).toBeNull();
  expect(projectFromLink('not json', base)).toBeNull();
});

// ---------- mixing and the board ----------

test('each tap adds a part, up to eight', () => {
  let mix = withPart({ ultramarine: 1 }, 'burntSienna');
  expect(mix).toEqual({ ultramarine: 1, burntSienna: 1 });
  for (let i = 0; i < 20; i++) mix = withPart(mix, 'ultramarine');
  expect(mix).toEqual({ ultramarine: 7, burntSienna: 1 });
  expect(sameMix(mix, { burntSienna: 1, ultramarine: 7 })).toBe(true);
  expect(sameMix(mix, { ultramarine: 7 })).toBe(false);
});

test('the board stops at its steepest, whichever way it leans', () => {
  expect(tiltWithin([10.4, -20.6])).toEqual([10, -20]);
  expect(Math.hypot(...tiltWithin([300, 400]))).toBeLessThanOrEqual(80);
  expect(Math.hypot(...tiltWithin([300, 400]))).toBeGreaterThan(78);
  expect(tiltWithin([0, 0])).toEqual([0, 0]);
});

test('a mix\'s swatch is paler where it is thin, and lies between its pigments', () => {
  const color = (mix: Partial<Record<PigmentKey, number>>, amount: number) => washColor(mix, amount).match(/\d+/g)!.map(Number);
  const [thick, thin] = [1, 0.2].map((x) => color({ ultramarine: 1 }, x));
  expect(thick.every((v, c) => v < thin[c])).toBe(true);
  expect(thick[2]).toBeGreaterThan(thick[0]);
  const green = color({ hansaYellow: 2, phthaloBlue: 1 }, 0.6);
  expect(green[1]).toBeGreaterThan(Math.max(green[0], green[2]));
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

test('a pen sets the brush\'s size, lean and turn, as far as it knows them', () => {
  const pen = (over: object) => handOf({ pointerType: 'pen', pressure: 0.5, tiltX: 0, tiltY: 0, ...over });
  expect(handOf({ pointerType: 'touch', pressure: 1, tiltX: 0, tiltY: 0 })).toEqual({ size: 1 });
  expect(pen({}).lean).toBeUndefined();
  expect(pen({ pressure: 0.1 }).size).toBeLessThan(pen({ pressure: 0.6 }).size);
  expect(pen({ pressure: 1 }).size).toBe(1);
  const right = pen({ tiltX: 30 });
  expect([right.lean, right.turn]).toEqual([expect.closeTo(0.5), expect.closeTo(0)]);
  expect(pen({ tiltY: 40 }).turn).toBeCloseTo(Math.PI / 2);
  expect(pen({ tiltX: -30 }).turn! % Math.PI).toBeCloseTo(0); // the oval is the same the other way round
  expect(pen({ altitudeAngle: 0.3, azimuthAngle: 1 })).toMatchObject({ lean: 1, turn: 1 });
});

// ---------- lineart ----------

test('a lineart placed on a sheet is as large as fits, in the middle', () => {
  expect(fitted({ width: 2000, height: 2000 }, { width: 3000, height: 4000 })).toEqual({ x: 0, y: 500, width: 3000, height: 3000 });
  expect(fitted({ width: 4000, height: 1000 }, { width: 2000, height: 2000 })).toEqual({ x: 0, y: 750, width: 2000, height: 500 });
});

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

const CELLS: [number, number] = [40, 30];
/** A simulation that only remembers how much was painted and when it dries. Its state is that number. */
function pretend() {
  const state = { paint: 0, steps: 0, dryAt: 100, tilt: [0, 0], drying: 0, runs: 0, deep: false };
  const live = new Set<object>();
  const snapshot = (paint: number) => { const s = { paint, textures: [] }; live.add(s); return s; };
  const sim = {
    start: () => void Object.assign(state, { paint: 0, steps: 0 }),
    clear: () => void (state.paint = 0),
    setPaper() {},
    dab: (dabs: WaterDab[]) => void (state.paint += dabs.length),
    step: ({ tilt, drying }: { tilt: number[]; drying: boolean }, runs: Trace[]) => void Object.assign(state, { steps: state.steps + 1, tilt, runs: runs.length, drying: state.drying + Number(drying) }),
    wet: () => state.steps < state.dryAt,
    look: () => {
      const wet = state.steps < state.dryAt ? 1 : 0;
      // Deep water over the upper half, where a run can break away.
      const level = Float32Array.from({ length: 4 * 10 * 8 }, (_, i) => (i < 160 && i % 4 < 2 ? (i % 4 ? wet : state.deep ? 2 : 0.1) : 0));
      return { size: [10, 8], level, k: new Float32Array(320), b: new Float32Array(320) };
    },
    snapshot: () => snapshot(state.paint),
    restore: (s: { paint: number }) => void (state.paint = s.paint),
    release: (s: object) => void live.delete(s),
    pack: async (s: { paint: number }) => [Uint16Array.of(s.paint)],
    unpack: ([plane]: Uint16Array[]) => snapshot(plane[0]),
  } as unknown as Simulation;
  return { sim, state, live };
}
const blob = (size: number) => ({ size }) as Blob;
const dab = (x: number): WaterDab => ({ kind: 'brush', at: [x, 5], radius: 3, lean: 0, turn: 0, water: 0.5, pigment: 0.5, mix: { ultramarine: 1 } });
const sheet = { paper: 'medium' as 'medium' | 'rough', seed: 1 };
const painting = (sim: Simulation, lapse = createTimelapse(10, 1e9)) => createPainting(sim, { cells: CELLS, scale: 1 }, sheet, 1e9, lapse);
const kinds = (events: WaterEvent[]) => events.map((e) => [e.step, e.kind]);

test('a painting records what is done to it, and undo takes it out again', () => {
  const { sim, state, live } = pretend();
  const p = painting(sim);
  p.begin();
  p.dab([dab(1)]);
  p.advance(30); // three steps
  p.begin();
  p.dab([dab(2), dab(3)]);
  expect([p.begun, state.paint]).toEqual([true, 3]);
  expect(kinds(p.recording()!.events)).toEqual([[0, 'brush'], [3, 'brush'], [3, 'brush']]);
  p.advance(30);
  p.undo();
  expect([state.paint, p.recording()!.events.length, p.step]).toEqual([1, 1, 3]);
  p.redo();
  expect([state.paint, p.recording()!.events.length]).toEqual([3, 3]);
  p.free();
  expect(live.size).toBe(0);
});

test('a stroke that was called off leaves nothing to undo or redo', () => {
  const { sim, state, live } = pretend();
  const p = painting(sim);
  p.begin();
  p.dab([dab(1)]);
  p.cancel();
  expect([state.paint, p.begun, p.canUndo, p.canRedo, live.size]).toEqual([0, false, false, false, 0]);
});

test('a brush held still goes on painting, at the pace of the clock', () => {
  const { sim, state } = pretend();
  const p = painting(sim);
  p.begin();
  p.dab([dab(1)]);
  p.hold(dab(1));
  for (let i = 0; i < 10; i++) p.advance(20); // 24 steps
  expect(state.paint).toBe(3);
  p.hold(null);
  for (let i = 0; i < 10; i++) p.advance(20);
  expect(state.paint).toBe(3);
});

test('tilt and dryer are recorded, once for each step, and work on the next one', () => {
  const { sim, state } = pretend();
  const p = painting(sim);
  for (const y of [10, 20, 30]) p.tilt([0, y]);
  p.tilt([0, 30]);
  expect(p.begun).toBe(false); // the sheet is still clean
  p.dab([dab(1)]);
  p.advance(9);
  p.dry(true);
  p.dry(true);
  p.advance(9);
  p.dry(false);
  expect(kinds(p.recording()!.events)).toEqual([[0, 'tilt'], [0, 'brush'], [1, 'dryer'], [2, 'dryer']]);
  expect([state.tilt, state.drying]).toEqual([[0, 30], 1]);
});

test('deep water on a tilted board lets runs go, and they are recorded', () => {
  const { sim, state } = pretend();
  state.deep = true;
  const p = painting(sim);
  p.dab([dab(1)]);
  for (let i = 0; i < 20; i++) p.advance(17);
  expect(state.runs).toBe(0);
  p.tilt([0, 50]);
  for (let i = 0; i < 20; i++) p.advance(17);
  expect(state.runs).toBeGreaterThan(0);
  expect(p.recording()!.events.some((e) => e.kind === 'run')).toBe(true);
});

test('undo brings back the runs that were moving, on the board as it is now', () => {
  const { sim, state } = pretend();
  state.deep = true;
  const p = painting(sim);
  p.tilt([0, 50]);
  p.dab([dab(1)]);
  for (let i = 0; i < 15; i++) p.advance(17);
  const runs = state.runs;
  expect(runs).toBeGreaterThan(0);
  state.deep = false;
  p.begin();
  p.dab([dab(2)]);
  for (let i = 0; i < 200; i++) p.advance(34);
  expect(state.runs).toBe(0);
  p.tilt([30, 0]);
  p.undo();
  state.steps = 0; // wet again
  p.advance(9);
  expect([state.runs, state.tilt]).toEqual([runs, [30, 0]]);
  expect(p.recording()!.events.at(-1)).toMatchObject({ kind: 'tilt', tilt: [30, 0] });
});

test('the clock stops when the paper is dry, and starts with the next dab', () => {
  const { sim, state } = pretend();
  const p = painting(sim);
  expect(p.advance(16)).toBe(false);
  p.begin();
  p.dab([dab(1)]);
  for (let i = 0; i < 400; i++) p.advance(17);
  expect(p.wet).toBe(false);
  const stopped = state.steps;
  p.advance(1000);
  expect(state.steps).toBe(stopped);
  p.dab([dab(2)]);
  expect(p.advance(5000)).toBe(true);
  expect(state.steps - stopped).toBeLessThanOrEqual(5); // a long pause is not made up for at once
});

test('settings and a washed sheet can be undone', () => {
  const { sim, state } = pretend();
  const p = painting(sim);
  p.tilt([0, 15]);
  p.begin();
  p.dab([dab(1)]);
  const rough = { ...sheet, paper: 'rough' as const };
  p.show(rough);
  p.settle(sheet, rough);
  p.wash();
  expect([p.begun, state.paint]).toEqual([false, 0]);
  expect(kinds(p.recording()!.events)).toEqual([[0, 'tilt']]); // the board did not move
  p.undo();
  expect([p.begun, state.paint]).toEqual([true, 1]);
  expect(p.undo()).toEqual(sheet);
  expect(p.redo()).toEqual(rough);
});

/** Forty strokes, a few steps apart. */
function strokes(p: ReturnType<typeof painting>, from = 0) {
  for (let i = from; i < from + 40; i++) {
    p.begin();
    p.dab([dab(i % 40)]);
    p.advance(17);
  }
}

test('a painting the graphics card lost is painted again from its strokes', async () => {
  const { sim, state } = pretend();
  const p = painting(sim);
  strokes(p);
  const [paint, steps] = [state.paint, p.step];
  await p.repaint(async () => {});
  expect([state.paint, state.steps, p.canUndo]).toEqual([paint, steps, false]);
});

test('painting again starts from the last state taken, unless that was undone', async () => {
  const { sim, state } = pretend();
  const p = painting(sim);
  strokes(p);
  await p.state();
  const taken = p.step;
  strokes(p, 40);
  await p.repaint(async () => {});
  expect([state.paint, state.steps]).toEqual([80, p.step - taken]);

  p.begin();
  p.dab([dab(1)]);
  await p.state();
  p.undo();
  await p.repaint(async () => {});
  expect([state.paint, state.steps]).toEqual([80, p.step]);
});

test('a painting opened from a state goes on from there', async () => {
  const { sim, state } = pretend();
  const first = painting(sim);
  first.tilt([0, 40]);
  strokes(first);
  const saved = (await first.state())!;
  const p = createPainting(sim, { cells: CELLS, scale: 1 }, sheet, 1e9, createTimelapse(10, 1e9), saved);
  expect([p.begun, p.wet, p.step, state.paint]).toEqual([true, true, first.step, 40]);
  p.begin();
  p.dab([dab(3)]);
  p.advance(17);
  expect([state.paint, state.tilt]).toEqual([41, [0, 40]]);
  expect(p.recording()).toBeNull(); // the strokes before are not known
  await p.repaint(async () => {});
  expect([state.paint, state.tilt]).toEqual([41, [0, 40]]);
  p.wash();
  expect(p.recording()).not.toBeNull();
});

test('undo and redo bring the timelapse along, over a cleared paper too', () => {
  const { sim } = pretend();
  const lapse = createTimelapse(1, 1e9);
  const p = painting(sim, lapse);
  const paint = (x: number) => {
    p.begin();
    p.dab([dab(x)]);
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
