// Animated GIF and APNG export. The files are written by the Haskell module amoeba-export (hs/wasm/Export.hs),
// loaded only on the first GIF or APNG export; this file draws each frame, reads its pixels back at the chosen
// size and hands them over.
import { instantiateGhcWasm, type BuildOutput } from '../ghcWasm';
import { frameDurationsUs, type ExportOptions, type ExportResult } from './mp4';

export type AnimatedFormat = 'gif' | 'apng';

export interface AnimatedOptions extends Pick<ExportOptions, 'canvas' | 'frameCount' | 'frameTimes' | 'durationUs' | 'draw' | 'onProgress' | 'signal'> {
  format: AnimatedFormat;
  /** Output size as a share of the canvas: 1, 0.5 or 0.25. */
  scale: number;
  /** Palette size, 2 to 256; 0 keeps APNG lossless. GIF always has a palette. */
  colors: number;
  dither: boolean;
  /** Draws any frame, in any order; used to sample frames for the palette before the frames are written. */
  drawAny?: (index: number) => Promise<void>;
}

/** The largest GIF or APNG made in the browser's memory. */
export const MAX_ANIMATED_BYTES = 1024 ** 3;

interface ExportModule {
  memory: WebAssembly.Memory;
  exportAlloc(n: number): number;
  exportFree(p: number): void;
  exportBegin(options: string): boolean;
  exportSample(p: number, n: number): boolean;
  exportFrame(p: number, n: number, durationUs: number): number;
  exportFinish(): number;
  exportTake(p: number): void;
  exportError(): string;
}

// Globs, not imports, so a missing wasm-out folder is not a build error.
const built: BuildOutput = {
  wasmUrl: Object.values(import.meta.glob('../../wasm-out/amoeba-export.wasm', { query: '?url', import: 'default' }))[0],
  jsffi: Object.values(import.meta.glob('../../wasm-out/amoeba-export.jsffi.js', { import: 'default' }))[0],
};

const loaded = new WeakMap<BuildOutput, Promise<ExportModule>>();

function loadModule(output: BuildOutput): Promise<ExportModule> {
  let module = loaded.get(output);
  if (!module) {
    module = instantiateGhcWasm(output).then((e) => e as unknown as ExportModule);
    module.catch(() => loaded.delete(output)); // a failed load is tried again next time
    loaded.set(output, module);
  }
  return module;
}

/** Output size for a scale, never below one pixel. */
export function scaledSize(width: number, height: number, scale: number): { width: number; height: number } {
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Up to `count` frame indices spread evenly over the animation, first and last included. */
export function sampleIndices(frameCount: number, count: number): number[] {
  if (frameCount <= count) return Array.from({ length: frameCount }, (_, i) => i);
  return Array.from({ length: count }, (_, k) => Math.round((k * (frameCount - 1)) / (count - 1)));
}

/** Copies bytes into the module, runs `f` on them, frees them. */
function withBytes<T>(m: ExportModule, bytes: Uint8Array | Uint8ClampedArray, f: (p: number, n: number) => T): T {
  const p = m.exportAlloc(Math.max(1, bytes.length));
  try {
    new Uint8Array(m.memory.buffer, p, bytes.length).set(bytes);
    return f(p, bytes.length);
  } finally {
    m.exportFree(p);
  }
}

/** The result of the last call that returned a length. */
function take(m: ExportModule, length: number): Uint8Array {
  const p = m.exportAlloc(Math.max(1, length));
  try {
    m.exportTake(p);
    return new Uint8Array(m.memory.buffer, p, length).slice();
  } finally {
    m.exportFree(p);
  }
}

// The module writes one file at a time: exports and estimates wait their turn.
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(f: () => Promise<T>): Promise<T> {
  const run = queue.then(f, f);
  queue = run.catch(() => {});
  return run;
}

/** Reads the canvas back as RGBA at the output size. */
function pixelReader(canvas: HTMLCanvasElement | OffscreenCanvas, scale: number) {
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

function settingsJson(o: Pick<AnimatedOptions, 'format' | 'colors' | 'dither'>, size: { width: number; height: number }, frames: number): string {
  return JSON.stringify({ format: o.format, width: size.width, height: size.height, frames, colors: o.format === 'gif' ? Math.max(2, o.colors) : o.colors, dither: o.dither });
}

export function exportAnimated(options: AnimatedOptions, output: BuildOutput = built): Promise<ExportResult> {
  return exclusive(() => writeAnimated(options, output));
}

async function writeAnimated(options: AnimatedOptions, output: BuildOutput): Promise<ExportResult> {
  const { canvas, frameCount, frameTimes, durationUs, draw, drawAny, format, scale, colors, onProgress, signal } = options;
  if (signal?.aborted) return { ok: false, reason: 'cancelled' };
  let m: ExportModule;
  try {
    m = await loadModule(output);
  } catch (e) {
    return { ok: false, reason: 'unsupported', detail: e instanceof Error ? e.message : String(e) };
  }
  try {
    const { size, read: pixels } = pixelReader(canvas, scale);
    if (!m.exportBegin(settingsJson(options, size, frameCount))) return { ok: false, reason: 'failed', detail: m.exportError() };
    const paletted = format === 'gif' || colors > 0;

    if (drawAny && paletted) {
      for (const i of sampleIndices(frameCount, 8)) {
        if (signal?.aborted) return { ok: false, reason: 'cancelled' };
        await drawAny(i);
        withBytes(m, pixels(), (p, n) => m.exportSample(p, n));
      }
    }

    const durations = frameDurationsUs(frameTimes, durationUs);
    const parts: Uint8Array[] = [];
    let total = 0;
    for (let i = 0; i < frameCount; i++) {
      if (signal?.aborted) return { ok: false, reason: 'cancelled' };
      await draw(i);
      const length = withBytes(m, pixels(), (p, n) => m.exportFrame(p, n, durations[i]));
      if (length < 0) return { ok: false, reason: 'failed', detail: m.exportError() };
      parts.push(take(m, length));
      total += length;
      if (total > MAX_ANIMATED_BYTES) return { ok: false, reason: 'tooLarge' };
      onProgress?.(i + 1, frameCount);
    }
    const end = m.exportFinish();
    if (end < 0) return { ok: false, reason: 'failed', detail: m.exportError() };
    parts.push(take(m, end));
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
  options: Pick<AnimatedOptions, 'canvas' | 'frameCount' | 'format' | 'scale' | 'colors' | 'dither'> & { drawAny: (index: number) => Promise<void>; places?: number },
  output: BuildOutput = built,
): Promise<{ whole: number; change: number }[] | null> {
  return exclusive(async () => {
    const { canvas, frameCount, drawAny, places = 3 } = options;
    let m: ExportModule;
    try {
      m = await loadModule(output);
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
      if (!m.exportBegin(settingsJson(options, size, pair.length))) return null;
      for (const f of frames) withBytes(m, f, (p, n) => m.exportSample(p, n));
      const lengths = frames.map((f) => withBytes(m, f, (p, n) => m.exportFrame(p, n, 40_000)));
      if (lengths.some((l) => l < 0)) return null;
      samples.push({ whole: lengths[0], change: lengths[1] ?? 0 });
    }
    return samples;
  });
}
