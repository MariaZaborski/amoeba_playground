import { beforeAll, expect, test } from 'vitest';
import type { CelClient } from '../contract';
import { expectSame } from '../timeline/test-support';
import { loadWasmCel } from '../timeline/wasm';

const files = import.meta.glob('../../../../contract/cel/*.json', { eager: true, import: 'default' });
const names = Object.keys(files)
  .filter((p) => p.endsWith('.request.json'))
  .map((p) => p.split('/').pop()!.replace('.request.json', ''))
  .sort();
const file = (name: string) => structuredClone(files[`../../../../contract/cel/${name}`]);

// The wasm build is optional, as in core/timeline/golden.test.ts.
const wasmUrl = Object.values(import.meta.glob('../../wasm-out/amoeba-core.wasm', { query: '?inline', import: 'default' }))[0];
const jsffi = Object.values(import.meta.glob('../../wasm-out/amoeba-core.jsffi.js', { import: 'default' }))[0];
const wasmBuilt = wasmUrl !== undefined && jsffi !== undefined;
let wasm: CelClient | null = null;

beforeAll(async () => {
  if (wasmBuilt) wasm = await loadWasmCel({ wasmUrl, jsffi });
});

test('there are cel examples', () => expect(names.length).toBeGreaterThan(0));

for (const name of names) {
  const golden = file(`${name}.result.json`);
  test(`cel ${name}: has a golden result`, () => expect(golden, `cel/${name}.result.json is missing; run: cd hs && cabal run golden -- write ../contract`).toBeDefined());
  test.skipIf(!wasmBuilt)(`cel ${name}: wasm matches the Haskell golden result`, async () => {
    expect(wasm, 'the wasm module did not load or lacks celFrames').not.toBeNull();
    expectSame(await wasm!.celFrames(file(`${name}.request.json`) as never), golden);
  });
}
