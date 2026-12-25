import { expect, test } from 'vitest';
import type { TachieFrame } from '../../core/contract';
import { frameAt, frameOf, guessShoulders, poseOf, visibleBounds } from './motion';

const alpha = (width: number, height: number, inside: (x: number, y: number) => boolean) => Uint8Array.from({ length: width * height }, (_, i) => (inside(i % width, Math.floor(i / width)) ? 255 : 0));

test('the bounds hold everything that shows; an empty drawing is all of its canvas', () => {
  expect(visibleBounds(alpha(20, 30, (x, y) => x >= 4 && x < 9 && y >= 7 && y < 25), 20, 30)).toEqual({ x0: 4, y0: 7, x1: 9, y1: 25 });
  expect(visibleBounds(new Uint8Array(600), 20, 30)).toEqual({ x0: 0, y0: 0, x1: 20, y1: 30 });
});

test('the landmarks follow each other from head to waist, for figures of any build', () => {
  const b = { x0: 0, y0: 100, x1: 400, y1: 1100 };
  for (const shoulders of [0.08, 0.2, 0.4, 0.6, 0.85]) {
    const pose = poseOf(b, shoulders);
    expect(pose.shoulders).toBeGreaterThan(b.y0);
    expect(pose.waist).toBeGreaterThan(pose.shoulders);
    expect(pose.waist).toBeLessThanOrEqual(b.y1 + 1);
    expect(pose.unit).toBeLessThanOrEqual(250);
  }
});

test('the shoulders are guessed under the eyes, inside the figure', () => {
  const b = { x0: 0, y0: 0, x1: 300, y1: 1000 };
  expect(guessShoulders(b, 100)).toBeCloseTo(0.162);
  expect(guessShoulders(b, 900)).toBe(0.85);
  expect(guessShoulders(b, null)).toBe(0.2);
  expect(guessShoulders({ ...b, x1: 900 }, null)).toBe(0.4);
});

test('the frame leaves room to move, or is the whole canvas', () => {
  const b = { x0: 50, y0: 40, x1: 150, y1: 390 };
  const size = { width: 200, height: 400 };
  const amounts = { breath: 1, lean: 1, wave: 1 };
  const frame = frameOf(b, size, poseOf(b, 0.2), amounts, false);
  expect(frame.x).toBeLessThan(b.x0);
  expect(frame.x + frame.width).toBeGreaterThan(b.x1);
  expect(frame.y).toBeLessThan(b.y0);
  expect(frameOf(b, size, poseOf(b, 0.2), amounts, true)).toEqual({ x: 0, y: 0, ...size });
});

test('the frame that shows is the last one that began', () => {
  const frames = [0, 100, 250].map((timeUs) => ({ timeUs }) as TachieFrame);
  expect([0, 99, 100, 249, 250, 9999].map((time) => frameAt(frames, time))).toEqual([0, 0, 1, 1, 2, 2]);
});
