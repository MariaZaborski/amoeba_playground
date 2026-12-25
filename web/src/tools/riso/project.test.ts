import { expect, test } from 'vitest';
import { activeInks, applyManga, defaultProject, lastInk, linePlateIndex, lookOf, LOOKS, risoRequest, screenAngles, wearOf, WEARS, type RisoProject } from './project';

const base = (over: Partial<RisoProject> = {}): RisoProject => ({ ...defaultProject(false), ...over });

test('the boil starts off when the person prefers reduced motion', () => {
  expect(defaultProject(true).boil).toBe(false);
  expect(defaultProject(false).boil).toBe(true);
});

test('a new project is the light look on a new page', () => {
  expect(lookOf(defaultProject(false))).toBe('light');
  expect(wearOf(defaultProject(false))).toBe('new');
});

test('looks and wear presets apply and are recognised', () => {
  expect(lookOf(base(LOOKS.heavy))).toBe('heavy');
  expect(wearOf(base(WEARS.battered))).toBe('battered');
  expect(lookOf(base({ grain: 0.31 }))).toBeNull();
});

test('line art goes on the darkest ink by default', () => {
  expect(linePlateIndex(base({ inks: ['fluorescent-pink', 'blue', null] }))).toBe(1);
  expect(linePlateIndex(base({ inks: ['yellow', 'black', 'teal'] }))).toBe(1);
});

test('with one ink, line art prints on it', () => {
  expect(linePlateIndex(base({ inks: ['blue', null, null] }))).toBe(0);
});

test('line art split like any colour has no plate', () => {
  expect(linePlateIndex(base({ linePlate: 'none' }))).toBe(-1);
});

test('a chosen line plate that is not in use has no plate', () => {
  expect(linePlateIndex(base({ inks: ['fluorescent-pink', 'blue', null], linePlate: 2 }))).toBe(-1);
});

test('a chosen line plate counts only the inks in use', () => {
  expect(linePlateIndex(base({ inks: ['fluorescent-pink', null, 'blue'], linePlate: 2 }))).toBe(1);
});

test('the default request', () => {
  expect(risoRequest(defaultProject(false))).toEqual({ version: 1, seed: 1, wearSeed: 1, frames: 4, misregistration: 2, folds: 0, tears: 0, inks: 2, linePlate: 1 });
  expect(risoRequest(defaultProject(true)).frames).toBe(1);
});

test('manga is one black ink with dots on newsprint', () => {
  const m = applyManga(defaultProject(false));
  expect(activeInks(m)).toEqual(['black']);
  expect([m.screen, m.paper]).toEqual(['dots', 'newsprint']);
  expect(lookOf(m)).toBe('light');
});

test('manga keeps line art solid when another slot held it', () => {
  const p = applyManga({ ...defaultProject(false), linePlate: 1 });
  expect(linePlateIndex(p)).toBe(0);
});

test('the darkest ink has dots at 45 degrees and the line art prints last', () => {
  const p = { ...defaultProject(true), inks: ['yellow', 'black', 'fluorescent-pink'] } as RisoProject;
  expect(screenAngles(p).slice(0, 3)).toEqual([15, 45, 75]);
  expect(lastInk(p)).toBe(1);
  expect(lastInk({ ...p, linePlate: 2 })).toBe(2);
  expect(lastInk({ ...p, linePlate: 'none' })).toBe(1);
  expect(screenAngles(applyManga(p))[0]).toBe(45);
});

test('an ink for lines alone is the last one, whatever the line plate was', () => {
  const p = base({ inks: ['yellow', null, 'blue'], lineInk: 'black', linePlate: 'none' });
  expect(activeInks(p)).toEqual(['yellow', 'blue', 'black']);
  expect(linePlateIndex(p)).toBe(2);
  expect(lastInk(p)).toBe(2);
  expect(screenAngles(p).slice(0, 3)).toEqual([75, 45, 0]);
  expect(risoRequest(p).inks).toBe(3);
});
