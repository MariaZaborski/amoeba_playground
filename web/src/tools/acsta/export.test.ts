import { expect, test } from 'vitest';
import { exportFormats, exportTiming } from './export';
import { defaultProject } from './project';

const base = defaultProject(false);

test('a transparent background exports only to formats that keep partly transparent pixels', () => {
  expect(exportFormats(base)).toEqual(['mp4', 'gif', 'zip', 'frame']);
  expect(exportFormats({ ...base, background: 'color' })).toEqual(['mp4', 'gif', 'zip', 'frame']);
  expect(exportFormats({ ...base, background: 'transparent' })).toEqual(['apng', 'zip', 'frame']);
});

test.each([['mp4', 180], ['gif', 90], ['apng', 90], ['zip', 90]] as const)('%s holds one full turn in %i frames over 6 seconds', (format, frames) => {
  const { frameTimes, durationUs, turnAt } = exportTiming({ ...base, turn: 1.25 }, format);
  expect(frameTimes).toHaveLength(frames);
  expect(durationUs).toBe(6_000_000);
  expect(turnAt(0)).toBe(1.25);
  expect(turnAt(frames)).toBeCloseTo(1.25 + 2 * Math.PI, 12);
  expect(turnAt(8) - turnAt(7)).toBeCloseTo((2 * Math.PI) / frames, 12);
});
