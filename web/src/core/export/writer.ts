// The Haskell module amoeba-export (hs/wasm/Export.hs) as the page uses it: one GIF or APNG at a time, frame by
// frame. It runs in a worker, so that writing a file holds up neither the page nor its progress bar.
import { instantiateGhcWasm, type BuildOutput } from '../ghcWasm';
import { callWorker } from '../rpc';

export interface Writer {
  /** Starts a file with the options of "GIF and APNG export" in contract/README.md; throws when they are refused. */
  begin(options: string): Promise<void>;
  /** Pixels for the palette, before the first frame. */
  sample(pixels: Uint8ClampedArray): Promise<void>;
  /** The bytes to append for a frame. */
  frame(pixels: Uint8ClampedArray, durationUs: number): Promise<Uint8Array>;
  finish(): Promise<Uint8Array>;
}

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

/** The module in this very thread. */
export async function loadWriter(output: BuildOutput = built): Promise<Writer> {
  const m = (await instantiateGhcWasm(output)) as unknown as ExportModule;
  const withBuffer = <T>(bytes: number, use: (pointer: number) => T): T => {
    const pointer = m.exportAlloc(Math.max(1, bytes));
    try {
      return use(pointer);
    } finally {
      m.exportFree(pointer);
    }
  };
  const withPixels = <T>(pixels: Uint8ClampedArray, use: (pointer: number, bytes: number) => T): T =>
    withBuffer(pixels.length, (pointer) => {
      new Uint8Array(m.memory.buffer, pointer, pixels.length).set(pixels);
      return use(pointer, pixels.length);
    });
  /** The result of the last call that returned a length. */
  const take = (length: number): Uint8Array => {
    if (length < 0) throw new Error(m.exportError());
    return withBuffer(length, (pointer) => {
      m.exportTake(pointer);
      return new Uint8Array(m.memory.buffer, pointer, length).slice();
    });
  };
  return {
    begin: async (options) => {
      if (!m.exportBegin(options)) throw new Error(m.exportError());
    },
    sample: async (pixels) => void withPixels(pixels, (p, n) => m.exportSample(p, n)),
    frame: async (pixels, durationUs) => take(withPixels(pixels, (p, n) => m.exportFrame(p, n, durationUs))),
    finish: async () => take(m.exportFinish()),
  };
}

/** A writer in a worker of its own; rejects when the module does not load there. */
export function startWriter(): Promise<Writer> {
  const worker = new Worker(new URL('./writer.worker.ts', import.meta.url), { type: 'module' });
  return callWorker<Writer>(worker, ['begin', 'sample', 'frame', 'finish'], ['frame']);
}
