import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { byName, openDrawings } from './drawings';

const file = (name: string, type = 'image/png') => ({ name, type }) as File;

beforeEach(() => {
  // A canvas whose every pixel is opaque.
  vi.stubGlobal('OffscreenCanvas', class { getContext = () => ({ drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(16).fill(255) }) }); });
});
afterEach(() => vi.unstubAllGlobals());

const sized = (sizes: Record<string, number>) => async (f: File) => {
  if (!(f.name in sizes)) throw new Error('broken');
  return { natural: { width: 100, height: sizes[f.name] }, image: { close() {} } as ImageBitmap };
};

test('drawings play in the order of the numbers in their names', () => {
  expect(byName([file('walk10.png'), file('walk2.png'), file('walk1.png')]).map((f) => f.name)).toEqual(['walk1.png', 'walk2.png', 'walk10.png']);
});

test('files that cannot join are left out, each with its reason', async () => {
  const { drawings, left } = await openDrawings([file('a1.png'), file('a2.png'), file('a3.png'), file('notes.txt', 'text/plain')], [], sized({ 'a1.png': 50, 'a2.png': 60 }));
  expect(drawings.map((d) => d.name)).toEqual(['a1.png']);
  expect(drawings[0].clear).toBe(false);
  expect(left).toEqual([
    { name: 'a2.png', reason: 'size', found: { width: 100, height: 60 }, wanted: { width: 100, height: 50 } },
    { name: 'a3.png', reason: 'unreadable' },
    { name: 'notes.txt', reason: 'type' },
  ]);
});

test('no more than 24 drawings fit, counting the ones already open', async () => {
  const names = Array.from({ length: 23 }, (_, i) => `a${i}.png`);
  const decode = sized(Object.fromEntries([...names, 'b1.png', 'b2.png'].map((n) => [n, 50])));
  const { drawings: open } = await openDrawings(names.map((n) => file(n)), [], decode);
  const { drawings, left } = await openDrawings([file('b1.png'), file('b2.png')], open, decode);
  expect(drawings).toHaveLength(1);
  expect(left).toEqual([{ name: 'b2.png', reason: 'many' }]);
});
