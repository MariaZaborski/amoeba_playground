import { expect, test } from 'vitest';
import { DEFAULT_LOOK, hexToRgb, lookUniforms } from './look';

test('hexToRgb reads #rrggbb and falls back to black', () => {
  expect(hexToRgb('#ff8000')).toEqual([1, 128 / 255, 0]);
  expect(hexToRgb('red')).toEqual([0, 0, 0]);
});

test('a cone pointing down with a 90 degree spread', () => {
  const u = lookUniforms({ ...DEFAULT_LOOK, emission: 'cone', direction: 90, spread: 90 });
  expect(u.cone).toBe(1);
  expect(u.direction[0]).toBeCloseTo(0, 9);
  expect(u.direction[1]).toBeCloseTo(1, 9);
  expect(u.halfSpreadCos).toBeCloseTo(Math.SQRT1_2, 9);
});

test('emission in every direction turns the cone off', () => {
  expect(lookUniforms(DEFAULT_LOOK).cone).toBe(0);
});
