import { expect, test } from 'vitest';
import { load } from '../../core/timeline/test-support';
import { DEFAULT_PROJECT, centerFromPointer, requestFor } from './project';

test('requestFor(DEFAULT_PROJECT) equals the still-punch example', () => {
  expect(requestFor(DEFAULT_PROJECT)).toEqual(load('still-punch'));
});

test('requestFor carries slider and center changes', () => {
  const r = requestFor({ intensity: 0.3, length: 1, center: [0.2, 0.9] });
  expect(r.impacts[0]).toMatchObject({ sliders: { intensity: 0.3, length: 1 }, center: [0.2, 0.9] });
});

test.each([
  [150, 100, [0.5, 0.5]],
  [-20, 0, [0, 0]],
  [999, 999, [1, 1]],
])('centerFromPointer(%i, %i)', (x, y, out) =>
  expect(centerFromPointer(x, y, { left: 50, top: 50, width: 200, height: 100 })).toEqual(out));
