import { expect, test } from 'vitest';
import { linkJson, projectFromLink } from './link';
import { defaultProject, type AcstaProject } from './project';

const base = defaultProject(false);
const keychain: AcstaProject = {
  piece: 'keychain',
  size: 55,
  thickness: 3,
  margin: 1.5,
  base: 'rectangle',
  baseWidth: 60,
  baseDepth: 40,
  tab: 18,
  holeAt: 0.42,
  holeDiameter: 4,
  white: 0.2,
  back: 'white',
  lightTurn: 120,
  lightStrength: 1.6,
  tableLight: 1,
  background: 'color',
  backgroundColor: '#1a2b3c',
  frame: '9:16',
  turn: -1.25,
  pitch: 30,
  spinning: false,
};

test.each([['the defaults', base], ['a keychain', keychain]])('%s survive a round trip', (_, p) => {
  expect(projectFromLink(linkJson(p), p === base ? keychain : base)).toEqual(p);
});

test('the link says which tool it is for', () => {
  expect(JSON.parse(linkJson(base))).toMatchObject({ version: 1, tool: 'acsta' });
});

test.each(['not json', '[]', 'null', '{"version":2,"tool":"acsta"}', '{"version":1,"tool":"riso"}', '{"version":1}'])('%s is not an Acsta link', (text) => {
  expect(projectFromLink(text, base)).toBeNull();
});

test.each([
  ['piece', 'badge'],
  ['size', 49],
  ['size', 151],
  ['thickness', '4'],
  ['margin', 0.5],
  ['base', null],
  ['baseWidth', 29],
  ['baseDepth', 101],
  ['tab', 12],
  ['holeAt', 1.1],
  ['holeDiameter', 7],
  ['white', -0.1],
  ['lightTurn', 181],
  ['lightStrength', 2.1],
  ['tableLight', 26],
  ['background', 'room'],
  ['backgroundColor', 'red'],
  ['backgroundColor', '#12345'],
  ['frame', '16:9'],
  ['turn', null],
  ['pitch', 1],
  ['spinning', 1],
])('a bad %s (%s) keeps the value in use', (key, value) => {
  const text = JSON.stringify({ ...JSON.parse(linkJson(base)), [key]: value });
  expect(projectFromLink(text, keychain)).toEqual({ ...base, [key]: keychain[key as keyof AcstaProject] });
});

test('a link cannot start the turn for people who prefer reduced motion', () => {
  const still = defaultProject(true);
  expect(projectFromLink(linkJson(base), still, { reducedMotion: true })?.spinning).toBe(false);
  expect(projectFromLink(linkJson(base), still)?.spinning).toBe(true);
});

test('a turn of many times round is read as the angle it ends at', () => {
  const read = (turn: number) => projectFromLink(JSON.stringify({ version: 1, tool: 'acsta', turn }), defaultProject(true))!.turn;
  expect(read(1 + 6 * Math.PI)).toBeCloseTo(1);
  expect(Math.abs(read(1e300))).toBeLessThan(2 * Math.PI);
});

test("a link leaves the back's own picture out: whoever opens it keeps their back", () => {
  const json = linkJson({ ...defaultProject(true), back: 'own' });
  expect(projectFromLink(json, defaultProject(true))?.back).toBe('same');
  expect(projectFromLink(linkJson({ ...defaultProject(true), back: 'white' }), defaultProject(true))?.back).toBe('white');
});
