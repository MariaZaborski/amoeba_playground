import { expect, test } from 'vitest';

const pages = import.meta.glob<string>('../**/*.svelte', { query: '?raw', import: 'default', eager: true });

// A label names the first control inside it, and <output> counts as one: the slider after it would go unnamed.
test('no label holds an <output>, which would take the name of its slider', () => {
  expect(Object.keys(pages).length).toBeGreaterThan(5);
  const wrong = Object.entries(pages).flatMap(([path, text]) => [...text.matchAll(/<label[^]*?<\/label>/g)].filter(([label]) => label.includes('<output')).map(() => path));
  expect(wrong).toEqual([]);
});
