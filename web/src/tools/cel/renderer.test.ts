import { expect, test } from 'vitest';
import type { CelMark } from '../../core/contract';
import { blurShrink, celPlace, inverse, markData } from './renderer';

const out = { width: 1440, height: 1080 };
const apply = ([a, b, c, d, x, y]: number[], p: [number, number]) => [a * p[0] + c * p[1] + x, b * p[0] + d * p[1] + y];

test('a cel moves right and down for a positive offset', () => {
  // y-up here, so down is less
  expect(apply(celPlace({ offset: [3, 2], rotation: 0 }, out, 1), [100, 500])).toEqual([103, 498]);
});

test('a positive rotation turns the sheet clockwise about the middle', () => {
  const place = celPlace({ offset: [0, 0], rotation: Math.PI / 2 }, out, 1);
  const middle = apply(place, [720, 540]);
  expect(middle[0]).toBeCloseTo(720);
  expect(middle[1]).toBeCloseTo(540);
  const top = apply(place, [720, 640]); // what was above the middle is now to its right
  expect(top[0]).toBeCloseTo(820);
  expect(top[1]).toBeCloseTo(540);
});

test('the inverse takes the picture back to the sheet', () => {
  const place = celPlace({ offset: [3, -2], rotation: 0.01 }, out, 1.3);
  const back = apply(inverse(place), apply(place, [11, 22]) as [number, number]);
  expect(back[0]).toBeCloseTo(11);
  expect(back[1]).toBeCloseTo(22);
});

test('marks go to the shader in pixels, y-up, dark ones with a negative strength', () => {
  const speck: CelMark = { kind: 'speck', at: [0.5, 0.25], size: 6, angle: 1, bend: 0.5, light: false, strength: 0.75, seed: 70000 };
  expect([...markData([speck], [], { width: 720, height: 540 })]).toEqual([360, 405, 3, -1, 0, -0.5, -0.75, 70000 % 65536]);
  const scratch = markData([], [{ x: 0.25, light: true, strength: 0.5 }], out);
  expect([...scratch].slice(0, 3)).toEqual([360, 540, expect.closeTo(1188, 2)]);
  expect(scratch[4]).toBe(3);
});

test('a wide blur is made on a smaller copy, so the shader has enough samples for it', () => {
  expect(blurShrink(4, 16)).toBe(4);
  expect(blurShrink(1, 3)).toBe(1);
  expect(45 / blurShrink(4, 45)).toBe(9);
});
