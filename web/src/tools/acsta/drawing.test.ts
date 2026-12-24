import { expect, test } from 'vitest';
import { alphaBounds, GRID_CELLS, gridAlpha, gridSize, joinGrids, QUICK_CELLS, within } from './drawing';
import { RANGES } from './link';

const picture = (alphaAt: (x: number, y: number) => number) => {
  const rgba = new Uint8ClampedArray(400);
  for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) rgba[4 * (y * 10 + x) + 3] = alphaAt(x, y);
  return rgba;
};

test('the grid has 440 cells on its longer side', () => {
  expect(gridSize(1000, 500, GRID_CELLS)).toEqual({ width: 440, height: 220 });
  expect(gridSize(1, 1, GRID_CELLS)).toEqual({ width: 440, height: 440 });
  expect(gridSize(40, 4000, GRID_CELLS)).toEqual({ width: 4, height: 440 });
  expect(gridSize(4000, 1, GRID_CELLS).height).toBe(1);
});

test('the bounds hold every pixel that is visible enough to print', () => {
  expect(alphaBounds(picture((x, y) => (x === 3 && y === 4 ? 26 : 0)), 10, 10)).toEqual({ x: 3, y: 4, width: 1, height: 1, opaque: false });
  expect(alphaBounds(picture((x, y) => (x === 9 && y === 0 ? 255 : x === 0 && y === 9 ? 30 : 25)), 10, 10)).toEqual({ x: 0, y: 0, width: 10, height: 10, opaque: false });
});

test('a picture with nothing visible has no bounds', () => {
  expect(alphaBounds(picture(() => 25), 10, 10)).toBeNull();
});

test('a picture without transparency is opaque', () => {
  expect(alphaBounds(picture(() => 255), 10, 10)).toEqual({ x: 0, y: 0, width: 10, height: 10, opaque: true });
});

test('the quick grid stays as fine as the contract asks, at every size', () => {
  expect(QUICK_CELLS).toBeLessThan(GRID_CELLS);
  expect(RANGES.size[1] / QUICK_CELLS).toBeLessThanOrEqual(0.5);
});

test('one pixel of a large drawing is still on the grid', () => {
  const [width, height] = [1920, 960];
  const rgba = new Uint8ClampedArray(4 * width * height);
  rgba[4 * (700 * width + 1301) + 3] = 200;
  for (const cells of [GRID_CELLS, QUICK_CELLS]) {
    const { alpha, gridWidth } = gridAlpha(rgba, width, height, cells);
    const cell = Math.floor((700 * cells) / width) * gridWidth + Math.floor((1301 * cells) / width);
    expect(alpha[cell]).toBe(200);
    expect(alpha.filter((v) => v > 0).length).toBeLessThanOrEqual(4);
  }
});

test('a drawing smaller than the grid fills the cells its pixels cover', () => {
  const { alpha, gridWidth, gridHeight } = gridAlpha(new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 0]), 2, 1, 4);
  expect([gridWidth, gridHeight]).toEqual([4, 2]);
  expect(Array.from(alpha)).toEqual([255, 255, 0, 0, 255, 255, 0, 0]);
});

test("a back's drawing fits in the front's place, as large as it goes", () => {
  expect(within({ width: 100, height: 100 }, { width: 300, height: 600 })).toEqual({ width: 300, height: 300 });
  expect(within({ width: 4000, height: 1 }, { width: 300, height: 600 })).toEqual({ width: 300, height: 1 });
});

test('a piece with two drawings is cut around both', () => {
  const grid = (alpha: number[]) => ({ alpha: Uint8Array.from(alpha), gridWidth: 2, gridHeight: 1 });
  expect(joinGrids(grid([255, 0]), grid([10, 40]))).toEqual(grid([255, 40]));
});
