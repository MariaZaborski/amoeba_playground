import { expect, test } from 'vitest';
import type { LinesParams } from '../../core/contract';
import { DEFAULT_LOOK, drawsLines, hexToRgb, lookUniforms } from './look';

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

const lines = (kind: LinesParams['kind'], amount: number): LinesParams => ({ kind, center: [0.5, 0.5], amount, phase: 0, seed: 1, travel: 0, steadySeed: 0 });

test('drawsLines needs lines from the timeline, a non-zero amount and a line shape', () => {
  expect(drawsLines(lines('focus', 0.5), DEFAULT_LOOK)).toBe(true);
  expect(drawsLines(lines('none', 0.5), DEFAULT_LOOK)).toBe(false);
  expect(drawsLines(lines('focus', 0), DEFAULT_LOOK)).toBe(false);
  expect(drawsLines(lines('focus', 0.5), { ...DEFAULT_LOOK, lines: 'none' })).toBe(false);
});
