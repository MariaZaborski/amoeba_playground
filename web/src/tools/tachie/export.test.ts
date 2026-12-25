import { expect, test } from 'vitest';
import type { TachieFrame } from '../../core/contract';
import type { Expression } from './drawings';
import { countFrames, fileNames, wantedFiles } from './export';

const expression = (name: string, ...slots: string[]) => ({ name, variants: Object.fromEntries(slots.map((s) => [s, {}])) }) as unknown as Expression;

test('each expression gives a file at rest and, with a mouth, one talking', () => {
  const expressions = [expression('通常', 'closed', 'open'), expression('笑顔', 'halfOpen'), expression('怒り')];
  expect(wantedFiles({ expressions, talking: '発言' }).map((w) => [w.name, w.talks])).toEqual([['通常', false], ['発言', true], ['笑顔', false], ['笑顔_発言', true], ['怒り', false]]);
});

test('file names lose what no system takes, and stay different', () => {
  expect(fileNames([{ name: 'a/b:c' }, { name: 'ABC' }, { name: '  ' }, { name: '笑顔' }], 'png')).toEqual(['abc.png', 'ABC2.png', 'tachie.png', '笑顔.png']);
});

test('frames are counted by what moves in them', () => {
  const frame = (breath: number, eyes: TachieFrame['eyes']): TachieFrame => ({ timeUs: 0, breath, head: 0, lean: 0, wave: 0, eyes, mouth: 'rest' });
  expect(countFrames([frame(0, 'rest'), frame(0.1, 'rest'), frame(0.1, 'half'), frame(0.1, 'full'), frame(0.2, 'full')])).toEqual({ poses: 2, details: 2 });
});
