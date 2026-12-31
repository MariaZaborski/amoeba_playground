// The artist's lineart: opened at its own size where the graphics card allows it, and how its line is read.
import type { BarrierRequest, BarrierResult } from '../../core/contract';
import { probeSize } from '../../core/still';

export interface Lineart {
  picture: OffscreenCanvas;
  width: number;
  height: number;
  reading: BarrierRequest['reading'];
  /** Whether the picture was larger than the page can paint at. */
  reduced: boolean;
}

const SMALLEST = 32;
const LONGEST = 4096;
/** iPhones refuse canvases with more pixels than this. */
const MOST_PIXELS = 16_000_000;
/** With fewer see-through pixels than this, a picture counts as opaque. */
const SEE_THROUGH = 0.01;

/** The size a lineart is opened at, or null when it is too small to paint in. */
export function lineartSize({ width, height }: { width: number; height: number }, maxSide: number): { width: number; height: number; reduced: boolean } | null {
  if (Math.min(width, height) < SMALLEST) return null;
  const scale = Math.min(1, Math.min(LONGEST, maxSide) / Math.max(width, height), Math.sqrt(MOST_PIXELS / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)), reduced: scale < 1 };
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
