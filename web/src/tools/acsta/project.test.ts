import { expect, test } from 'vitest';
import { defaultProject, frameSize, plateRequest, stepTo } from './project';

const base = defaultProject(false);
const grid = { gridWidth: 440, gridHeight: 220 };

test('a new project is a standee turning on the cutting mat', () => {
  expect(base).toEqual({
    piece: 'standee',
    size: 100,
    thickness: 3,
    margin: 2.8,
    base: 'oval',
    baseWidth: 0,
    baseDepth: 0,
    tab: 0,
    holeAt: 0,
    holeDiameter: 3,
    white: 1,
    back: 'same',
    lightTurn: -38,
    lightStrength: 1,
    tableLight: 10,
    background: 'mat',
    backgroundColor: '#e8e2da',
    frame: 'square',
    turn: 0.5,
    pitch: 13,
    spinning: true,
  });
});

test('the turn starts off for people who prefer reduced motion', () => {
  expect(defaultProject(true)).toEqual({ ...base, spinning: false });
});

test('a standee is cut without a hole and a keychain with one', () => {
  expect(plateRequest({ ...base, size: 110 }, grid)).toEqual({ version: 1, piece: 'standee', width: 440, height: 220, mmPerCell: 0.25, margin: 2.8, hole: null });
  expect(plateRequest({ ...base, piece: 'keychain', holeAt: 0.3, holeDiameter: 5 }, grid)).toMatchObject({ piece: 'keychain', hole: { at: 0.3, diameter: 5 } });
});

test('a shop that says so gets its own tab and base', () => {
  const own = { ...base, tab: 18, baseWidth: 60, baseDepth: 40 } as const;
  expect(plateRequest(own, grid)).toMatchObject({ tab: 18, base: { width: 60, depth: 40 } });
  expect(plateRequest({ ...own, piece: 'keychain' }, grid)).not.toHaveProperty('tab');
  expect(plateRequest({ ...own, piece: 'keychain' }, grid)).not.toHaveProperty('base');
});

test('only what changes the cut changes the request', () => {
  const same = { ...base, thickness: 8, base: 'rounded', white: 0, lightTurn: 90, lightStrength: 0, tableLight: 1, background: 'transparent', frame: '9:16', turn: 2, pitch: 40, spinning: false, holeAt: 0.5 } as const;
  expect(plateRequest(same, grid)).toEqual(plateRequest(base, grid));
});

test('frames are 1080 pixels on their shorter side', () => {
  expect(frameSize('square')).toEqual({ width: 1080, height: 1080 });
  expect(frameSize('4:5')).toEqual({ width: 1080, height: 1350 });
  expect(frameSize('9:16')).toEqual({ width: 1080, height: 1920 });
});

test('undo leaves the piece at the angle on screen unless the step turned it', () => {
  const now = { ...base, size: 80, turn: 9, pitch: 30 };
  expect(stepTo({ ...base, size: 70 }, { ...base, size: 80 }, now)).toEqual({ ...base, size: 70, turn: 9, pitch: 30 });
  expect(stepTo({ ...base, turn: 1 }, { ...base, turn: 2 }, now)).toEqual({ ...base, turn: 1 });
});
