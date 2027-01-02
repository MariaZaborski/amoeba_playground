import { expect, test, vi } from 'vitest';
import { acceptStill, decodeStill, fitWithin, fullSize, larger } from './still';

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

test.each([
  ['a large drawing keeps its own size, odd sides too', { width: 3001, height: 2400 }, 16384, { width: 3001, height: 2400, reduced: false }],
  ['no side is over 4096', { width: 6000, height: 400 }, 16384, { width: 4096, height: 273, reduced: true }],
  ['nor over what the graphics card takes', { width: 3000, height: 1500 }, 2048, { width: 2048, height: 1024, reduced: true }],
])('fullSize: %s', (_, size, maxSide, out) => expect(fullSize(size, maxSide)).toEqual(out));

test('fullSize stays within the pixels an iPhone gives a canvas', () => {
  const { width, height, reduced } = fullSize({ width: 4096, height: 4096 }, 16384);
  expect(width * height).toBeLessThanOrEqual(16_000_000);
  expect([width, reduced]).toEqual([height, true]);
});

test('larger: by more than the pixel that even sides cost', () => {
  const working = { width: 500, height: 332 };
  expect(larger({ width: 501, height: 333 }, working)).toBe(false);
  expect(larger({ width: 503, height: 334 }, working)).toBe(true);
  expect(larger({ width: 400, height: 300 }, working)).toBe(false);
});

test('decodeStill opens a picture at another size when asked', async () => {
  const asked: unknown[] = [];
  vi.stubGlobal('createImageBitmap', async (_: unknown, options: unknown) => (asked.push(options), { close() {} }));
  const file = new File([], 'big.png', { type: 'image/png' });
  await decodeStill(file, async () => ({ width: 3001, height: 2400 }), (w, h) => fullSize({ width: w, height: h }, 16384));
  expect(asked[0]).toMatchObject({ resizeWidth: 3001, resizeHeight: 2400 });
  vi.unstubAllGlobals();
});
