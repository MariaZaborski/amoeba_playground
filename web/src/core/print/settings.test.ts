import { expect, test } from 'vitest';
import { isBoolean, matches, numberIn, readSettings, someOf } from './settings';

const defaults = { dpi: 350, spots: false, files: ['art'] };
const checks = { dpi: numberIn(150, 1200), spots: isBoolean, files: someOf(['art', 'info']) };

test('settings come back as they were saved', () => {
  const saved = { dpi: 600, spots: true, files: ['info'] };
  expect(readSettings(JSON.stringify(saved), defaults, checks)).toEqual(saved);
});

test('a bad or missing field keeps its default, and garbage keeps them all', () => {
  expect(readSettings('{"dpi":9,"spots":true,"files":["virus"],"extra":1}', defaults, checks)).toEqual({ ...defaults, spots: true });
  for (const text of [null, '', 'null', '7', '{']) expect(readSettings(text, defaults, checks)).toEqual(defaults);
});

test('a profile matches whatever else is set, with its files in any order', () => {
  expect(matches({ ...defaults, files: ['info', 'art'] }, { dpi: 350, files: ['art', 'info'] })).toBe(true);
  expect(matches(defaults, { files: ['art', 'info'] })).toBe(false);
});
