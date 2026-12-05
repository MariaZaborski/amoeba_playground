import { expect, test, vi } from 'vitest';
import { acceptStill, decodeStill, fitWithin } from './still';

test.each([
  ['image/png', true], ['image/jpeg', true], ['image/webp', true],
  ['image/gif', false], ['image/heic', false], ['video/mp4', false], ['application/pdf', false], ['', false],
])('acceptStill(%s) is %s', (type, ok) => expect(acceptStill(type)).toBe(ok));

test.each([
  [8000, 6000, { width: 1920, height: 1440 }],
  [6000, 8000, { width: 1440, height: 1920 }],
  [501, 333, { width: 500, height: 332 }],
  [1920, 1080, { width: 1920, height: 1080 }],
  [1, 1, { width: 2, height: 2 }],
  [4000, 3, { width: 1920, height: 2 }],
])('fitWithin(%i, %i)', (w, h, out) => expect(fitWithin(w, h)).toEqual(out));

test('decodeStill decodes once, straight to the working size', async () => {
  const calls: unknown[][] = [];
  vi.stubGlobal('createImageBitmap', async (...args: unknown[]) => {
    calls.push(args);
    return { width: 1920, height: 1440, close() {} };
  });
  const file = new File([new Uint8Array(4)], 'big.jpg', { type: 'image/jpeg' });
  await decodeStill(file, async () => ({ width: 8000, height: 6000 }));
  expect(calls).toHaveLength(1);
  expect(calls[0][0]).toBe(file);
  expect(calls[0][1]).toMatchObject({ resizeWidth: 1920, resizeHeight: 1440 });
  vi.unstubAllGlobals();
});
