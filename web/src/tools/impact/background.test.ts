import { expect, test } from 'vitest';
import { backgroundActive, coverRect, DEFAULT_BACKGROUND, gradientGeometry } from './background';

test('coverRect fills the frame and crops the overflow evenly', () => {
  // A wide image over a square frame: scaled to the frame's height, cropped left and right.
  expect(coverRect(400, 200, 100, 100)).toEqual({ x: -50, y: 0, width: 200, height: 100 });
  // A tall image over a wide frame: scaled to the frame's width, cropped top and bottom.
  expect(coverRect(100, 400, 200, 100)).toEqual({ x: 0, y: -350, width: 200, height: 800 });
  // Same shape: exactly the frame.
  expect(coverRect(50, 25, 200, 100)).toEqual({ x: 0, y: 0, width: 200, height: 100 });
});

test('gradientGeometry runs top to bottom, left to right, or out from the center', () => {
  expect(gradientGeometry('vertical', 300, 200)).toEqual({ kind: 'linear', x0: 0, y0: 0, x1: 0, y1: 200 });
  expect(gradientGeometry('horizontal', 300, 200)).toEqual({ kind: 'linear', x0: 0, y0: 0, x1: 300, y1: 0 });
  // Radial: from the center to the farthest corner.
  expect(gradientGeometry('radial', 300, 400)).toEqual({ kind: 'radial', x: 150, y: 200, r: 250 });
});

test('a background is active when one is chosen, and an image one only once an image is loaded', () => {
  expect(backgroundActive(DEFAULT_BACKGROUND, false)).toBe(false);
  expect(backgroundActive({ ...DEFAULT_BACKGROUND, kind: 'color' }, false)).toBe(true);
  expect(backgroundActive({ ...DEFAULT_BACKGROUND, kind: 'gradient' }, false)).toBe(true);
  expect(backgroundActive({ ...DEFAULT_BACKGROUND, kind: 'image' }, false)).toBe(false);
  expect(backgroundActive({ ...DEFAULT_BACKGROUND, kind: 'image' }, true)).toBe(true);
});
