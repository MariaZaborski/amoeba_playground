import { afterEach, expect, test, vi } from 'vitest';
import { exportAnimated, measureAnimated, sampleIndices, scaledSize } from './animated';
import { loadWriter } from './writer';

afterEach(() => vi.unstubAllGlobals());

test('sampleIndices spreads samples over the animation, ends included', () => {
  expect(sampleIndices(3, 8)).toEqual([0, 1, 2]);
  expect(sampleIndices(100, 4)).toEqual([0, 33, 66, 99]);
});

test('scaledSize rounds and never goes below a pixel', () => {
  expect(scaledSize(1920, 1080, 0.5)).toEqual({ width: 960, height: 540 });
  expect(scaledSize(3, 1, 0.25)).toEqual({ width: 1, height: 1 });
});

// `?inline` gives the module as a data: URL, which Node's fetch can read.
const wasmUrl = Object.values(import.meta.glob('../../wasm-out/amoeba-export.wasm', { query: '?inline', import: 'default' }))[0];
const jsffi = Object.values(import.meta.glob('../../wasm-out/amoeba-export.jsffi.js', { import: 'default' }))[0];

const load = () => loadWriter({ wasmUrl, jsffi });

// A stand-in for the 2D canvas the frames are read back through: it returns the pixels of the frame last drawn.
function fakeCanvas(width: number, height: number) {
  let shown = 0;
  const frame = (k: number) => Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => (i % 4 === 3 ? 255 : (k * 40 + i * 7) % 256));
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { clearRect() {}, drawImage() {}, getImageData: () => ({ data: frame(shown) }) };
      }
    },
  );
  return { canvas: { width, height } as OffscreenCanvas, draw: async (i: number) => void (shown = i) };
}

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const ascii = (b: Uint8Array) => String.fromCharCode(...b);

test.skipIf(!wasmUrl || !jsffi).each(['gif', 'apng'] as const)('a %s comes out of the Haskell module whole', async (format) => {
  const { canvas, draw } = fakeCanvas(6, 4);
  const options = { canvas, frameCount: 3, frameTimes: [0, 100_000, 200_000], durationUs: 300_000, draw, drawAny: draw, format, scale: 1, colors: format === 'gif' ? 16 : 0, dither: true };
  const r = await exportAnimated(options, load);
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  const b = await bytesOf(r.blob);
  if (format === 'gif') {
    expect(ascii(b.slice(0, 6))).toBe('GIF89a');
    expect(b[b.length - 1]).toBe(0x3b);
    expect(r.blob.type).toBe('image/gif');
  } else {
    expect(Array.from(b.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(ascii(b.slice(b.length - 8, b.length - 4))).toBe('IEND');
    expect(ascii(b.slice(37, 41))).toBe('acTL');
  }
});

test.skipIf(!wasmUrl || !jsffi)('measuring gives a whole frame and a change per place', async () => {
  const { canvas, draw } = fakeCanvas(6, 4);
  const samples = await measureAnimated({ canvas, frameCount: 10, drawAny: draw, format: 'apng', scale: 1, colors: 0, dither: false }, load);
  expect(samples).toHaveLength(3);
  for (const s of samples!) expect(s.whole).toBeGreaterThan(s.change);
});

test('a module that does not load reports unsupported', async () => {
  const { canvas, draw } = fakeCanvas(2, 2);
  const r = await exportAnimated(
    { canvas, frameCount: 1, frameTimes: [0], durationUs: 1000, draw, format: 'gif', scale: 1, colors: 8, dither: false },
    () => Promise.reject(new Error('missing')),
  );
  expect(r).toMatchObject({ ok: false, reason: 'unsupported' });
});
