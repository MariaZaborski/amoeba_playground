// The print module, amoeba-print (hs/wasm/Print.hs): loaded only when someone asks for a print kit, and only in the
// kit's worker. It makes one kit at a time, file by file and piece by piece.
import type { BookSides, KitCheck, KitPlan, PrintJob } from '../contract';
import { instantiateGhcWasm, type BuildOutput } from '../ghcWasm';

export interface PrintModule {
  memory: WebAssembly.Memory;
  printAlloc(bytes: number): number;
  printFree(pointer: number): void;
  printSides(bookJson: string): string;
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

/** Plans a kit. `small` is the plate's alpha grid for Acsta, small RGBA copies of the pages one after the other for riso. */
export function planKit(m: PrintModule, job: PrintJob, small: Uint8Array): KitPlan {
  return withBuffer(m, small.length, (pointer, view) => {
    view().set(small);
    return JSON.parse(m.printPlan(JSON.stringify(job), pointer, small.length)) as KitPlan;
  });
}

/** One job for the print module, and which of the pictures that came with the whole it takes. */
export interface Part { job: PrintJob; pick: <T>(pictures: T[]) => T[] }

/** The jobs in a job whose `pages` are all the pages of its book: one for each side of its sheets. */
export function partsOf(m: PrintModule, job: PrintJob): Part[] {
  if (job.tool !== 'riso' || !job.book) return [{ job, pick: (pictures) => pictures }];
  const { book, pages } = job;
  const answer = JSON.parse(m.printSides(JSON.stringify(book))) as BookSides;
  if (!answer.ok) throw new Error(answer.error.message);
  return answer.sides.map((places, side) => ({
    job: { ...job, book: { ...book, side }, pages: places.map((page) => (page === null ? null : pages[page])) },
    pick: (pictures) => places.flatMap((page) => (page === null ? [] : [pictures[page]])),
  }));
}

export function joined(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0];
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  parts.reduce((at, part) => (all.set(part, at), at + part.length), 0);
  return all;
}

/** Plans every part of a job: all the files, and each thing to look at once, where it is worst. */
export function planParts(m: PrintModule, job: PrintJob, smalls: Uint8Array[]): KitPlan {
  const files: string[] = [];
  const checks = new Map<string, KitCheck>();
  for (const part of partsOf(m, job)) {
    const plan = planKit(m, part.job, joined(part.pick(smalls)));
    if (!plan.ok) return plan;
    files.push(...plan.files);
    for (const check of plan.checks) {
      const key = `${check.code} ${check.ink}`;
      const known = checks.get(key);
      const worse = known && (check.code === 'lowResolution' ? check.value < known.value : check.value > known.value);
      if (!known || worse) checks.set(key, check);
    }
  }
  return { ok: true, version: 1, files, checks: [...checks.values()] };
}

/** Makes the files of the last plan. `fill` writes the pictures' pixels one after the other, `bytes` in all. */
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
