import { expect, test } from 'vitest';
import { createImageOpener } from './open-image';

type FakeBitmap = ImageBitmap & { name: string; closed: boolean };

function fakeBitmap(name: string): FakeBitmap {
  const bmp = { name, closed: false, close() { bmp.closed = true; } };
  return bmp as unknown as FakeBitmap;
}

test('returns the decoded picture when nothing else happened', async () => {
  const bmp = fakeBitmap('a');
  const open = createImageOpener(async () => bmp, () => true);
  expect(await open(new File([], 'a.png'))).toBe(bmp);
});

test('an older, slower decode is dropped and closed when a newer one was started', async () => {
  const slow = fakeBitmap('slow');
  const fast = fakeBitmap('fast');
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const open = createImageOpener(async (f) => (f.name === 'slow.png' ? (await gate, slow) : fast), () => true);
  const first = open(new File([], 'slow.png'));
  const second = open(new File([], 'fast.png'));
  expect(await second).toBe(fast);
  release();
  expect(await first).toBeNull();
  expect(slow.closed).toBe(true);
});

test('a picture that finishes decoding during an export is dropped and closed', async () => {
  const bmp = fakeBitmap('late');
  let exporting = false;
  const open = createImageOpener(async () => {
    exporting = true; // the export started while this picture was decoding
    return bmp;
  }, () => !exporting);
  expect(await open(new File([], 'late.png'))).toBeNull();
  expect(bmp.closed).toBe(true);
});
