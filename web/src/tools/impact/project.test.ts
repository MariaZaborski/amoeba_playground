import { expect, test } from 'vitest';
import type { FrameParams } from '../../core/contract';
import { loopFrameTimes, LOOP_DURATION_US } from '../../core/loop';
import { load } from '../../core/timeline/test-support';
import { DEFAULT_LOOK } from './look';
import { audioGapsFor, centerFromPointer, DEFAULT_SHAKE, frameFromPointer, impactFor, newImpact, newProject, outputDurationUs, outputIndexAt, requestFor } from './project';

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

const clipTiming = { frameTimes: [0, 100_000, 200_000, 300_000], durationUs: 400_000, loops: false };
// Frame 1 held for two extra frames: sources 0 1 1 1 2 3.
const held = [
  [0, 0], [1, 100_000], [1, 200_000], [1, 300_000], [2, 400_000], [3, 500_000],
].map(([source, timeUs]) => ({ source, timeUs }) as FrameParams);

test('requestFor sends shake only when changed, and holds sorted only for clips', () => {
  const imp = { ...newImpact(0), shake: { ...DEFAULT_SHAKE, axis: 'x' as const } };
  const project = { ...newProject([newImpact(0), imp]), holds: [{ at: 200_000, durationUs: 100_000 }, { at: 0, durationUs: 50_000 }] };
  const r = requestFor(project, clipTiming);
  expect('shake' in r.impacts[0]).toBe(false);
  expect(r.impacts[1].shake).toEqual({ strength: 1, length: 1, axis: 'x', rate: 1 });
  expect(r.holds).toEqual([{ at: 0, durationUs: 50_000 }, { at: 200_000, durationUs: 100_000 }]);
  expect('holds' in requestFor(project, stillTiming)).toBe(false);
  expect('holds' in requestFor(newProject(), clipTiming)).toBe(false);
});

test('output duration and output index follow the held frames', () => {
  expect(outputDurationUs(held, clipTiming)).toBe(600_000);
  expect(outputDurationUs(null, clipTiming)).toBe(400_000);
  expect(outputIndexAt(held, clipTiming, 100_000)).toBe(1);
  expect(outputIndexAt(held, clipTiming, 150_000)).toBe(4);
  expect(outputIndexAt(held, clipTiming, 999_999)).toBe(5);
});

test('sound stops after the held frame for as long as its repeats', () => {
  expect(audioGapsFor(held, clipTiming)).toEqual([{ atUs: 200_000, lengthUs: 200_000 }]);
  const lastHeld = [...held.slice(0, 2), ...[[2, 200_000], [3, 300_000], [3, 400_000]].map(([source, timeUs]) => ({ source, timeUs }) as FrameParams)];
  expect(audioGapsFor(lastHeld, clipTiming)).toEqual([{ atUs: 400_000, lengthUs: 100_000 }]);
});

test('frameFromPointer picks the cell under the pointer and clamps to the ruler', () => {
  const rect = { left: 100, width: 480 };
  expect(frameFromPointer(100, rect, 48)).toBe(0);
  expect(frameFromPointer(109.9, rect, 48)).toBe(0);
  expect(frameFromPointer(110, rect, 48)).toBe(1);
  expect(frameFromPointer(579, rect, 48)).toBe(47);
  expect(frameFromPointer(20, rect, 48)).toBe(0);
  expect(frameFromPointer(900, rect, 48)).toBe(47);
});
