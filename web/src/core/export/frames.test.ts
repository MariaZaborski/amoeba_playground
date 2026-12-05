import { afterEach, expect, test, vi } from 'vitest';
import type { FrameParams } from '../contract';
import { exportFrames, frameFileName, framesZipName } from './frames';

afterEach(() => vi.unstubAllGlobals());

const neutralFrame: FrameParams = {
  flash: 'none',
  lines: { kind: 'none', center: [0.5, 0.5], amount: 0, phase: 0, seed: 0 },
  shake: [0, 0],
  zoom: 1,
};

test.each([
  [0, 48, 'frame-0001.png'],
  [47, 48, 'frame-0048.png'],
  [9999, 12000, 'frame-10000.png'],
])('frameFileName(%i, %i) is %s', (i, n, name) => expect(frameFileName(i, n)).toBe(name));

test('framesZipName(24) is impact-frames-24fps.zip', () => expect(framesZipName(24)).toBe('impact-frames-24fps.zip'));

test('exportFrames works without VideoEncoder and draws every frame once, in order', async () => {
  vi.stubGlobal('VideoEncoder', undefined);
  const drawn: number[] = [];
  const canvas = { convertToBlob: async () => new Blob(['png'], { type: 'image/png' }) } as unknown as OffscreenCanvas;
  const frames = [0, 1, 2].map((i) => ({ ...neutralFrame, zoom: 1 + i }));
  const r = await exportFrames({ canvas, frames, draw: (f) => drawn.push(f.zoom) });
  expect(r.ok).toBe(true);
  expect(drawn).toEqual([1, 2, 3]);
});

test('exportFrames reports cancelled when the signal is already aborted', async () => {
  const canvas = { convertToBlob: async () => new Blob() } as unknown as OffscreenCanvas;
  const r = await exportFrames({ canvas, frames: [neutralFrame], draw: () => {}, signal: AbortSignal.abort() });
  expect(r).toEqual({ ok: false, reason: 'cancelled' });
});
