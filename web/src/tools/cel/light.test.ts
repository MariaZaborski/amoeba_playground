import { expect, test } from 'vitest';
import { matching } from './light';

const px = (...colors: number[][]) => new Uint8ClampedArray(colors.flat());

test('the key color lets all the light through, others none, and a see-through pixel none', () => {
  const pixels = px([255, 240, 80, 255], [28, 20, 22, 255], [255, 240, 80, 0], [255, 240, 80, 100]);
  expect([...matching(pixels, { lightKey: '#fff050', lightRange: 0.1 })]).toEqual([255, 0, 0, 100]);
});

test('a wider range takes in more, and never less', () => {
  const pixels = px(...Array.from({ length: 40 }, (_, i) => [255 - 5 * i, 240 - 5 * i, 80, 255]));
  const at = (lightRange: number) => [...matching(pixels, { lightKey: '#fff050', lightRange })];
  for (const [narrow, wide] of [[0, 0.2], [0.2, 0.5], [0.5, 1]]) {
    const [a, b] = [at(narrow), at(wide)];
    expect(a.every((v, i) => v <= b[i])).toBe(true);
    expect(b.filter(Boolean).length).toBeGreaterThan(a.filter(Boolean).length);
  }
});
