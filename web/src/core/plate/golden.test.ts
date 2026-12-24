import { beforeAll, expect, test } from 'vitest';
import type { PlateClient, PlateRequest } from '../contract';
import { expectSame } from '../timeline/test-support';
import { loadWasmPlate } from '../timeline/wasm';

const files = import.meta.glob('../../../../contract/plate/*.json', { eager: true, import: 'default' });
const names = Object.keys(files)
  .filter((p) => p.endsWith('.input.json'))
  .map((p) => p.split('/').pop()!.replace('.input.json', ''))
  .sort();
const file = (name: string) => structuredClone(files[`../../../../contract/plate/${name}`]);

// The wasm build is optional, as in core/timeline/golden.test.ts. There is no stand-in to test instead.
const wasmUrl = Object.values(import.meta.glob('../../wasm-out/amoeba-core.wasm', { query: '?inline', import: 'default' }))[0];
const jsffi = Object.values(import.meta.glob('../../wasm-out/amoeba-core.jsffi.js', { import: 'default' }))[0];
const wasmBuilt = wasmUrl !== undefined && jsffi !== undefined;
let wasm: PlateClient | null = null;

beforeAll(async () => {
  if (wasmBuilt) wasm = await loadWasmPlate({ wasmUrl, jsffi });
});

const ALPHA: Record<string, number> = { '#': 255, '+': 60, '.': 0 };

function crc32(bytes: Uint8Array): number {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

test('there are plate examples', () => expect(names.length).toBeGreaterThan(0));

for (const name of names) {
  const golden = file(`${name}.result.json`);
  test(`plate ${name}: has a golden result`, () => expect(golden, `plate/${name}.result.json is missing; run: cd hs && cabal run golden -- write ../contract`).toBeDefined());
  test.skipIf(!wasmBuilt)(`plate ${name}: wasm matches the Haskell golden result`, async () => {
    expect(wasm, 'the wasm module did not load or lacks cutPlate').not.toBeNull();
    const input = file(`${name}.input.json`) as { request: PlateRequest; alpha: string[] };
    const { result, field } = await wasm!.cutPlate(input.request, Uint8Array.from(input.alpha.join(''), (c) => ALPHA[c]));
    expectSame({ ...result, fieldCrc: field ? crc32(new Uint8Array(field.buffer)) : 0 }, golden);
  });
}
