import { expect, test } from 'vitest';
import vectors from '../../../contract/hash-vectors.json';
import { hash32, signed, unit } from './hash';

test('hash32 matches every contract vector', () => {
  expect(vectors).toHaveLength(6);
  for (const v of vectors) expect(hash32(v.seed, v.a, v.b, v.c)).toBe(v.hash);
});

test('unit of 1944284211 is 0.45268894429318607', () => {
  expect(unit(1944284211)).toBe(0.45268894429318607);
});

test('signed of 3444227619 is 0.6038434668444097', () => {
  expect(signed(3444227619)).toBe(0.6038434668444097);
});
