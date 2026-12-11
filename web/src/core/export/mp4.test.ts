import { afterEach, expect, test, vi } from 'vitest';
import { exportMp4, frameDurationsUs } from './mp4';

afterEach(() => vi.unstubAllGlobals());

test('frameDurationsUs spans to the next frame and closes at the duration', () => {
  expect(frameDurationsUs([0, 41667, 83333], 125000)).toEqual([41667, 41666, 41667]);
});

test('exportMp4 reports unsupported when VideoEncoder is missing', async () => {
  vi.stubGlobal('VideoEncoder', undefined);
  const r = await exportMp4({ canvas: {} as OffscreenCanvas, frameCount: 0, frameTimes: [], durationUs: 1, draw: () => {} });
  expect(r).toEqual({ ok: false, reason: 'unsupported' });
});

test('exportMp4 reports cancelled when the signal is already aborted', async () => {
  vi.stubGlobal('VideoEncoder', class {});
  const r = await exportMp4({
    canvas: {} as OffscreenCanvas, frameCount: 0, frameTimes: [], durationUs: 1, draw: () => {}, signal: AbortSignal.abort(),
  });
  expect(r).toEqual({ ok: false, reason: 'cancelled' });
});
