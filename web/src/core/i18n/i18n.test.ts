import { expect, test } from 'vitest';
import { t } from './index';

test('returns the English text for a known key', () => {
  expect(t('home.title')).toBe('Amoeba Playground');
});

test('returns the key itself for an unknown key', () => {
  expect(t('nope.missing')).toBe('nope.missing');
});
