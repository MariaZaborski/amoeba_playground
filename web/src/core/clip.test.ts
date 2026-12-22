import { expect, test } from 'vitest';
import { acceptClip, clipTooLarge, closingDurationUs, keptBitrate, keptFrameTimes, MAX_CLIP_US } from './clip';

test('acceptClip takes MP4, MOV, WebM and GIF only', () => {
  expect(['video/mp4', 'video/quicktime', 'video/webm', 'image/gif'].every(acceptClip)).toBe(true);
  expect(acceptClip('image/png')).toBe(false);
  expect(acceptClip('video/x-matroska')).toBe(false);
});

test('keptFrameTimes sorts, shifts to 0 and keeps 60 seconds from the start', () => {
  expect(MAX_CLIP_US).toBe(60_000_000);
  const starts = [0.08, 0, 0.04, 60.0, 60.04];
  expect(keptFrameTimes(starts, 0)).toEqual({ times: [0, 40000, 80000], first: 0 });
  expect(keptFrameTimes(starts, 40000)).toEqual({ times: [0, 40000, 59960000], first: 0.04 });
});

test('clips up to 500 MB open; larger files are refused', () => {
  expect(clipTooLarge(500 * 1024 * 1024)).toBe(false);
  expect(clipTooLarge(500 * 1024 * 1024 + 1)).toBe(true);
});

test('keptFrameTimes drops repeated times so they strictly increase', () => {
  expect(keptFrameTimes([0, 0.0000001, 0.04], 0).times).toEqual([0, 40000]);
});

test('keptFrameTimes is empty when nothing falls in the stretch', () => {
  expect(keptFrameTimes([0, 0.04], 5_000_000)).toEqual({ times: [], first: 0 });
});

test('closingDurationUs adds the last frame, or the typical gap when its length is unknown', () => {
  expect(closingDurationUs([0, 40000, 80000], 40000)).toBe(120000);
  expect(closingDurationUs([0, 40000, 80000])).toBe(120000);
  expect(closingDurationUs([0])).toBe(41667);
});

test('keptBitrate counts only the packets of the kept stretch', () => {
  const packets = [
    { timestamp: 0, byteLength: 1_000_000 }, // before the stretch
    { timestamp: 1, byteLength: 50_000 },
    { timestamp: 1.5, byteLength: 75_000 },
    { timestamp: 2, byteLength: 1_000_000 }, // after it
  ];
  expect(keptBitrate(packets, 1, 1_000_000)).toBe(1_000_000);
});
