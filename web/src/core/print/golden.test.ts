import { beforeAll, expect, test } from 'vitest';
import type { PrintJob, RisoJob } from '../contract';
import { crc32 } from '../export/zip';
import { expectSame } from '../timeline/test-support';
import { joined, loadPrintModule, makeFiles, partsOf, planKit, planParts, type PrintModule } from './module';

const files = import.meta.glob('../../../../contract/print/*.json', { eager: true, import: 'default' });
const names = Object.keys(files)
  .filter((p) => p.endsWith('.input.json'))
  .map((p) => p.split('/').pop()!.replace('.input.json', ''))
  .sort();
const file = (name: string) => structuredClone(files[`../../../../contract/print/${name}`]);

// The wasm build is optional, as in core/plate/golden.test.ts.
const wasmUrl = Object.values(import.meta.glob('../../wasm-out/amoeba-print.wasm', { query: '?inline', import: 'default' }))[0];
const jsffi = Object.values(import.meta.glob('../../wasm-out/amoeba-print.jsffi.js', { import: 'default' }))[0];
const built = wasmUrl !== undefined && jsffi !== undefined;
let wasm: PrintModule;

beforeAll(async () => {
  if (built) wasm = await loadPrintModule({ wasmUrl, jsffi });
});

test('there are print examples', () => expect(names.length).toBeGreaterThan(0));

for (const name of names) {
  test.skipIf(!built)(`print ${name}: wasm makes the same files as native Haskell`, { timeout: 60_000 }, async () => {
    const golden = file(`${name}.result.json`);
    expect(golden, `print/${name}.result.json is missing; run: cd hs && cabal run golden -- write ../contract`).toBeDefined();
    const { job, colors, rows, more = [], mask = [] } = file(`${name}.input.json`) as { job: PrintJob; colors: Record<string, number[]>; rows: string[]; more?: string[][]; mask?: string[] };
    const picture = (lines: string[]) => Uint8Array.from([...lines.join('')].flatMap((c) => colors[c]));
    const first = picture(rows);
    const rgba = joined([first, ...more.map(picture)]);
    const pixels = joined([rgba, Uint8Array.from([...mask.join('')], (c) => (c === '#' ? 255 : 0))]);
    const plan = planKit(wasm, job, job.tool === 'acsta' ? first.filter((_, i) => i % 4 === 3) : rgba);
    if (!plan.ok) return expectSame(plan, golden);
    const crcs: number[] = [];
    for (const { data } of makeFiles(wasm, plan.files, pixels.length, (buffer) => buffer.set(pixels))) crcs.push(crc32(new Uint8Array(await data.arrayBuffer())));
    expectSame({ ...plan, crcs }, golden);
  });
}

const zine = (pages: number, kind: 'sides' | 'booklet' = 'booklet') => {
  const { job } = file('riso-two-inks.input.json') as { job: RisoJob };
  const [page] = job.pages;
  const { width, height } = page!.small;
  const order: RisoJob = { ...job, pages: Array.from({ length: pages }, () => page), book: { kind, pages, rightToLeft: false, side: 0 }, options: { ...job.options, files: ['pdf', 'steps', 'info'] } };
  return { order, smalls: Array.from({ length: pages }, () => new Uint8Array(4 * width * height).fill(128)) };
};

test.skipIf(!built)('a booklet makes a job for each side of its sheets, with that side\'s pages', () => {
  const { order } = zine(6);
  const parts = partsOf(wasm, order);
  expect(parts.map((part) => part.pick([1, 2, 3, 4, 5, 6]))).toEqual([[1], [2], [6, 3], [4, 5]]);
  expect(parts.map((part) => (part.job as RisoJob).pages.map((page) => page !== null))).toEqual([[false, true], [true, false], [true, true], [true, true]]);
});

test.skipIf(!built)('the files of a book have names of their own, and what is once for all is made once', () => {
  const { order, smalls } = zine(3, 'sides');
  const plan = planParts(wasm, order, smalls);
  if (!plan.ok) throw new Error(plan.error.message);
  expect(new Set(plan.files).size).toBe(plan.files.length);
  expect(plan.files.filter((name) => name.endsWith('.pdf'))).toHaveLength(3 * order.inks.length + 1);
  expect(plan.files.filter((name) => name.endsWith('_info.txt'))).toHaveLength(1);
  expect(new Set(plan.checks.map((c) => c.code + c.ink)).size).toBe(plan.checks.length);
});
