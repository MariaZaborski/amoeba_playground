import { expect, test } from 'vitest';
import { linkJson, projectFromLink } from './link';
import { WEARS, LOOKS, applyManga, defaultProject, type RisoProject } from './project';

const base = defaultProject(false);
const battered: RisoProject = {
  ...base,
  ...LOOKS.heavy,
  ...WEARS.battered,
  inks: ['fluorescent-pink', 'teal', 'black'],
  lineInk: 'federal-blue',
  density: [1.2, 0.4, 1, 0.9],
  linePlate: 2,
  screen: 'dots',
  screenSize: 9.5,
  paper: 'kraft',
  binding: 'right',
  background: 'transparent',
  boil: false,
  fps: 11,
  seed: 4294967295,
  wearSeed: 0,
};

test.each([
  ['the defaults', base],
  ['manga', applyManga(base)],
  ['a battered three-ink print', battered],
])('%s survive a round trip', (_, p) => {
  expect(projectFromLink(linkJson(p), defaultProject(true))).toEqual(p);
});

test('the link says which tool it is for', () => {
  expect(JSON.parse(linkJson(base))).toMatchObject({ version: 1, tool: 'riso' });
});

test('text that is not JSON gives null', () => {
  expect(projectFromLink('not json', base)).toBeNull();
});

test('a link from a newer version gives null', () => {
  expect(projectFromLink('{"version":2,"tool":"riso"}', base)).toBeNull();
});

test('an Impact Frames link gives null', () => {
  expect(projectFromLink('{"version":1,"intense":false,"impacts":[]}', base)).toBeNull();
});

test('JSON that is not an object gives null', () => {
  expect(projectFromLink('[1,2]', base)).toBeNull();
  expect(projectFromLink('null', base)).toBeNull();
});

test('bad fields keep the base value and good ones apply', () => {
  const p = projectFromLink('{"version":1,"tool":"riso","folds":7,"inks":["nope",null,null],"seed":-1,"grain":0.5}', battered);
  expect(p).toEqual({ ...battered, grain: 0.5, machine: 0, lineInk: null });
});

test('the first ink cannot be empty', () => {
  expect(projectFromLink('{"version":1,"tool":"riso","inks":[null,"blue",null]}', base)?.inks).toEqual(base.inks);
});

test('a line plate on an empty slot falls back to the darkest ink', () => {
  expect(projectFromLink('{"version":1,"tool":"riso","inks":["blue",null,null],"linePlate":2}', base)?.linePlate).toBe('darkest');
});

test('fractional seeds and numbers past the sliders are refused', () => {
  const p = projectFromLink('{"version":1,"tool":"riso","seed":1.5,"wearSeed":4294967296,"fps":30,"density":[1,2,1,1],"misregistration":-1}', base);
  expect(p).toEqual({ ...base, machine: 0 });
});

test('a link does not start the boil for a person who prefers reduced motion', () => {
  const json = linkJson({ ...base, boil: true });
  expect(projectFromLink(json, defaultProject(true), { reducedMotion: true })?.boil).toBe(false);
});

test('a link from before the machine marks has none', () => {
  const { machine, ...old } = JSON.parse(linkJson(base));
  expect(machine).toBeGreaterThan(0);
  expect(projectFromLink(JSON.stringify(old), base)?.machine).toBe(0);
});

test('a link from before there was a line ink has none, and keeps its densities', () => {
  const { lineInk: _none, ...old } = { ...battered, density: [1.2, 0.4, 1] };
  const p = projectFromLink(JSON.stringify({ version: 1, tool: 'riso', ...old }), { ...battered, lineInk: 'black' })!;
  expect(p.lineInk).toBeNull();
  expect(p.density).toEqual([1.2, 0.4, 1, 1]);
});
