// The hand-written files of contract/watercolor against the rules in contract/README.md, "Watercolor".
import { expect, test } from 'vitest';
import type { Pigment, PigmentKey, WaterMix, WaterPaper, WaterParameters, WaterRecording, WatercolorProject } from '../contract';

const files = import.meta.glob(['../../../../contract/watercolor/**/*.json', '!**/*.result.json'], { eager: true, import: 'default' });
const folder = '../../../../contract/watercolor/';
const pigments = files[`${folder}pigments.json`] as Pigment[];
const parameters = files[`${folder}parameters.json`] as WaterParameters;
const project = files[`${folder}example.project.json`] as WatercolorProject & { version: number; tool: string };
const recordings = Object.entries(files).filter(([path]) => path.startsWith(`${folder}strokes/`)) as [string, WaterRecording][];

const PAPERS: WaterPaper[] = ['smooth', 'medium', 'rough'];
const KEYS: PigmentKey[] = [
  'hansaYellow', 'yellowOchre', 'cadmiumRed', 'quinacridoneRose', 'dioxazineViolet', 'ultramarine',
  'ceruleanBlue', 'phthaloBlue', 'phthaloGreen', 'burntSienna', 'burntUmber', 'paynesGray',
];
const pigment = (key: PigmentKey) => pigments.find((p) => p.key === key)!;
const within = (v: number, lo: number, hi: number) => expect(v >= lo && v <= hi, `${v} is not from ${lo} to ${hi}`).toBe(true);

/** The README's Kubelka-Munk formula: linear reflectance of one layer holding `amounts`, over `under`. */
function reflectance(amounts: [PigmentKey, number][], under: number): number[] {
  return [0, 1, 2].map((c) => {
    const K = amounts.reduce((sum, [key, x]) => sum + x * pigment(key).absorption[c], 0);
    const S = amounts.reduce((sum, [key, x]) => sum + x * pigment(key).scattering[c], 0);
    const a = 1 + K / S;
    const b = Math.sqrt(a * a - 1);
    const d = a * Math.sinh(b * S) + b * Math.cosh(b * S);
    const R = Math.sinh(b * S) / d;
    const T = b / d;
    return R + (T * T * under) / (1 - R * under);
  });
}

test('the pigment table has every pigment once, in the documented order', () => {
  expect(pigments.map((p) => p.key)).toEqual(KEYS);
  for (const p of pigments) {
    expect(p.name.en && p.name.ja).toBeTruthy();
    for (const v of [...p.absorption, ...p.scattering]) within(v, 0.001, 4);
    expect([p.absorption.length, p.scattering.length]).toEqual([3, 3]);
    within(p.granulation, 0, 1);
  }
});

test('the table holds the roles the design asks for', () => {
  expect(pigment('ultramarine').granulation).toBeGreaterThanOrEqual(0.8);
  // Staining follows from the grain: fine pigments hold on to the paper, coarse ones lift.
  const { staining: [at, by] } = parameters.pigment;
  expect(at + by * pigment('phthaloBlue').granulation).toBeGreaterThanOrEqual(0.7);
  expect(at + by * pigment('ultramarine').granulation).toBeLessThanOrEqual(0.3);
  // Transparent: bright over white, nearly nothing over black.
  const [r, g, b] = reflectance([['hansaYellow', 1]], 1);
  expect(Math.min(r, g)).toBeGreaterThan(4 * b);
  expect(Math.max(...reflectance([['hansaYellow', 1]], 0))).toBeLessThan(0.02);
  const blue = reflectance([['ultramarine', 1]], 1);
  expect(blue[2]).toBeGreaterThan(2 * Math.max(blue[0], blue[1]));
  const red = reflectance([['cadmiumRed', 1]], 1);
  expect(red[0]).toBeGreaterThan(4 * Math.max(red[1], red[2]));
});

test('yellow over any of the blues mixes to green, not to grey or brown', () => {
  for (const blue of ['ultramarine', 'ceruleanBlue', 'phthaloBlue'] as const) {
    for (const x of [0.25, 0.5, 1]) {
      const [r, g, b] = reflectance([['hansaYellow', x], [blue, x / 2]], 1);
      expect(g, `${blue} at ${x}: ${[r, g, b].map((v) => v.toFixed(2))}`).toBeGreaterThan(1.05 * Math.max(r, b));
    }
  }
});

/** A mix has one to eight parts of known pigments. */
function checkMix(mix: WaterMix) {
  for (const key of Object.keys(mix)) expect(KEYS).toContain(key);
  const parts = Object.values(mix);
  expect(parts.every((n) => Number.isInteger(n) && n >= 1)).toBe(true);
  within(parts.reduce((a, b) => a + b, 0), 1, 8);
}

test('the simulation parameters are in range, for all three papers', () => {
  const { flow, edge, water, capillary, pigment: paint, brush, runs, papers } = parameters;
  expect(parameters.version).toBe(2);
  within(parameters.stepsPerSecond, 1, 240);
  expect(Number.isInteger(flow.cell) && flow.cell >= 1 && flow.cell <= 64).toBe(true);
  for (const v of [flow.pressure, flow.tension, flow.viscosity, flow.drag, flow.level, flow.film, flow.gravity, flow.drip, water.evaporation, water.edgeEvaporation]) within(v, 0, 1);
  for (const v of [capillary.absorption, capillary.spread, capillary.minimum, capillary.threshold, paint.settle, paint.lift, paint.slope, paint.mixing]) within(v, 0, 1);
  within(water.edgeReach, 1, 32);
  within(water.dryer, 1, 100);
  within(edge.notch, 0, 1);
  within(edge.tip, 1, 10);
  for (const [at, by] of [paint.staining, paint.spread]) for (const grain of [0, 1]) within(at + by * grain, 0, 1);
  for (const v of [brush.fill, brush.feed, brush.leave, brush.wets, brush.towel, ...brush.lift, ...brush.lean]) within(v, 0, 1);
  expect(brush.dry[0]).toBeLessThan(brush.dry[1]);
  expect(Number.isInteger(runs.most) && runs.most >= 1 && runs.most <= 12).toBe(true); // what the shaders have room for
  for (const [lo, hi] of [runs.volume, runs.feed]) expect(lo).toBeLessThan(hi);
  expect(runs.end).toBeLessThan(runs.volume[0]);
  expect(Object.keys(papers)).toEqual(PAPERS);
  for (const p of Object.values(papers)) {
    within(p.grain, 1, 64);
    within(p.depth, 0, 2);
    within(p.fibre, 0, 1);
    within(p.relief, 0, 4);
    within(p.capacityMin, 0, p.capacityMax);
    within(p.capacityMax, p.capacityMin, 1);
  }
});

test('there are stroke recordings', () => expect(recordings.length).toBeGreaterThan(0));

for (const [path, r] of recordings) {
  test(`${path.slice(folder.length)} follows the recording's rules`, () => {
    expect(r.version).toBe(2);
    const [width, height] = r.cells;
    for (const side of r.cells) expect(Number.isInteger(side) && side >= 1 && side <= 2048).toBe(true);
    within(r.scale, 0.25, 4);
    expect(PAPERS).toContain(r.paper);
    for (const [x, y, w, h] of r.walls) {
      expect([x, y, w, h].every(Number.isInteger) && x >= 0 && y >= 0 && w >= 1 && h >= 1 && x + w <= width && y + h <= height).toBe(true);
    }
    let last = 0;
    for (const e of r.events) {
      expect(Number.isInteger(e.step) && e.step >= last && e.step < r.steps, `step ${e.step} is out of order`).toBe(true);
      last = e.step;
      if (e.kind === 'tilt') within(Math.hypot(...e.tilt), 0, 80);
      if (e.kind === 'run') {
        within(e.depth, 0, 8);
        expect(e.ink.length).toBe(7);
      }
      if (e.kind === 'tilt' || e.kind === 'dryer' || e.kind === 'run') continue;
      within(e.radius, 0.5, 1024);
      within(e.lean, 0, 1);
      if (e.kind !== 'towel') within(e.water, 0, 1);
      if (e.kind !== 'brush') continue;
      within(e.pigment, 0, 1);
      checkMix(e.mix);
    }
  });
}

test('the example project follows the rules', () => {
  expect([project.version, project.tool]).toEqual([1, 'watercolor']);
  checkMix(project.mix);
  expect(project.wells.length).toBe(3);
  for (const mix of project.wells) if (mix) checkMix(mix);
  for (const v of [project.water, project.pigment, project.lean]) within(v, 0, 1);
  within(project.turn, 0, Math.PI);
  within(Math.hypot(...project.tilt), 0, 80);
  expect(PAPERS).toContain(project.paper);
  within(project.leak, 0, 1);
  within(project.brush, 0.002, 0.25);
  expect(Number.isInteger(project.seed)).toBe(true);
  within(project.seed, 0, 4294967295);
});
