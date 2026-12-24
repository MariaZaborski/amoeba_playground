import { beforeAll, expect, test } from 'vitest';
import type { PrintJob } from '../contract';
import { crc32 } from '../export/zip';
import { expectSame } from '../timeline/test-support';
import { loadPrintModule, makeFiles, planKit, type PrintModule } from './module';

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
    const { job, colors, rows } = file(`${name}.input.json`) as { job: PrintJob; colors: Record<string, number[]>; rows: string[] };
    const rgba = Uint8Array.from([...rows.join('')].flatMap((c) => colors[c]));
    const plan = planKit(wasm, job, job.tool === 'acsta' ? rgba.filter((_, i) => i % 4 === 3) : rgba);
    if (!plan.ok) return expectSame(plan, golden);
    const crcs: number[] = [];
    for (const { data } of makeFiles(wasm, plan.files, rgba.length, (pixels) => pixels.set(rgba))) crcs.push(crc32(new Uint8Array(await data.arrayBuffer())));
    expectSame({ ...plan, crcs }, golden);
  });
}
