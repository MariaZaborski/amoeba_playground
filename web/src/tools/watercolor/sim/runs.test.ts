import { expect, test } from 'vitest';
import type { WaterInk } from '../../../core/contract';
import { PARAMETERS } from './parameters';
import { chooseRun, moveRuns, startRun, type CoarseWater, type Run } from './runs';

const INK: WaterInk = [1, 0.5, 0.2, 0.1, 0.1, 0.1, 0.3];
const start = (at: [number, number], seed = 3) => startRun(PARAMETERS.runs, 1, { kind: 'run', at, depth: 0.7, ink: INK, seed });
const nowhere = () => 0;
/** Moves until every run is over, at most `steps` steps, and gives where the heads were. */
function follow(run: Run, tilt: [number, number], walls: (x: number, y: number) => number = nowhere, scale = 1, steps = 4000) {
  const way: [number, number][] = [run.at];
  let runs = [run];
  for (let i = 0; i < steps && runs.length; i++) {
    const moved = moveRuns(PARAMETERS.runs, scale, tilt, walls, [300 * scale, 400 * scale], runs);
    runs = moved.runs;
    for (const t of moved.traces) way.push(t.to);
  }
  return { way, left: runs.length };
}

test('a run goes downhill, whichever way that is, and comes to an end', () => {
  for (const [tilt, axis, sign] of [[[0, 50], 1, 1], [[0, -50], 1, -1], [[50, 0], 0, 1], [[-50, 0], 0, -1]] as const) {
    const { way, left } = follow(start([150, 200]), [...tilt]);
    expect(left).toBe(0);
    expect(sign * (way.at(-1)![axis] - way[0][axis])).toBeGreaterThan(30);
  }
});

test('the same start gives the same way, another seed another one', () => {
  expect(follow(start([150, 50]), [0, 40]).way).toEqual(follow(start([150, 50]), [0, 40]).way);
  expect(follow(start([150, 50], 4), [0, 40]).way).not.toEqual(follow(start([150, 50]), [0, 40]).way);
});

test('a steeper board carries a run faster, and a flat one ends it', () => {
  const after = (degrees: number) => follow(start([150, 50]), [0, degrees], nowhere, 1, 60).way.at(-1)![1];
  expect(after(70)).toBeGreaterThan(after(25) + 5);
  expect(follow(start([150, 50]), [0, 0]).left).toBe(0);
});

test('no run enters a closed line; it ends there and leaves water', () => {
  const walls = (_x: number, y: number) => (y === 90 || y === 91 ? 1 : 0);
  const { way, left } = follow(start([150, 60]), [0, 60], walls);
  expect(left).toBe(0);
  expect(Math.max(...way.map(([, y]) => y))).toBeLessThan(90);
  expect(Math.max(...way.map(([, y]) => y))).toBeGreaterThan(85);
});

test('a leaking line lets a run through, with less water', () => {
  const walls = (_x: number, y: number) => (y === 90 ? 0.3 : 0);
  const reach = (w: typeof walls | typeof nowhere) => follow(start([150, 60]), [0, 60], w).way.at(-1)![1];
  expect(reach(walls)).toBeGreaterThan(92);
  expect(reach(walls)).toBeLessThan(reach(nowhere));
});

test('on a finer grid a run takes about the same way', () => {
  const one = follow(start([150, 50]), [0, 40]).way.at(-1)!;
  const two = follow(startRun(PARAMETERS.runs, 2, { kind: 'run', at: [300, 100], depth: 0.7, ink: INK, seed: 3 }), [0, 40], nowhere, 2).way.at(-1)!;
  expect(Math.hypot(two[0] / 2 - one[0], two[1] / 2 - one[1])).toBeLessThan(0.15 * Math.hypot(one[0] - 150, one[1] - 50));
});

test('two runs that meet go on as one', () => {
  const runs = [start([150, 50]), start([153, 50], 9)];
  const moved = moveRuns(PARAMETERS.runs, 1, [0, 40], nowhere, [300, 400], runs);
  expect(moved.runs.length).toBe(1);
  expect(moved.runs[0].volume).toBeGreaterThan(Math.max(...runs.map((r) => r.volume)));
});

// ---------- where one starts ----------

/** Water over the upper half of a sheet of 40 by 40 coarse cells. */
function puddle(depth: number): CoarseWater {
  const size: [number, number] = [40, 40];
  const level = new Float32Array(4 * 1600), k = new Float32Array(4 * 1600), b = new Float32Array(4 * 1600);
  for (let i = 0; i < 800; i++) {
    level.set([depth, 1, depth, 1], 4 * i);
    k.set([1, 0.5, 0.2, 0.1], 4 * i);
    b.set([0.1, 0.1, 0.3, 1], 4 * i);
  }
  return { size, level, k, b };
}
const chosen = (water: CoarseWater, tilt: [number, number], runs: Run[] = []) =>
  Array.from({ length: 40 }, (_, step) => chooseRun(PARAMETERS.runs, 4, 1, water, tilt, runs, 5, step)).filter((e) => e !== null);

test('runs start at the low edge of deep water, and carry its paint', () => {
  const found = chosen(puddle(0.9), [0, 50]);
  expect(found.length).toBeGreaterThan(5);
  for (const e of found) {
    expect(e.at[1]).toBeGreaterThan(65);
    expect(e.at[1]).toBeLessThan(80);
    expect(e.ink).toEqual([1, 0.5, 0.2, 0.1, 0.1, 0.1, 0.3].map((v) => expect.closeTo(v, 5)));
  }
});

test('none starts from shallow water, on a flat board, or when enough are on their way', () => {
  expect(chosen(puddle(0.1), [0, 50])).toEqual([]);
  expect(chosen(puddle(0.9), [0, 0])).toEqual([]);
  expect(chosen(puddle(0.9), [0, 50], Array.from({ length: PARAMETERS.runs.most }, (_, i) => start([i * 30, 20])))).toEqual([]);
});

// ---------- the Haskell model's ways ----------

interface RunFile { cells: [number, number]; scale: number; tilt: [number, number]; walls: [number, number, number, number, number][]; start: { at: [number, number]; depth: number; ink: WaterInk; seed: number } }
const files = import.meta.glob('../../../../../contract/watercolor/runs/*.json', { eager: true, import: 'default' });
const named = Object.keys(files).filter((path) => path.endsWith('.run.json'));

test.each(named)('%s goes the way the Haskell model went', (path) => {
  const { cells, scale, tilt, walls, start: from } = files[path] as RunFile;
  const { steps, way } = files[path.replace('.run.', '.result.')] as { steps: number; way: [number, number, number][] };
  const wallAt = (x: number, y: number) => walls.find(([wx, wy, w, h]) => x >= wx && y >= wy && x < wx + w && y < wy + h)?.[4] ?? 0;
  let runs = [startRun(PARAMETERS.runs, scale, { kind: 'run', ...from })];
  const went: number[][] = [];
  let taken = 0;
  for (; runs.length; taken++) {
    const moved = moveRuns(PARAMETERS.runs, scale, tilt, wallAt, cells, runs);
    runs = moved.runs;
    if (taken % 10 === 0) went.push([...moved.traces[0].to, moved.traces[0].radius]);
  }
  expect(taken).toBe(steps);
  expect(went.length).toBe(way.length);
  went.forEach((point, i) => point.forEach((v, c) => expect(v).toBeCloseTo(way[i][c], 3)));
});
