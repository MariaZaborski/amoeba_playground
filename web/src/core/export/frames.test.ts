import { afterEach, expect, test, vi } from 'vitest';
import { exportFrames, frameFileName, framesZipName, singleFrameName } from './frames';

afterEach(() => vi.unstubAllGlobals());

test.each([
  [0, 48, 'frame-0001.png'],
  [47, 48, 'frame-0048.png'],
  [9999, 12000, 'frame-10000.png'],
])('frameFileName(%i, %i) is %s', (i, n, name) => expect(frameFileName(i, n)).toBe(name));

test('framesZipName(24) is impact-frames-24fps.zip', () => expect(framesZipName(24)).toBe('impact-frames-24fps.zip'));
test.each([
  ['frame', 6, 48, 'impact-frame-0007.png'],
  ['lines', 0, 48, 'impact-lines-0001.png'],
  ['lines', 9999, 12000, 'impact-lines-10000.png'],
] as const)('singleFrameName(%s, %i, %i) is %s', (kind, i, n, name) => expect(singleFrameName(kind, i, n)).toBe(name));

test('framesZipName() is impact-frames.zip', () => expect(framesZipName()).toBe('impact-frames.zip'));

test('exportFrames works without VideoEncoder and draws every frame once, in order', async () => {
  vi.stubGlobal('VideoEncoder', undefined);
  const drawn: number[] = [];
  const canvas = { convertToBlob: async () => new Blob(['png'], { type: 'image/png' }) } as unknown as OffscreenCanvas;
  const r = await exportFrames({ canvas, frameCount: 3, draw: (i) => void drawn.push(i) });
  expect(r.ok).toBe(true);
  expect(drawn).toEqual([0, 1, 2]);
});

test('exportFrames reports cancelled when the signal is already aborted', async () => {
  const canvas = { convertToBlob: async () => new Blob() } as unknown as OffscreenCanvas;
  const r = await exportFrames({ canvas, frameCount: 1, draw: () => {}, signal: AbortSignal.abort() });
  expect(r).toEqual({ ok: false, reason: 'cancelled' });
});

test('estimateZipBytes scales the first PNG by the frame count; past 2 GB is too large', async () => {
  const { estimateZipBytes, MAX_ZIP_BYTES } = await import('./frames');
  expect(estimateZipBytes(1000, 10)).toBe(11000 + 22 + 1000);
  expect(estimateZipBytes(2_000_000, 1800) > MAX_ZIP_BYTES).toBe(true);
  expect(estimateZipBytes(300_000, 240) > MAX_ZIP_BYTES).toBe(false);
});
