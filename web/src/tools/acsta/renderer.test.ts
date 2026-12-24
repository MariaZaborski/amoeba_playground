import { expect, test } from 'vitest';
import { baseSize, eyeDistance, evenlySpaced, nextScale, ringThrough, sampleOffset } from './renderer';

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
  expect(nextScale(1, 33.4)).toBe(1); // a browser held to 30 frames a second is not a slow one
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

/** A plate 40 wide whose top is at y = 0, with a round tab of radius 4 around (10, 1.5). */
const TABBED: [number, number][] = [
  [-20, -20],
  [20, -20],
  [20, 0],
  ...Array.from({ length: 41 }, (_, i): [number, number] => [10 + 4 * Math.cos((i * Math.PI) / 40), 1.5 + 4 * Math.sin((i * Math.PI) / 40)]),
  [-20, 0],
];

test('the ring points away from the plate, through the hole', () => {
  const ring = ringThrough({ center: [10, 1.5], diameter: 3 }, TABBED, 4);
  expect(ring.away[0]).toBeCloseTo(0);
  expect(ring.away[1]).toBeCloseTo(1);
  expect(ring.radius).toBe(7);
  expect(ring.center[0]).toBeCloseTo(10);
  expect(ring.center[1]).toBeGreaterThan(8);
});

test('the wire clears the hole, front to back', () => {
  for (const [thickness, diameter] of [[2, 2], [4, 3], [6, 3], [10, 4], [10, 6]]) {
    const { center, radius, wire } = ringThrough({ center: [10, 1.5], diameter }, TABBED, thickness);
    for (const z of [0, thickness / 2]) {
      const across = center[1] - Math.sqrt(radius * radius - z * z) - 1.5;
      expect(Math.abs(across) + wire).toBeLessThanOrEqual(diameter / 2 + 1e-9);
    }
  }
});

test('the eye stands back until a piece that reaches far to one side stays in the picture all the way round', () => {
  const corners: [number, number][] = [[-10, -40], [95, 60], [95, -40]];
  const across = 0.23;
  for (const pitch of [0.03, 0.23, 0.87]) {
    const distance = eyeDistance(corners, pitch, across);
    let widest = 0;
    for (const [x, up] of corners) {
      for (let turn = 0; turn < 6.29; turn += 0.01) {
        const depth = distance - up * Math.sin(pitch) - x * Math.sin(turn) * Math.cos(pitch);
        widest = Math.max(widest, Math.abs(x * Math.cos(turn)) / (depth * across));
      }
    }
    expect(widest).toBeLessThan(1);
    expect(widest).toBeGreaterThan(0.9); // and no farther than it needs to
  }
});
