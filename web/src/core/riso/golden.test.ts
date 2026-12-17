import { beforeAll, expect, test } from 'vitest';
import type { RisoClient } from '../contract';
import { expectSame } from '../timeline/test-support';
import { loadWasmRiso } from '../timeline/wasm';
import { risoFramesStandin } from './standin';

const files = import.meta.glob('../../../../contract/riso/*.json', { eager: true, import: 'default' });
const names = Object.keys(files)
  .filter((p) => p.endsWith('.request.json'))
  .map((p) => p.split('/').pop()!.replace('.request.json', ''))
  .sort();
const file = (name: string) => structuredClone(files[`../../../../contract/riso/${name}`]);

// The wasm build is optional, as in core/timeline/golden.test.ts.
const wasmUrl = Object.values(import.meta.glob('../../wasm-out/amoeba-core.wasm', { query: '?inline', import: 'default' }))[0];
const jsffi = Object.values(import.meta.glob('../../wasm-out/amoeba-core.jsffi.js', { import: 'default' }))[0];
const wasmBuilt = wasmUrl !== undefined && jsffi !== undefined;
let wasm: RisoClient | null = null;

beforeAll(async () => {
  if (wasmBuilt) wasm = await loadWasmRiso({ wasmUrl, jsffi });
});

test('there are riso examples', () => expect(names.length).toBeGreaterThan(0));

for (const name of names) {
  const golden = file(`${name}.result.json`);
  test(`riso ${name}: has a golden result`, () => expect(golden, `riso/${name}.result.json is missing; run: cd hs && cabal run golden -- write ../contract`).toBeDefined());
  test(`riso ${name}: stand-in matches the Haskell golden result`, () => expectSame(risoFramesStandin(file(`${name}.request.json`)), golden));
  test.skipIf(!wasmBuilt)(`riso ${name}: wasm matches the Haskell golden result`, async () => {
    expect(wasm, 'the wasm module did not load or lacks risoFrames').not.toBeNull();
    expectSame(await wasm!.risoFrames(file(`${name}.request.json`) as never), golden);
  });
}
