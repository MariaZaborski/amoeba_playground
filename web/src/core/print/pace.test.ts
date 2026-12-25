import { expect, test } from 'vitest';
import { costOf, paceAfter, shareDone } from './pace';

const files = ['x_1_blue.pdf', 'x_1_blue.psd', 'x_1_blue.png', 'x_all-inks.pdf', 'x_proof.png', 'x_steps.pdf', 'x_info.txt'];

test('the share only grows, from nothing to all, however slow a file is', () => {
  let last = shareDone(files, 0, 0, 100);
  expect(last).toBe(0);
  for (let done = 0; done < files.length; done++)
    for (const inFile of [0, 50, 500, 1000, 5000, 1e6]) {
      const share = shareDone(files, done, inFile, 100);
      expect(share).toBeGreaterThanOrEqual(last);
      expect(share).toBeLessThanOrEqual(1);
      last = share;
    }
  expect(shareDone(files, files.length, 0, 100)).toBe(1);
});

test('the bar moves inside a file', () => {
  expect(shareDone(files, 0, 500, 100)).toBeGreaterThan(shareDone(files, 0, 200, 100));
});

test('a page separation counts for more than a sheet of facts', () => {
  expect(costOf('x_1_blue.pdf')).toBeGreaterThan(costOf('x_1_blue.png'));
  expect(costOf('x_1_blue.png')).toBeGreaterThan(costOf('x_info.txt'));
});

test('the pace is learned from the files that are done', () => {
  expect(paceAfter(files, 0, 0, 1500)).toBe(1500);
  expect(paceAfter(files, 1, 5000, 1500)).toBe(500);
  expect(paceAfter(['a_info.txt', 'a.png'], 1, 900, 1500)).toBe(1500);
});
