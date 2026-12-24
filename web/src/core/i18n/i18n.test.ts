import { expect, test } from 'vitest';
import en from './en.json';
import ja from './ja.json';
import { chooseLang, t } from './index';

test('returns the English text for a known key', () => {
  expect(t('home.title')).toBe('Amoeba Playground');
});

test('returns the key itself for an unknown key', () => {
  expect(t('nope.missing')).toBe('nope.missing');
});

const placeholders = (s: string) => (s.match(/\{[a-z]+\}/gi) ?? []).sort();

test('the Japanese catalog has every English key and no other', () => {
  expect(Object.keys(ja).sort()).toEqual(Object.keys(en).sort());
});

test('each Japanese text keeps the placeholders of its English text', () => {
  for (const [key, text] of Object.entries(en)) expect(placeholders(ja[key as keyof typeof ja]), key).toEqual(placeholders(text));
});

test('unchecked Japanese opens when the address or a saved choice asks for it, not for the browser alone', () => {
  expect(chooseLang('', null, ['ja-JP'], false)).toBe('en');
  expect(chooseLang('', 'ja', [], false)).toBe('ja');
  expect(chooseLang('?lang=ja', null, [], false)).toBe('ja');
});

test('checked Japanese follows the address, then the saved choice, then the browser', () => {
  expect(chooseLang('?lang=en', 'ja', ['ja'], true)).toBe('en');
  expect(chooseLang('', 'en', ['ja-JP'], true)).toBe('en');
  expect(chooseLang('', null, ['ja-JP', 'en'], true)).toBe('ja');
  expect(chooseLang('', null, ['fr', 'en-US', 'ja'], true)).toBe('en');
  expect(chooseLang('', null, ['fr'], true)).toBe('en');
});

test('the English texts spell "color" one way', () => {
  expect(Object.entries(en).filter(([, text]) => /colour/i.test(text))).toEqual([]);
});
