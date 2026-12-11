import { expect, test } from 'vitest';
import { acceptClip, closingDurationUs, keptFrameTimes } from './clip';

test('acceptClip takes MP4, MOV, WebM and GIF only', () => {
  expect(['video/mp4', 'video/quicktime', 'video/webm', 'image/gif'].every(acceptClip)).toBe(true);
  expect(acceptClip('image/png')).toBe(false);
  expect(acceptClip('video/x-matroska')).toBe(false);
});

test('keptFrameTimes sorts, shifts to 0 and keeps 10 seconds from the start', () => {
  const starts = [0.08, 0, 0.04, 10.0, 10.04];
  expect(keptFrameTimes(starts, 0)).toEqual({ times: [0, 40000, 80000], first: 0 });
  expect(keptFrameTimes(starts, 40000)).toEqual({ times: [0, 40000, 9960000], first: 0.04 });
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
