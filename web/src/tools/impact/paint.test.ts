import { expect, test } from 'vitest';
import { createPaint } from './paint';

const px = (rgba: Uint8Array, width: number, x: number, y: number) => [...rgba.slice((y * width + x) * 4, (y * width + x) * 4 + 4)];

test('a new paint is empty and opaque', () => {
  const p = createPaint(8, 8);
  expect(p.isEmpty()).toBe(true);
  expect(px(p.rgba, 8, 3, 3)).toEqual([0, 0, 0, 255]);
});

test('add, remove and protect write their own channels; add and remove undo each other', () => {
  const p = createPaint(20, 20);
  p.stroke('add', 0.5, 0.5, 0.5, 0.5, 0.1);
  expect(px(p.rgba, 20, 10, 10)).toEqual([255, 0, 0, 255]);
  p.stroke('protect', 0.5, 0.5, 0.5, 0.5, 0.1);
  expect(px(p.rgba, 20, 10, 10)).toEqual([255, 0, 255, 255]);
  p.stroke('remove', 0.5, 0.5, 0.5, 0.5, 0.1);
  expect(px(p.rgba, 20, 10, 10)).toEqual([0, 255, 255, 255]);
  expect(px(p.rgba, 20, 0, 0)).toEqual([0, 0, 0, 255]);
});

test('a stroke covers the whole segment, and erase clears it', () => {
  const p = createPaint(40, 10);
  p.stroke('add', 0.1, 0.5, 0.9, 0.5, 0.03);
  for (const x of [4, 12, 20, 28, 35]) expect(px(p.rgba, 40, x, 5)[0]).toBe(255);
  p.stroke('erase', 0, 0.5, 1, 0.5, 0.2);
  expect(p.isEmpty()).toBe(true);
});
