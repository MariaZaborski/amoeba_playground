// The artist's lineart: opened at its own size where the graphics card allows it, and how its line is read.
import type { BarrierRequest, BarrierResult } from '../../core/contract';
import { fullSize, probeSize } from '../../core/still';

export interface Lineart {
  picture: OffscreenCanvas;
  width: number;
  height: number;
  reading: BarrierRequest['reading'];
  /** Whether the picture was larger than the page can paint at. */
  reduced: boolean;
}

const SMALLEST = 32;
/** With fewer see-through pixels than this, a picture counts as opaque. */
const SEE_THROUGH = 0.01;

/** The size a lineart is opened at, or null when it is too small to paint in. */
export function lineartSize(size: { width: number; height: number }, maxSide: number): { width: number; height: number; reduced: boolean } | null {
  return Math.min(size.width, size.height) < SMALLEST ? null : fullSize(size, maxSide);
}

/** By alpha for lineart on a transparent background, by darkness for a scan or a JPEG. */
export function readingOf(rgba: Uint8ClampedArray): BarrierRequest['reading'] {
  let clear = 0;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 128) clear++;
  return clear >= SEE_THROUGH * (rgba.length / 4) ? 'alpha' : 'luminance';
}

/** Opens a file; 'small' when it is too small to paint in. Rejects when it cannot be read. */
export async function openLineart(file: File, maxSide: number): Promise<Lineart | 'small'> {
  const size = lineartSize(await probeSize(file), maxSide);
  if (!size) return 'small';
  const { width, height, reduced } = size;
  const image = await createImageBitmap(file, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' });
  const picture = new OffscreenCanvas(width, height);
  const context = picture.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  image.close();
  return { picture, width, height, reading: readingOf(context.getImageData(0, 0, width, height).data), reduced };
}

export const pixelsOf = (l: Lineart): Uint8ClampedArray => l.picture.getContext('2d')!.getImageData(0, 0, l.width, l.height).data;

/** What the page tells the artist about the walls: nearly no cell is left to paint, or nothing holds the water, for want of lines or because all of them leak. */
export function trouble(result: BarrierResult & { ok: true }, mask: Uint8Array, leak: number): 'dark' | 'noLines' | 'allLeaks' | null {
  if (result.walls >= 0.98 * mask.length) return 'dark';
  if (mask.some((v) => v > 0)) return null;
  return leak > 0 ? 'allLeaks' : 'noLines';
}

/** A lineart fitted onto a sheet of another size, in its middle. */
export function placedOn(l: Lineart, sheet: { width: number; height: number }): Lineart {
  const { x, y, width, height } = fitted(l, sheet);
  const picture = new OffscreenCanvas(sheet.width, sheet.height);
  const context = picture.getContext('2d', { willReadFrequently: true })!;
  if (l.reading === 'luminance') {
    context.fillStyle = '#fff'; // around an opaque picture, or its edge would read as a line
    context.fillRect(0, 0, sheet.width, sheet.height);
  }
  context.imageSmoothingQuality = 'high';
  context.drawImage(l.picture, x, y, width, height);
  return { picture, width: sheet.width, height: sheet.height, reading: l.reading, reduced: l.reduced };
}

/** Where a picture lies on a sheet when it is as large as fits, in the middle. */
export function fitted(size: { width: number; height: number }, sheet: { width: number; height: number }): { x: number; y: number; width: number; height: number } {
  const scale = Math.min(sheet.width / size.width, sheet.height / size.height);
  const [width, height] = [Math.round(size.width * scale), Math.round(size.height * scale)];
  return { x: Math.round((sheet.width - width) / 2), y: Math.round((sheet.height - height) / 2), width, height };
}
