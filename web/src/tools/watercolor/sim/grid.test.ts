import { expect, test } from 'vitest';
import { FINE_CELLS, gridFor, timeGrid } from './grid';
import { PARAMETERS, scaled } from './parameters';
import type { Simulation } from './simulation';

test('the grid keeps the picture\'s shape, with the asked cells on its shorter side', () => {
  expect(gridFor({ width: 1600, height: 1200 }, 512)).toEqual({ cells: [683, 512], scale: 1 });
  expect(gridFor({ width: 1200, height: 1600 }, 1024)).toEqual({ cells: [1024, 1365], scale: 2 });
});

test('extreme pictures still get a grid inside the contract\'s limits', () => {
  expect(gridFor({ width: 1, height: 1 }, 512).cells).toEqual([512, 512]);
  const { cells, scale } = gridFor({ width: 6000, height: 400 }, 512);
  expect(cells).toEqual([2048, 137]);
  expect(scale).toBeCloseTo(136.5 / 512);
  expect(gridFor({ width: 8000, height: 2 }, 512)).toEqual({ cells: [2048, 1], scale: 0.25 });
});

test('the fine grid is used only where a frame\'s steps are quick enough', () => {
  const timed = (msPerStep: number) => {
    let clock = 0;
    const sim = { start() {}, setPalette() {}, setPaper() {}, wet: () => false, step: (n: number) => void (clock += n * msPerStep) } as unknown as Simulation;
    return timeGrid(sim, () => clock).shorter;
  };
  expect(timed(1)).toBe(FINE_CELLS);
  expect(timed(6)).toBe(512);
});

test('no scale makes a step unstable: four faces never hand on more than a cell has', () => {
  for (const scale of [0.25, 0.5, 1, 2, 4]) {
    const { flow, capillary, pigment } = scaled(PARAMETERS, scale);
    expect(4 * (0.2 + pigment.mixing)).toBeLessThanOrEqual(1);
    expect(4 * capillary.spread).toBeLessThanOrEqual(1);
    expect(flow.drag + 8 * flow.viscosity).toBeLessThanOrEqual(2);
    expect(8 * flow.level).toBeLessThanOrEqual(1);
  }
});
