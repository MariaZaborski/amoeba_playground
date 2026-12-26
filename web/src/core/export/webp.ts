// Animated WebP: the browser encodes each frame as a still, and this file puts the stills into one animation (the
// WebP container: a RIFF file of VP8X, ANIM and one ANMF for each frame). Safari cannot encode WebP.
import { pixelReader } from './animated';
import { frameDurationsUs, type ExportOptions, type ExportResult } from './mp4';

export interface WebpOptions extends Pick<ExportOptions, 'canvas' | 'frameCount' | 'frameTimes' | 'durationUs' | 'draw' | 'onProgress' | 'signal'> {
  /** 0 to 1. */
  quality: number;
  /** Output size as a share of the canvas; the whole canvas when left out. */
  scale?: number;
}

export interface WebpFrame { x: number; y: number; width: number; height: number; durationMs: number; still: Uint8Array }

let known: Promise<boolean> | null = null;

/** Whether this browser encodes WebP. */
export function encodesWebp(): Promise<boolean> {
  known ??= (async () => {
    const canvas = new OffscreenCanvas(2, 2);
    canvas.getContext('2d'); // a canvas without one has nothing to encode
    return (await canvas.convertToBlob({ type: 'image/webp' })).type === 'image/webp';
  })().catch(() => false);
  return known;
}

const tag = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

/** A still's own picture data: its alpha and color chunks, without the still's container. */
export function pictureChunks(still: Uint8Array): Uint8Array {
  const view = new DataView(still.buffer, still.byteOffset, still.length);
  const kept: Uint8Array[] = [];
  for (let at = 12; at + 8 <= still.length; ) {
    const size = view.getUint32(at + 4, true);
    const next = at + 8 + size + (size % 2);
    if (['ALPH', 'VP8 ', 'VP8L'].includes(tag(still, at))) kept.push(still.subarray(at, next));
    at = next;
  }
  return join(kept);
}

function join(parts: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
  return all;
}

function chunk(name: string, ...body: Uint8Array[]): Uint8Array {
  const data = join(body);
  const out = new Uint8Array(8 + data.length + (data.length % 2));
  out.set(new TextEncoder().encode(name));
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}

/** Little-endian numbers of so many bytes each. */
const numbers = (...pairs: [value: number, bytes: number][]) => Uint8Array.from(pairs.flatMap(([value, bytes]) => Array.from({ length: bytes }, (_, k) => (value >>> (8 * k)) & 255)));

/** An endless animation with transparency. Each frame replaces its rectangle, whose corner lies on even pixels. */
export function animatedWebp(width: number, height: number, frames: WebpFrame[]): Uint8Array {
  const [animated, transparent, replaces] = [0x02, 0x10, 0x02];
  const body = join([
    new TextEncoder().encode('WEBP'),
    chunk('VP8X', numbers([animated | transparent, 4], [width - 1, 3], [height - 1, 3])),
    chunk('ANIM', numbers([0, 4], [0, 2])),
    ...frames.map((f) => chunk('ANMF', numbers([f.x / 2, 3], [f.y / 2, 3], [f.width - 1, 3], [f.height - 1, 3], [f.durationMs, 3], [replaces, 1]), pictureChunks(f.still))),
  ]);
  return join([new TextEncoder().encode('RIFF'), numbers([body.length, 4]), body]);
}

/** The rectangle of pixels that differ, its corner on even pixels; one pixel when none do. */
export function changed(a: Uint8ClampedArray, b: Uint8ClampedArray, width: number, height: number): { x: number; y: number; width: number; height: number } {
  const [p, q] = [new Uint32Array(a.buffer), new Uint32Array(b.buffer)];
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (p[y * width + x] !== q[y * width + x]) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = y;
      }
  if (x1 < 0) return { x: 0, y: 0, width: 1, height: 1 };
  [x0, y0] = [x0 & ~1, y0 & ~1];
  return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

export async function exportWebp(options: WebpOptions): Promise<ExportResult> {
  const { canvas, frameCount, frameTimes, durationUs, draw, quality, scale = 1, onProgress, signal } = options;
  if (!(await encodesWebp())) return { ok: false, reason: 'unsupported' };
  try {
    const { size, read } = pixelReader(canvas, scale);
    const ends = frameDurationsUs(frameTimes, durationUs).reduce<number[]>((sums, d) => [...sums, (sums.at(-1) ?? 0) + d], []);
    const frames: WebpFrame[] = [];
    let before: Uint8ClampedArray | null = null;
    let bytes = 0;
    for (let i = 0; i < frameCount; i++) {
      if (signal?.aborted) return { ok: false, reason: 'cancelled' };
      await draw(i);
      const pixels = read();
      const box = before ? changed(before, pixels, size.width, size.height) : { x: 0, y: 0, ...size };
      const part = new OffscreenCanvas(box.width, box.height);
      part.getContext('2d')!.putImageData(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, size.width, size.height), -box.x, -box.y);
      const still = new Uint8Array(await (await part.convertToBlob({ type: 'image/webp', quality })).arrayBuffer());
      const start = i ? Math.round(ends[i - 1] / 1000) : 0;
      frames.push({ ...box, durationMs: Math.max(1, Math.round(ends[i] / 1000) - start), still });
      before = pixels;
      bytes += still.length;
      onProgress?.(i + 1, frameCount, bytes);
    }
    return { ok: true, blob: new Blob([animatedWebp(size.width, size.height, frames) as BlobPart], { type: 'image/webp' }) };
  } catch (e) {
    return { ok: false, reason: 'failed', detail: String(e) };
  }
}
