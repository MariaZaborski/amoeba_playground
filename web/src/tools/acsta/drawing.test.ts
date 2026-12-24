import { expect, test } from 'vitest';
import { alphaBounds, gridSize } from './drawing';

const picture = (alphaAt: (x: number, y: number) => number) => {
  const rgba = new Uint8ClampedArray(400);
  for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) rgba[4 * (y * 10 + x) + 3] = alphaAt(x, y);
  return rgba;
};

test('the grid has 440 cells on its longer side', () => {
  expect(gridSize(1000, 500, 100)).toEqual({ width: 440, height: 220, mmPerCell: 100 / 440 });
  expect(gridSize(1, 1, 100)).toEqual({ width: 440, height: 440, mmPerCell: 100 / 440 });
  expect(gridSize(40, 4000, 50)).toEqual({ width: 4, height: 440, mmPerCell: 50 / 440 });
  expect(gridSize(4000, 1, 100).height).toBe(1);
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
