// Animated GIF and APNG export. The files are written by the Haskell module amoeba-export (writer.ts), loaded only on
// the first GIF or APNG export; this file draws each frame, reads its pixels back at the chosen size and hands them
// over.
import { frameDurationsUs, type ExportOptions, type ExportResult } from './mp4';
import { startWriter, type Writer } from './writer';

export type AnimatedFormat = 'gif' | 'apng';

export interface AnimatedOptions extends Pick<ExportOptions, 'canvas' | 'frameCount' | 'frameTimes' | 'durationUs' | 'draw' | 'onProgress' | 'signal'> {
  format: AnimatedFormat;
  /** Output size as a share of the canvas: 1, 0.5 or 0.25. */
  scale: number;
  /** Palette size, 2 to 256; 0 keeps APNG lossless. GIF always has a palette. */
  colors: number;
  dither: boolean;
  /** APNG: takes longer over a smaller file. */
  small?: boolean;
  /** Draws any frame, in any order; used to sample frames for the palette before the frames are written. */
  drawAny?: (index: number) => Promise<void>;
}

/** The largest GIF or APNG made in the browser's memory. */
export const MAX_ANIMATED_BYTES = 1024 ** 3;

/** Gives the writer; the tests load the module without a worker. */
export type LoadWriter = () => Promise<Writer>;

/** A writer in a worker of its own, started by its first use. Files written with different ones are made side by side. */
export function ownWriter(): LoadWriter {
  let started: Promise<Writer> | null = null;
  return () => {
    if (!started) {
      started = startWriter();
      started.catch(() => (started = null)); // a failed load is tried again next time
    }
    return started;
  };
}

const sharedWriter = ownWriter();

/** Output size for a scale, never below one pixel. */
export function scaledSize(width: number, height: number, scale: number): { width: number; height: number } {
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Up to `count` frame indices spread evenly over the animation, first and last included. */
export function sampleIndices(frameCount: number, count: number): number[] {
  if (frameCount <= count) return Array.from({ length: frameCount }, (_, i) => i);
  return Array.from({ length: count }, (_, k) => Math.round((k * (frameCount - 1)) / (count - 1)));
}

// A writer makes one file at a time: exports and estimates wait their turn.
const queues = new WeakMap<LoadWriter, Promise<unknown>>();
function exclusive<T>(load: LoadWriter, f: () => Promise<T>): Promise<T> {
  const run = (queues.get(load) ?? Promise.resolve()).then(f);
  queues.set(load, run.catch(() => {}));
  return run;
}

/** Reads the canvas back as RGBA at the output size. */
export function pixelReader(canvas: HTMLCanvasElement | OffscreenCanvas, scale: number) {
  const size = scaledSize(canvas.width, canvas.height, scale);
  const reader = new OffscreenCanvas(size.width, size.height).getContext('2d', { willReadFrequently: true })!;
  reader.imageSmoothingQuality = 'high';
  return {
    size,
    read: () => {
      reader.clearRect(0, 0, size.width, size.height);
      reader.drawImage(canvas, 0, 0, size.width, size.height);
      return reader.getImageData(0, 0, size.width, size.height).data;
    },
  };
}

function settingsJson(o: Pick<AnimatedOptions, 'format' | 'colors' | 'dither' | 'small'>, size: { width: number; height: number }, frames: number): string {
  return JSON.stringify({ format: o.format, width: size.width, height: size.height, frames, colors: o.format === 'gif' ? Math.max(2, o.colors) : o.colors, dither: o.dither, small: o.small ?? false });
}

export function exportAnimated(options: AnimatedOptions, load: LoadWriter = sharedWriter): Promise<ExportResult> {
  return exclusive(load, () => writeAnimated(options, load));
}

async function writeAnimated(options: AnimatedOptions, load: LoadWriter): Promise<ExportResult> {
  const { canvas, frameCount, frameTimes, durationUs, draw, drawAny, format, scale, colors, onProgress, signal } = options;
  if (signal?.aborted) return { ok: false, reason: 'cancelled' };
  let writer: Writer;
  try {
    writer = await load();
  } catch (e) {
    return { ok: false, reason: 'unsupported', detail: e instanceof Error ? e.message : String(e) };
  }
  try {
    const { size, read: pixels } = pixelReader(canvas, scale);
    await writer.begin(settingsJson(options, size, frameCount));
    const paletted = format === 'gif' || colors > 0;

    if (drawAny && paletted) {
      for (const i of sampleIndices(frameCount, 8)) {
        if (signal?.aborted) return { ok: false, reason: 'cancelled' };
        await drawAny(i);
        await writer.sample(pixels());
      }
    }

    const durations = frameDurationsUs(frameTimes, durationUs);
    const parts: Uint8Array[] = [];
    let total = 0;
    // The next frame is drawn while the writer works on the one before.
    let writing: Promise<Uint8Array> | null = null;
    const collect = async () => {
      if (!writing) return;
      const part = await writing;
      writing = null;
      parts.push(part);
      total += part.length;
      onProgress?.(parts.length, frameCount, total);
    };
    for (let i = 0; i < frameCount; i++) {
      if (signal?.aborted || total > MAX_ANIMATED_BYTES) break;
      await draw(i);
      const next = pixels();
      await collect();
      writing = writer.frame(next, durations[i]);
      writing.catch(() => {}); // reported by collect
    }
    await collect();
    if (signal?.aborted) return { ok: false, reason: 'cancelled' };
    if (total > MAX_ANIMATED_BYTES) return { ok: false, reason: 'tooLarge' };
    parts.push(await writer.finish());
    return { ok: true, blob: new Blob(parts as BlobPart[], { type: format === 'gif' ? 'image/gif' : 'image/apng' }) };
  } catch (e) {
    return { ok: false, reason: 'failed', detail: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Sizes for the estimate: at a few places, a frame written whole and the frame after it written as a change.
 * Null when the module does not load.
 */
export function measureAnimated(
  options: Pick<AnimatedOptions, 'canvas' | 'frameCount' | 'format' | 'scale' | 'colors' | 'dither' | 'small'> & { drawAny: (index: number) => Promise<void>; places?: number },
  load: LoadWriter = sharedWriter,
): Promise<{ whole: number; change: number }[] | null> {
  return exclusive(load, async () => {
    const { canvas, frameCount, drawAny, places = 3 } = options;
    let writer: Writer;
    try {
      writer = await load();
    } catch {
      return null;
    }
    const { size, read } = pixelReader(canvas, options.scale);
    const samples: { whole: number; change: number }[] = [];
    for (const at of sampleIndices(Math.max(1, frameCount - 1), places)) {
      const pair = frameCount > 1 ? [at, at + 1] : [at];
      const frames: Uint8ClampedArray[] = [];
      for (const i of pair) {
        await drawAny(i);
        frames.push(read().slice());
      }
      const lengths: number[] = [];
      try {
        await writer.begin(settingsJson(options, size, pair.length));
        for (const f of frames) await writer.sample(f);
        for (const f of frames) lengths.push((await writer.frame(f, 40_000)).length);
      } catch {
        return null;
      }
      samples.push({ whole: lengths[0], change: lengths[1] ?? 0 });
    }
    return samples;
  });
}
