import { expect, test } from 'vitest';
import { labelsFor, readName, slotByPlace, sortFiles } from './names';

test.each([
  ['アオイ.png', null],
  ['アオイ_通常.png', null],
  ['アオイ_目閉じ.png', 'closed'],
  ['アオイ 閉眼.webp', 'closed'],
  ['aoi_eyes_closed.png', 'closed'],
  ['aoi-blink.png', 'closed'],
  ['目パチ.png', 'closed'],
  ['アオイ_半目.png', 'halfClosed'],
  ['half-closed.png', 'halfClosed'],
  ['アオイ_口開け.png', 'open'],
  ['口パク.png', 'open'],
  ['aoi_mouth_open.png', 'open'],
  ['aoi_talk.png', 'open'],
  ['口半開き.png', 'halfOpen'],
  ['aoi_half_open.png', 'halfOpen'],
  ['aoi_open.png', 'open'],
  ['アオイ_目開け口閉じ.png', null],
])('%s is %s', (name, slot) => expect(readName(name).slot).toBe(slot));

const files = (...names: string[]) => names.map((name) => ({ name }));
const names = (groups: Partial<Record<string, { name: string }>>[]) => groups.map((g) => Object.fromEntries(Object.entries(g).map(([slot, f]) => [slot, f!.name])));

test('files opened together find their expression and their place', () => {
  const { groups, left } = sortFiles(files('a_笑顔_口開け.png', 'a_笑顔.png', 'a_通常.png', 'a_通常_目閉じ.png', 'a_笑顔_目閉じ.png', 'a_通常_口開け.png'));
  expect(names(groups)).toEqual([
    { base: 'a_通常.png', closed: 'a_通常_目閉じ.png', open: 'a_通常_口開け.png' },
    { base: 'a_笑顔.png', open: 'a_笑顔_口開け.png', closed: 'a_笑顔_目閉じ.png' },
  ]);
  expect(left).toEqual([]);
});

test('a second file for a place is left over, and variants alone come without a base', () => {
  expect(sortFiles(files('a.png', 'a_blink.png', 'a_閉眼.png')).left).toEqual([{ name: 'a_閉眼.png' }]);
  expect(sortFiles(files('a_blink.png')).groups).toEqual([{ closed: { name: 'a_blink.png' } }]);
});

test('labels keep the words that the first name does not have', () => {
  expect(labelsFor(['aoi_通常.png', 'aoi_笑顔.png', 'aoi 怒り 強.png', 'x.png'], '通常')).toEqual(['通常', '笑顔', '怒り強', 'x']);
});

test('a nameless variant goes where it changes the drawing', () => {
  const at = (x: number, y: number) => ({ box: [x, y, 20, 10] as [number, number, number, number] });
  expect(slotByPlace([at(30, 60), at(70, 60)], 0, 100)).toBe('closed');
  expect(slotByPlace([at(50, 80)], 0, 100)).toBe('open');
  expect(slotByPlace([at(30, 60), at(50, 80)], 0, 100)).toBeNull();
  expect(slotByPlace([], 0, 100)).toBeNull();
});
