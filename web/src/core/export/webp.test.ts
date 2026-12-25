import { expect, test } from 'vitest';
import { animatedWebp, changed, pictureChunks } from './webp';

const text = (s: string) => [...new TextEncoder().encode(s)];
const chunk = (name: string, ...body: number[]) => [...text(name), body.length, 0, 0, 0, ...body, ...(body.length % 2 ? [0] : [])];
/** A still as a browser writes one with transparency. */
const still = Uint8Array.from([...text('RIFF'), 0, 0, 0, 0, ...text('WEBP'), ...chunk('VP8X', 1, 2, 3, 4), ...chunk('ALPH', 9), ...chunk('VP8 ', 7, 8), ...chunk('EXIF', 5)]);

test('only the picture of a still is kept', () => {
  expect([...pictureChunks(still)]).toEqual([...chunk('ALPH', 9), ...chunk('VP8 ', 7, 8)]);
});

test('the animation holds its size, loops for ever, and places each frame', () => {
  const file = animatedWebp(300, 720, [{ x: 0, y: 0, width: 300, height: 720, durationMs: 83, still }, { x: 24, y: 70, width: 51, height: 9, durationMs: 70_000, still }]);
  const view = new DataView(file.buffer);
  const names: string[] = [];
  const bodies: Uint8Array[] = [];
  for (let at = 12; at < file.length; ) {
    const size = view.getUint32(at + 4, true);
    names.push(String.fromCharCode(...file.subarray(at, at + 4)));
    bodies.push(file.subarray(at + 8, at + 8 + size));
    at += 8 + size + (size % 2);
  }
  const u24 = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16);
  expect(view.getUint32(4, true)).toBe(file.length - 8);
  expect(names).toEqual(['VP8X', 'ANIM', 'ANMF', 'ANMF']);
  expect([bodies[0][0], u24(bodies[0], 4), u24(bodies[0], 7)]).toEqual([0x12, 299, 719]);
  expect([...bodies[1]]).toEqual([0, 0, 0, 0, 0, 0]);
  expect([0, 3, 6, 9, 12].map((at) => u24(bodies[3], at))).toEqual([12, 35, 50, 8, 70_000]);
  expect(bodies[3][15]).toBe(2); // replaces its rectangle, transparency included
});

test('the changed rectangle starts on even pixels, and is never empty', () => {
  const [a, b] = [new Uint8ClampedArray(4 * 80), new Uint8ClampedArray(4 * 80)];
  expect(changed(a, b, 10, 8)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  b[4 * (3 * 10 + 5)] = 1;
  b[4 * (6 * 10 + 7)] = 1;
  expect(changed(a, b, 10, 8)).toEqual({ x: 4, y: 2, width: 4, height: 5 });
});
