// Runs: drops that break away from deep water on a tilted board, and leave a film of paint on their way. Where one
// starts is chosen once, while painting, and recorded; from there its way follows from the recording alone. The
// Haskell model moves them alike (hs/src/Amoeba/Watercolor/Runs.hs), and contract/README.md says how, under "Runs".
import type { WaterBoardEvent, WaterInk, WaterParameters } from '../../../core/contract';
import { hash32, unit } from '../../../core/hash';

type RunParameters = WaterParameters['runs'];
type Point = [number, number];

/** A run on its way. Its lengths and its volume are in cells of a grid of scale 1. */
export interface Run {
  at: Point;
  /** Where it broke away, how deep the water still is there, and how far around it draws. */
  spring: Point;
  depth: number;
  feed: number;
  volume: number;
  ink: WaterInk;
  pace: number;
  sway: number;
}
/** What one step of a run does to the sheet, in cells of the painting's grid. */
export interface Trace {
  from: Point;
  to: Point;
  radius: number;
  /** The depth of water it leaves at once where it ends. */
  leaves: number;
  /** The share of the water it draws at its spring. */
  draws: number;
  spring: Point;
  feed: number;
  ink: WaterInk;
}
/** The water as the coarse cells hold it, four numbers each: level and share of wet cells; K and S for blue; S for red and green and the grain. */
export interface CoarseWater { size: Point; level: Float32Array; k: Float32Array; b: Float32Array }

const between = ([lo, hi]: [number, number], t: number) => lo + t * (hi - lo);
const wave = (t: number) => Math.sin(t) + 0.6 * Math.sin(2.3 * t + 1.1) + 0.4 * Math.sin(5.1 * t + 2);

/** The sine of a tilt in degrees, and which way is down. */
export function slopeOf([x, y]: Point): { sine: number; down: Point } {
  const angle = Math.hypot(x, y);
  return angle > 0 ? { sine: Math.sin((angle * Math.PI) / 180), down: [x / angle, y / angle] } : { sine: 0, down: [0, 0] };
}

export const radiusOf = (p: RunParameters, volume: number) => Math.min(p.widest, Math.sqrt(volume / p.round));

export function startRun(p: RunParameters, scale: number, e: WaterBoardEvent & { kind: 'run' }): Run {
  const random = (k: number) => unit(hash32(e.seed, k, 0, 0));
  const at: Point = [e.at[0] / scale, e.at[1] / scale];
  return { at, spring: at, depth: e.depth, feed: between(p.feed, random(0)), volume: between(p.volume, random(1)), ink: e.ink, pace: 0.7 + 0.6 * random(2), sway: 99 * random(3) };
}

/** How open the cells are on the straight way from one to another, the first one left out. As `seen` in seen.glsl. */
function passing(walls: (x: number, y: number) => number, [ax, ay]: Point, [bx, by]: Point): number {
  const [x0, y0, dx, dy] = [Math.floor(ax), Math.floor(ay), Math.floor(bx) - Math.floor(ax), Math.floor(by) - Math.floor(ay)];
  const far = Math.max(Math.abs(dx), Math.abs(dy));
  const along = (d: number, i: number) => Math.sign(d) * Math.floor((2 * Math.abs(d) * i + far) / (2 * far));
  let [x, y, least] = [x0, y0, 1];
  for (let i = 1; i <= far; i++) {
    const [nx, ny] = [x0 + along(dx, i), y0 + along(dy, i)];
    if (nx !== x && ny !== y) least = Math.min(least, 1 - Math.min(walls(nx, y), walls(x, ny)));
    [x, y] = [nx, ny];
    least = Math.min(least, 1 - walls(x, y));
  }
  return least;
}

/** One step of every run. `walls` gives a cell's wall, 0 to 1, and 0 outside the grid of `cells`. */
export function moveRuns(p: RunParameters, scale: number, tilt: Point, walls: (x: number, y: number) => number, cells: Point, before: Run[]): { runs: Run[]; traces: Trace[] } {
  const { sine, down } = slopeOf(tilt);
  const time = 1 / scale;
  const runs: Run[] = [];
  const traces: Trace[] = [];
  for (const run of joined(p, before)) {
    const gone = Math.hypot(run.at[0] - run.spring[0], run.at[1] - run.spring[1]);
    const feeding = run.depth > p.shallow && gone < p.farthest && run.volume < p.fullest;
    const drawn = feeding ? p.draw * time * run.depth : 0;
    const radius = radiusOf(p, run.volume);
    const go = time * Math.min(p.fastest, p.speed * sine * (radius / 9) ** 2 * run.pace * Math.max(0.12, 0.75 + 0.45 * wave(1.7 * run.sway + gone / 21)));
    const side = 0.2 * go * wave(run.sway + gone / 28);
    let to: Point = [run.at[0] + down[0] * go - down[1] * side, run.at[1] + down[1] * go + down[0] * side];
    const grid = ([x, y]: Point): Point => [x * scale, y * scale];
    const open = passing(walls, grid(run.at), grid(to));
    if (open === 0) to = run.at;
    const volume = (run.volume + p.yield * run.feed ** 2 * drawn - 1.15 * p.film * radius * go - 0.015 * time) * open;
    const off = grid(to).some((v, i) => v < -radius * scale || v > cells[i] + radius * scale);
    const over = volume < p.end || off || sine < p.gentlest / 2;
    traces.push({ from: grid(run.at), to: grid(to), radius: radius * scale, leaves: over ? p.leaves : 0, draws: feeding ? p.draw * time : 0, spring: grid(run.spring), feed: run.feed * scale, ink: run.ink });
    if (!over) runs.push({ ...run, at: to, depth: run.depth - 0.5 * drawn, volume });
  }
  return { runs, traces };
}

/** Runs that touch become one, in the place of the first. */
function joined(p: RunParameters, before: Run[]): Run[] {
  const runs: Run[] = [];
  for (const run of before) {
    const i = runs.findIndex((r) => Math.hypot(r.at[0] - run.at[0], r.at[1] - run.at[1]) < 0.8 * (radiusOf(p, r.volume) + radiusOf(p, run.volume)));
    if (i < 0) {
      runs.push(run);
      continue;
    }
    const volume = runs[i].volume + run.volume;
    runs[i] = { ...runs[i], volume, ink: runs[i].ink.map((v, c) => (v * runs[i].volume + run.ink[c] * run.volume) / volume) as WaterInk };
  }
  return runs;
}

const TRIES = 200;

/** Where the deep water at a low edge lets a run go, now here and now there; null when nowhere, or not yet. */
export function chooseRun(p: RunParameters, cell: number, scale: number, { size, level, k, b }: CoarseWater, tilt: Point, runs: Run[], seed: number, step: number): (WaterBoardEvent & { kind: 'run' }) | null {
  const { sine, down } = slopeOf(tilt);
  const random = (n: number, c: number) => unit(hash32(seed, step, n, c));
  if (sine < p.gentlest || runs.length >= p.most || random(TRIES, 0) > p.chance) return null;
  const need = p.full / (0.45 + sine);
  const per = cell / scale; // a coarse cell's side, on a grid of scale 1
  const place = ([x, y]: Point) => {
    const [i, j] = [Math.floor(x / per), Math.floor(y / per)];
    return i < 0 || j < 0 || i >= size[0] || j >= size[1] ? null : 4 * (j * size[0] + i);
  };
  let best: { score: number; at: Point; i: number; depth: number } | null = null;
  for (let n = 0; n < TRIES; n++) {
    const at: Point = [random(n, 1) * size[0] * per, random(n, 2) * size[1] * per];
    const i = place(at);
    if (i === null || level[i + 1] < 0.6) continue;
    const below = place([at[0] + 9 * down[0], at[1] + 9 * down[1]]);
    if (below !== null && level[below + 1] > 0.05) continue;
    const depth = level[i] * level[i + 1];
    if (depth < need) continue;
    const close = (r: Run) => Math.abs((r.spring[0] - at[0]) * down[1] - (r.spring[1] - at[1]) * down[0]) < p.apart && Math.hypot(r.spring[0] - at[0], r.spring[1] - at[1]) < 2.5 * p.apart;
    if (runs.some(close)) continue;
    const score = depth * (0.6 + 0.8 * random(n, 3));
    if (!best || score > best.score) best = { score, at, i, depth };
  }
  if (!best) return null;
  const { at, i, depth } = best;
  return { kind: 'run', at: [at[0] * scale, at[1] * scale], depth, ink: [k[i], k[i + 1], k[i + 2], b[i], b[i + 1], k[i + 3], b[i + 2]], seed: hash32(seed, step, TRIES, 1) };
}
