import { expect, test } from 'vitest';
import { frameIndexAt, loopFrameTimes } from './loop';

test('loopFrameTimes gives 48 frames starting 0, 41667, 83333, 125000', () => {
  const t = loopFrameTimes();
  expect(t).toHaveLength(48);
  expect(t.slice(0, 4)).toEqual([0, 41667, 83333, 125000]);
  expect(t.every(Number.isInteger)).toBe(true);
});

test.each([[0, 0], [41666, 0], [41667, 1], [1999999, 47]])(
  'frameIndexAt(%i) is %i',
  (tUs, i) => expect(frameIndexAt(loopFrameTimes(), tUs)).toBe(i),
);
