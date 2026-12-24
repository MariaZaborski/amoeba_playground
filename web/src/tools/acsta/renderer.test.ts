import { expect, test } from 'vitest';
import { baseSize, evenlySpaced, nextScale, sampleOffset } from './renderer';

test('the base is wider than the foot and grows with the drawing', () => {
  expect(baseSize(25, 40)).toEqual({ width: 45, depth: 30 });
  expect(baseSize(25, 100)).toEqual({ width: 60, depth: 36 });
  expect(baseSize(70, 100)).toEqual({ width: 80, depth: 48 });
  expect(baseSize(130, 150)).toEqual({ width: 140, depth: 60 });
});

test('the preview drops resolution when frames are slow and gets it back when they are fast', () => {
  expect(nextScale(1, 40)).toBeCloseTo(0.85);
  expect(nextScale(0.55, 40)).toBe(0.5);
  expect(nextScale(0.5, 200)).toBe(0.5);
  expect(nextScale(0.7, 25)).toBe(0.7);
  expect(nextScale(0.5, 10)).toBeCloseTo(0.55);
  expect(nextScale(0.98, 10)).toBe(1);
});

test('samples start at the pixel centre and stay inside the pixel', () => {
  expect(sampleOffset(0)).toEqual([0, 0]);
  const seen = new Set<string>();
  for (let i = 0; i < 64; i++) {
    const [x, y] = sampleOffset(i);
    for (const v of [x, y]) {
      expect(v).toBeGreaterThanOrEqual(-0.5);
      expect(v).toBeLessThan(0.5);
    }
    seen.add(`${x},${y}`);
  }
  expect(seen.size).toBe(64);
});

test('points are spread evenly along a loop', () => {
  const { points, length } = evenlySpaced([[0, 0], [3, 0], [3, 1], [0, 1]], 8);
  expect(length).toBe(8);
  expect(Array.from(points)).toEqual([0, 0, 1, 0, 2, 0, 3, 0, 3, 1, 2, 1, 1, 1, 0, 1]);
});
