import { expect, test } from 'vitest';
import { DEFAULT_MASK, borderColor, computeMask, hasTransparency, maskSize } from './mask';

/** A width x height picture: white, with the given pixels set to a colour. */
function picture(width: number, height: number, paint: (x: number, y: number) => [number, number, number, number] | null) {
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const c = paint(x, y);
      if (c) rgba.set(c, (y * width + x) * 4);
    }
  return rgba;
}

const BLACK: [number, number, number, number] = [0, 0, 0, 255];
const at = (mask: Uint8Array, width: number, x: number, y: number) => mask[y * width + x];

/** A closed square outline from 3 to 12 on a 16 x 16 white picture, with an optional gap in its top edge. */
const outline = (gap: boolean) =>
  picture(16, 16, (x, y) => {
    const onEdge = (x === 3 || x === 12) && y >= 3 && y <= 12 ? true : (y === 3 || y === 12) && x >= 3 && x <= 12;
    if (gap && y === 3 && x === 7) return null;
    return onEdge ? BLACK : null;
  });

test('maskSize keeps the aspect and never grows the picture', () => {
  expect(maskSize(1920, 1080)).toEqual({ width: 512, height: 288 });
  expect(maskSize(100, 50)).toEqual({ width: 100, height: 50 });
});

test('the background fill makes the inside of closed line art subject, and the outside background', () => {
  const m = computeMask(outline(false), 16, 16, { ...DEFAULT_MASK, source: 'background', closeGaps: 0 });
  expect(at(m, 16, 7, 7)).toBe(255);
  expect(at(m, 16, 3, 7)).toBe(255);
  expect(at(m, 16, 0, 0)).toBe(0);
  expect(at(m, 16, 14, 7)).toBe(0);
});

test('without gap closing, a gap lets the background in; closing it keeps the inside as subject', () => {
  const open = computeMask(outline(true), 16, 16, { ...DEFAULT_MASK, source: 'background', closeGaps: 0 });
  expect(at(open, 16, 7, 7)).toBe(0);
  const closed = computeMask(outline(true), 16, 16, { ...DEFAULT_MASK, source: 'background', closeGaps: 1 });
  expect(at(closed, 16, 7, 7)).toBe(255);
  expect(at(closed, 16, 0, 0)).toBe(0);
  expect(at(closed, 16, 14, 14)).toBe(0);
});

test('auto uses the alpha channel when the picture has transparency', () => {
  const rgba = picture(4, 1, (x) => (x < 2 ? [255, 255, 255, 0] : null));
  expect(hasTransparency(rgba)).toBe(true);
  expect([...computeMask(rgba, 4, 1, DEFAULT_MASK)]).toEqual([0, 0, 255, 255]);
});

test('luma picks dark pixels, or bright ones when inverted', () => {
  const rgba = picture(3, 1, (x) => [x * 120, x * 120, x * 120, 255]);
  expect([...computeMask(rgba, 3, 1, { ...DEFAULT_MASK, source: 'luma', luma: 0.5 })]).toEqual([255, 255, 0]);
  expect([...computeMask(rgba, 3, 1, { ...DEFAULT_MASK, source: 'luma', luma: 0.5, lumaInvert: true })]).toEqual([0, 0, 255]);
});

test('all makes every pixel subject', () => {
  expect([...computeMask(picture(2, 2, () => null), 2, 2, { ...DEFAULT_MASK, source: 'all' })]).toEqual([255, 255, 255, 255]);
});

test('borderColor is the median of the opaque border', () => {
  const rgba = picture(4, 4, (x, y) => (x === 0 && y === 0 ? BLACK : [10, 20, 30, 255]));
  expect(borderColor(rgba, 4, 4)).toEqual([10, 20, 30]);
});
