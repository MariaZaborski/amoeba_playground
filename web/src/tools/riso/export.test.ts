import { expect, test } from 'vitest';
import { exportFormats, exportTiming } from './export';
import { defaultProject } from './project';

const boiling = { ...defaultProject(false), boil: true, fps: 6 };
const still = { ...boiling, boil: false };

test('a still print offers only the PNG of the page', () => {
  expect(exportFormats(still)).toEqual(['frame']);
});

test('a boiling print offers MP4, GIF, frames and the PNG', () => {
  expect(exportFormats(boiling)).toEqual(['mp4', 'gif', 'zip', 'frame']);
});

test('the MP4 repeats the loop to 3 seconds', () => {
  const timing = exportTiming(boiling, 'mp4');
  expect(timing.durationUs).toBe(3_000_000);
  expect(timing.frameTimes).toHaveLength(18);
  expect(timing.boilFrame(5)).toBe(1);
});

test('the GIF holds the 4 frames of the loop once, and loops forever', () => {
  const timing = exportTiming(boiling, 'gif');
  expect(timing.frameTimes).toEqual([0, 166667, 333333, 500000]);
  expect(timing.durationUs).toBe(666667);
  expect([0, 1, 2, 3].map(timing.boilFrame)).toEqual([0, 1, 2, 3]);
});

test('the frames ZIP holds the same 4 frames as the GIF', () => {
  const zip = exportTiming(boiling, 'zip');
  const gif = exportTiming(boiling, 'gif');
  expect({ ...zip, boilFrame: null }).toEqual({ ...gif, boilFrame: null });
});

test('every rate from 2 to 12 frames per second gives a 4-frame loop', () => {
  for (let fps = 2; fps <= 12; fps++) expect(exportTiming({ ...boiling, fps }, 'gif').frameTimes, String(fps)).toHaveLength(4);
});
