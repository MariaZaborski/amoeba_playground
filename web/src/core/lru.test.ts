import { expect, test } from 'vitest';
import { createLru } from './lru';

test('keeps the entries used most recently', () => {
  const lru = createLru<number, string>(2);
  lru.set(1, 'a');
  lru.set(2, 'b');
  expect(lru.get(1)).toBe('a'); // 1 is now the most recent
  lru.set(3, 'c');
  expect(lru.get(2)).toBeUndefined();
  expect(lru.get(1)).toBe('a');
  expect(lru.get(3)).toBe('c');
  expect(lru.size).toBe(2);
  lru.clear();
  expect(lru.size).toBe(0);
});
