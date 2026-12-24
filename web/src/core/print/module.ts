// The print module, amoeba-print (hs/wasm/Print.hs): loaded only when someone asks for a print kit, and only in the
// kit's worker. It makes one kit at a time, file by file and piece by piece.
import type { KitPlan, PrintJob } from '../contract';
import { instantiateGhcWasm, type BuildOutput } from '../ghcWasm';

export interface PrintModule {
  memory: WebAssembly.Memory;
  printAlloc(bytes: number): number;
  printFree(pointer: number): void;
  printPlan(jobJson: string, small: number, bytes: number): string;
  printBegin(pixels: number, bytes: number): boolean;
  /** The next piece's length; -1 at the end of a file, -2 on a failure. */
  printNext(): number;
  printTake(pointer: number): void;
  printError(): string;
}

// Globs, not imports, so a missing wasm-out folder is not a build error.
const built: BuildOutput = {
  wasmUrl: Object.values(import.meta.glob('../../wasm-out/amoeba-print.wasm', { query: '?url', import: 'default' }))[0],
  jsffi: Object.values(import.meta.glob('../../wasm-out/amoeba-print.jsffi.js', { import: 'default' }))[0],
};

export async function loadPrintModule(output: BuildOutput = built): Promise<PrintModule> {
  return (await instantiateGhcWasm(output)) as unknown as PrintModule;
}

/** Runs `use` with a buffer in the module's memory, which `view` shows; the memory may move while the module works. */
function withBuffer<T>(m: PrintModule, bytes: number, use: (pointer: number, view: () => Uint8Array) => T): T {
  const pointer = m.printAlloc(Math.max(1, bytes)) >>> 0;
  if (pointer === 0) throw new Error('out of memory');
  try {
    return use(pointer, () => new Uint8Array(m.memory.buffer, pointer, bytes));
  } finally {
    m.printFree(pointer);
  }
}

/** Plans a kit. `small` is the plate's alpha grid for Acsta, a small RGBA copy of the picture for riso. */
export function planKit(m: PrintModule, job: PrintJob, small: Uint8Array): KitPlan {
  return withBuffer(m, small.length, (pointer, view) => {
    view().set(small);
    return JSON.parse(m.printPlan(JSON.stringify(job), pointer, small.length)) as KitPlan;
  });
}

/** Makes the files of the last plan. `fill` writes the picture's RGBA, top row first, `bytes` in all. */
export function* makeFiles(m: PrintModule, names: string[], bytes: number, fill: (pixels: Uint8Array) => void): Generator<{ name: string; data: Blob }> {
  const begun = withBuffer(m, bytes, (pointer, view) => {
    fill(view());
    return m.printBegin(pointer, bytes);
  });
  if (!begun) throw new Error(m.printError() || 'the picture does not have the size that was planned');
  for (const name of names) {
    const pieces: Uint8Array<ArrayBuffer>[] = [];
    for (let length = m.printNext(); length !== -1; length = m.printNext()) {
      if (length < 0) throw new Error(m.printError() || `${name} could not be made`);
      pieces.push(
        withBuffer(m, length, (pointer, view) => {
          m.printTake(pointer);
          return view().slice() as Uint8Array<ArrayBuffer>;
        }),
      );
    }
    yield { name, data: new Blob(pieces) };
  }
}
