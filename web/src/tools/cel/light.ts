// Transmitted light (透過光): which part of each drawing lets the light through. A color in the drawings marks it, the
// same one in all of them, and paint on a drawing takes the color's place there.
import { placement, type CelProject, type Size } from './project';

type Key = Pick<CelProject, 'lightKey' | 'lightRange'>;

/** How much of each pixel lets light through, 0 to 255: all of it in the key color, less towards the end of the range. */
export function matching(pixels: Uint8ClampedArray, { lightKey, lightRange }: Key): Uint8ClampedArray {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(lightKey.slice(i, i + 2), 16));
  const near = 6 + 120 * lightRange;
  const far = near * 1.5;
  const through = new Uint8ClampedArray(pixels.length / 4);
  for (let i = 0, k = 0; k < through.length; i += 4, k++) {
    if (!pixels[i + 3]) continue;
    const away = Math.hypot(pixels[i] - r, pixels[i + 1] - g, pixels[i + 2] - b);
    if (away < far) through[k] = pixels[i + 3] * Math.min(1, (far - away) / (far - near));
  }
  return through;
}

function context(width: number, height: number) {
  return new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
}

/** The part of a drawing that lets light through, as alpha: its paint, or what is in the key color. */
export function lightMask(image: ImageBitmap, key: Key, paint: OffscreenCanvas | null): OffscreenCanvas {
  if (paint) return paint;
  const g = context(image.width, image.height);
  g.drawImage(image, 0, 0);
  const picture = g.getImageData(0, 0, image.width, image.height);
  matching(picture.data, key).forEach((through, i) => picture.data.set([255, 255, 255, through], 4 * i));
  g.putImageData(picture, 0, 0);
  return g.canvas;
}

const SAMPLES = 256; // on each side
const samples = new WeakMap<ImageBitmap | OffscreenCanvas, Uint8ClampedArray>();

/** Single pixels from all over a picture. They are not averaged, which would mix the key color with its neighbors. */
function sampled(picture: ImageBitmap | OffscreenCanvas): Uint8ClampedArray {
  let data = samples.get(picture);
  if (!data) {
    const g = context(SAMPLES, SAMPLES);
    g.imageSmoothingEnabled = false;
    g.drawImage(picture, 0, 0, SAMPLES, SAMPLES);
    samples.set(picture, (data = g.getImageData(0, 0, SAMPLES, SAMPLES).data));
  }
  return data;
}

/** The share of the finished picture that the light covers in one drawing, as celFrames asks for it. */
export function litShare(p: CelProject, image: ImageBitmap, paint: OffscreenCanvas | null, out: Size): number {
  const through = paint ? sampled(paint).filter((_, i) => i % 4 === 3) : matching(sampled(image), p);
  const { width, height } = placement(p, image, out);
  const share = through.reduce((sum, v) => sum + v, 0) / 255 / through.length;
  return Math.round(Math.min(1, (share * width * height) / (out.width * out.height)) * 10000) / 10000;
}

/** The color of a drawing at a pixel, or null where it is see-through. */
export function colorAt(image: ImageBitmap, x: number, y: number): string | null {
  const g = context(1, 1);
  g.drawImage(image, -Math.floor(x), -Math.floor(y));
  const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data;
  return a < 128 ? null : `#${[r, gr, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
