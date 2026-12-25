import { expect, test } from 'vitest';
import { readSettings } from '../../core/print/settings';
import { INKS } from './inks';
import { KIT_CHECKS, PROFILES, TRIMS, defaultKit, profileOf, risoJob, trimOf, type ProfileId } from './kit';
import { applyManga, defaultProject } from './project';

const ids = Object.keys(PROFILES) as ProfileId[];
const picture = { width: 2480, height: 3508 };
const pages = [{ ...picture, small: { width: 271, height: 384 } }];

test('each profile is recognised by its own settings, whatever the print', () => {
  expect(profileOf(defaultKit())).toBe('everything');
  for (const id of ids) expect(profileOf({ ...defaultKit(), ...PROFILES[id], trimWidth: 100, fill: true, lpi: 43, gain: 0.1, layout: 'sides', rightToLeft: true })).toBe(id);
});

test('every profile survives being saved', () => {
  for (const id of ids) {
    const kit = { ...defaultKit(), ...PROFILES[id] };
    expect(readSettings(JSON.stringify(kit), defaultKit(), KIT_CHECKS)).toEqual(kit);
  }
});

test('a finished size is found by its sides', () => {
  expect(trimOf(defaultKit())).toBe('a4');
  expect(trimOf({ ...defaultKit(), trimWidth: TRIMS.b5.width, trimHeight: TRIMS.b5.height })).toBe('b5');
  expect(trimOf({ ...defaultKit(), trimWidth: 211 })).toBeNull();
});

test('the job has the inks in use with their own densities and the printable area of the sheet', () => {
  const p = { ...defaultProject(true), inks: ['yellow', null, 'blue'], density: [0.5, 0.7, 1.2, 1] } as ReturnType<typeof defaultProject>;
  const job = risoJob(p, defaultKit(), 'x', pages);
  expect(job.inks).toEqual([
    { file: 'yellow', name: 'Yellow', rgb: [255, 232, 0], density: 0.5 },
    { file: 'blue', name: 'Blue', rgb: [0, 120, 191], density: 1.2 },
  ]);
  expect(job.linePlate).toBe(1);
  expect(job.options.printable).toEqual({ width: 277, height: 400 });
});

test('Japanese codes stand in for the names of the inks that have one', () => {
  const files = (codes: boolean) => risoJob({ ...defaultProject(true), inks: ['fluorescent-pink', 'teal', 'black'] }, { ...defaultKit(), codes }, 'x', pages).inks.map((i) => i.file);
  expect(files(false)).toEqual(['fluorescent-pink', 'teal', 'black']);
  expect(files(true)).toEqual(['K-P', 'teal', 'Ku']);
});

test('every ink name fits the 20 letters a file name has for it', () => {
  for (const { id } of INKS) expect(id.length).toBeLessThanOrEqual(20);
});

test('a page without room for marks has none', () => {
  expect(risoJob(applyManga(defaultProject(true)), { ...defaultKit(), page: 'bleed', marks: 'crop' }, 'x', pages).options.marks).toBe('none');
});

test('an ink for lines alone comes last and takes the line art', () => {
  const p = { ...defaultProject(true), lineInk: 'black', density: [1, 1, 1, 0.8], linePlate: 0 } as ReturnType<typeof defaultProject>;
  const job = risoJob(p, defaultKit(), 'x', pages);
  expect(job.inks.map((i) => [i.file, i.density])).toEqual([['fluorescent-pink', 1], ['blue', 1], ['black', 0.8]]);
  expect([job.linePlate, job.linesOnly]).toEqual([2, true]);
});

test('one page is no book, and only a booklet has a reading direction', () => {
  const kit = { ...defaultKit(), rightToLeft: true };
  expect(risoJob(defaultProject(true), kit, 'x', pages).book).toBeNull();
  expect(risoJob(defaultProject(true), kit, 'x', [...pages, ...pages]).book).toEqual({ kind: 'booklet', pages: 2, rightToLeft: true, side: 0 });
  expect(risoJob(defaultProject(true), { ...kit, layout: 'sides' }, 'x', [...pages, ...pages]).book).toEqual({ kind: 'sides', pages: 2, rightToLeft: false, side: 0 });
});
