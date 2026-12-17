import { beforeAll, expect, test } from 'vitest';
import type { TimelineClient } from '../contract';
import { evaluateStandin, readLinkStandin } from './standin';
import { loadWasmTimeline } from './wasm';
import { allPresets, exampleNames, expectSame, linkExampleNames, load, loadLink, loadLinkResult, loadResult } from './test-support';

// The wasm build is optional (hs/build-wasm.sh writes it); when it is there, it must agree with the golden files too.
// `?inline` gives the module as a data: URL, which Node's fetch can read.
const wasmUrl = Object.values(import.meta.glob('../../wasm-out/amoeba-core.wasm', { query: '?inline', import: 'default' }))[0];
const jsffi = Object.values(import.meta.glob('../../wasm-out/amoeba-core.jsffi.js', { import: 'default' }))[0];
const wasmBuilt = wasmUrl !== undefined && jsffi !== undefined;
let wasm: TimelineClient | null = null;

beforeAll(async () => {
  if (wasmBuilt) wasm = await loadWasmTimeline(allPresets, { wasmUrl, jsffi });
});

for (const name of exampleNames()) {
  const golden = loadResult(name);
  test(`${name}: has a golden result`, () => expect(golden, `${name}.result.json is missing; run: cd hs && cabal run golden -- write ../contract`).toBeDefined());
  test(`${name}: stand-in matches the Haskell golden result`, () => expectSame(evaluateStandin(allPresets, load(name)), golden));
  test.skipIf(!wasmBuilt)(`${name}: wasm matches the Haskell golden result`, async () => {
    expect(wasm, 'the wasm module did not load').not.toBeNull();
    expectSame(await wasm!.evaluate(load(name)), golden);
  });
}

for (const name of linkExampleNames()) {
  const golden = loadLinkResult(name);
  const { timing, linkJson } = loadLink(name);
  test(`link ${name}: has a golden result`, () => expect(golden, `links/${name}.result.json is missing; run: cd hs && cabal run golden -- write ../contract`).toBeDefined());
  test(`link ${name}: stand-in matches the Haskell golden result`, () => expectSame(readLinkStandin(allPresets, timing, linkJson), golden));
  test.skipIf(!wasmBuilt)(`link ${name}: wasm matches the Haskell golden result`, async () => {
    expect(wasm, 'the wasm module did not load').not.toBeNull();
    expectSame(await wasm!.readLink(linkJson, timing), golden);
  });
}
