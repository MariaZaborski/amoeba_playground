import { expect, test } from 'vitest';
import { LIMITS, expected, fit, outputSize, rungs, type Rung } from './fit';

const rung = (height: number): Rung => ({ size: 1, height, hold: 0, colors: 64, quality: 0 });

test('a room gets portraits inside its limits, in multiples of 12, and never larger than the drawing', () => {
  for (const [shape, most] of [[{ width: 500, height: 1200 }, 1200], [{ width: 3000, height: 1000 }, 1000], [{ width: 300, height: 500 }, 500]] as const)
    for (const r of rungs('apng', 'free', shape, most)) {
      const { width, height } = outputSize({ x: 0, y: 0, ...shape }, r.height);
      expect(height).toBeLessThanOrEqual(Math.min(LIMITS.free.height, most));
      expect(width).toBeLessThanOrEqual(LIMITS.free.width);
      expect([width % 12, height % 12]).toEqual([0, 0]);
    }
});

test('without a limit there is one choice, with every color and pose', () => {
  expect(rungs('apng', 'any', { width: 500, height: 1000 }, 1000)).toEqual([{ size: 1, height: 996, hold: 0, colors: 0, quality: 0 }]);
});

test('the frame is widened to the shape of the file, around the same middle', () => {
  const { frame, width, height } = outputSize({ x: 10, y: 5, width: 101, height: 240 }, 240);
  expect(width).toBe(108);
  expect(frame.width / frame.height).toBeCloseTo(width / height);
  expect(frame.x + frame.width / 2).toBeCloseTo(10 + 101 / 2);
});

test('a file is expected to cost its first frame, its poses and its small changes', () => {
  expect(expected({ first: 1000, pose: 100, detail: 10 }, { poses: 3, details: 2 })).toBe(200 + 1000 + 300 + 20);
});

test('the first choice that fits is written; one that was guessed too small is tried again plainer', async () => {
  const wrote: number[] = [];
  const guess = async (r: Rung) => r.height;
  const write = async (r: Rung) => (wrote.push(r.height), { files: r.height, largest: r.height + 5 });
  const done = await fit([rung(200), rung(98), rung(90), rung(10)], 100, guess, write);
  expect(wrote).toEqual([98, 90]);
  expect(done).toMatchObject({ files: 90, largest: 95, fits: true });
});

test('the plainest choice is written even when it is too large, and says so', async () => {
  const done = await fit([rung(300), rung(200)], 100, async (r) => r.height, async (r) => ({ files: null, largest: r.height }));
  expect(done).toMatchObject({ largest: 200, fits: false });
  expect(await fit([rung(1)], 100, async () => 1, async () => null)).toBeNull();
});
