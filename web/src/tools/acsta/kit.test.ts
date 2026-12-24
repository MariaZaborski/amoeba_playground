import { expect, test } from 'vitest';
import { readSettings } from '../../core/print/settings';
import { KIT_CHECKS, PROFILES, defaultKit, profileOf, sourceCrop, type ProfileId } from './kit';

const ids = Object.keys(PROFILES) as ProfileId[];

test('a new kit has every file', () => expect(profileOf(defaultKit())).toBe('everything'));

test('each profile is recognised by its own settings, whatever the slot and the shades', () => {
  for (const id of ids) expect(profileOf({ ...defaultKit(), ...PROFILES[id], play: 0.3, whiteShades: true })).toBe(id);
});

test('every profile survives being saved', () => {
  for (const id of ids) {
    const kit = { ...defaultKit(), ...PROFILES[id] };
    expect(readSettings(JSON.stringify(kit), defaultKit(), KIT_CHECKS)).toEqual(kit);
  }
});

test('the drawing is found in its own file, never outside it', () => {
  expect(sourceCrop({ x: 0, y: 0, width: 1, height: 1 }, { width: 4000, height: 3001 })).toEqual({ x: 0, y: 0, width: 4000, height: 3001 });
  expect(sourceCrop({ x: 0.25, y: 0.5, width: 0.5, height: 0.25 }, { width: 4000, height: 3000 })).toEqual({ x: 1000, y: 1500, width: 2000, height: 750 });
  expect(sourceCrop({ x: 0.999, y: 0, width: 0.001, height: 1 }, { width: 10, height: 1 })).toEqual({ x: 9, y: 0, width: 1, height: 1 });
});
