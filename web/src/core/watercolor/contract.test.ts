// The hand-written files of contract/watercolor against the rules in contract/README.md, "Watercolor".
import { expect, test } from 'vitest';
import type { Pigment, PigmentKey, StrokeRecording, WaterPaper, WaterParameters, WatercolorProject } from '../contract';

const files = import.meta.glob('../../../../contract/watercolor/**/*.json', { eager: true, import: 'default' });
const folder = '../../../../contract/watercolor/';
const pigments = files[`${folder}pigments.json`] as Pigment[];
const parameters = files[`${folder}parameters.json`] as WaterParameters;
const project = files[`${folder}example.project.json`] as WatercolorProject & { version: number; tool: string };
const recordings = Object.entries(files).filter(([path]) => path.startsWith(`${folder}strokes/`)) as [string, StrokeRecording][];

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
    for (const v of [p.granulation, p.staining, p.spread]) within(v, 0, 1);
  }
});

test('the table holds the roles the design asks for', () => {
  expect(pigment('ultramarine').granulation).toBeGreaterThanOrEqual(0.8);
  expect(pigment('phthaloBlue').staining).toBeGreaterThanOrEqual(0.8);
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

test('the simulation parameters are in range, for all three papers', () => {
  const { flow, water, capillary, pigment: transfer, brushes, papers } = parameters;
  expect(parameters.version).toBe(1);
  for (const v of [flow.pressure, flow.viscosity, flow.drag, flow.level, flow.hold, water.evaporation, water.edgeEvaporation]) within(v, 0, 1);
  within(parameters.stepsPerSecond, 1, 240);
  expect(Number.isInteger(flow.cell) && flow.cell >= 1 && flow.cell <= 64).toBe(true);
  within(water.edgeReach, 1, 32);
  for (const v of [capillary.absorption, capillary.spread, capillary.minimum, capillary.threshold, transfer.settle, transfer.lift, transfer.slope, transfer.mixing]) within(v, 0, 1);
  expect(Object.keys(brushes)).toEqual(['drop', 'brush', 'water']);
  for (const b of Object.values(brushes)) { within(b.water, 0, 2); within(b.pigment, 0, 2); }
  expect(brushes.water.pigment).toBe(0);
  expect(Object.keys(papers)).toEqual(PAPERS);
  for (const p of Object.values(papers)) {
    within(p.grain, 1, 64);
    within(p.depth, 0, 1);
    within(p.capacityMin, 0, p.capacityMax);
    within(p.capacityMax, p.capacityMin, 1);
  }
});

test('there are stroke recordings', () => expect(recordings.length).toBeGreaterThan(0));

for (const [path, r] of recordings) {
  test(`${path.slice(folder.length)} follows the recording's rules`, () => {
    expect(r.version).toBe(1);
    const [width, height] = r.cells;
    for (const side of r.cells) expect(Number.isInteger(side) && side >= 1 && side <= 2048).toBe(true);
    within(r.scale, 0.25, 4);
    expect(PAPERS).toContain(r.paper);
    within(r.palette.length, 1, 4);
    expect(new Set(r.palette).size).toBe(r.palette.length);
    for (const key of r.palette) expect(KEYS).toContain(key);
    for (const [x, y, w, h] of r.walls) {
      expect([x, y, w, h].every(Number.isInteger) && x >= 0 && y >= 0 && w >= 1 && h >= 1 && x + w <= width && y + h <= height).toBe(true);
    }
    let last = 0;
    for (const e of r.events) {
      expect(Number.isInteger(e.step) && e.step >= last && e.step < r.steps, `step ${e.step} is out of order`).toBe(true);
      last = e.step;
      within(e.radius, 0.5, 1024);
      within(e.amount, 0, 1);
      if (e.kind === 'water') expect(e.slot).toBeNull();
      else expect(r.palette[e.slot], `slot ${e.slot} is empty`).toBeDefined();
    }
  });
}

test('the example project follows the rules', () => {
  expect([project.version, project.tool]).toEqual([1, 'watercolor']);
  within(project.palette.length, 1, 4);
  for (const key of project.palette) expect(KEYS).toContain(key);
  expect(new Set(project.palette).size).toBe(project.palette.length);
  expect(PAPERS).toContain(project.paper);
  within(project.leak, 0, 1);
  within(project.brush, 0.002, 0.25);
  expect(Number.isInteger(project.seed)).toBe(true);
  within(project.seed, 0, 4294967295);
});
