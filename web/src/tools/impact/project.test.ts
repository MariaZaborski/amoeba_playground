import { expect, test } from 'vitest';
import type { FrameParams } from '../../core/contract';
import { loopFrameTimes, LOOP_DURATION_US } from '../../core/loop';
import { load } from '../../core/timeline/test-support';
import { DEFAULT_LOOK } from './look';
import { centerFromPointer, impactFor, newImpact, newProject, requestFor } from './project';

const stillTiming = { frameTimes: loopFrameTimes(), durationUs: LOOP_DURATION_US, loops: true };

test('a new still project gives the still-sakuga example', () => {
  expect(requestFor(newProject(), stillTiming)).toEqual(load('still-sakuga'));
});

test('requestFor carries every impact, in order, with its sliders and center', () => {
  const a = { ...newImpact(0, [0.2, 0.9]), intensity: 0.3, length: 1 };
  const b = { ...newImpact(500000, [0.7, 0.1]), preset: 'punch' };
  const r = requestFor({ ...newProject([a, b]), intense: true }, stillTiming);
  expect(r.intense).toBe(true);
  expect(r.impacts).toEqual([
    { at: 0, preset: 'sakuga', sliders: { intensity: 0.3, length: 1 }, center: [0.2, 0.9] },
    { at: 500000, preset: 'punch', sliders: { intensity: 0.8, length: 0.5 }, center: [0.7, 0.1] },
  ]);
});

test('newImpact copies the look and the center it is given', () => {
  const center: [number, number] = [0.1, 0.2];
  const imp = newImpact(0, center);
  center[0] = 0.9;
  imp.look.rim = 0.9;
  expect(imp.center).toEqual([0.1, 0.2]);
  expect(DEFAULT_LOOK.rim).not.toBe(0.9);
});

const frame = (impact: number) => ({ impact }) as FrameParams;

test('impactFor picks the owner of the flash, else the latest impact placed before the frame', () => {
  const p = newProject([newImpact(0), newImpact(1_000_000), newImpact(2_000_000)]);
  expect(impactFor(p, frame(2), 0)).toBe(p.impacts[2]);
  expect(impactFor(p, frame(-1), 1_500_000)).toBe(p.impacts[1]);
  expect(impactFor({ ...p, impacts: p.impacts.slice(1) }, frame(-1), 10)).toBe(p.impacts[1]);
  expect(impactFor(newProject([]), frame(-1), 10)).toBeNull();
});

test.each([
  [150, 100, [0.5, 0.5]],
  [-20, 0, [0, 0]],
  [999, 999, [1, 1]],
])('centerFromPointer(%i, %i)', (x, y, out) =>
  expect(centerFromPointer(x, y, { left: 50, top: 50, width: 200, height: 100 })).toEqual(out));
