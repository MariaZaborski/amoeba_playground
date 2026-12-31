import { beforeAll, expect, test } from 'vitest';
import type { BarrierRequest, WatercolorClient } from '../contract';
import { expectSame } from '../timeline/test-support';
import { loadWasmWatercolor } from '../timeline/wasm';

const files = import.meta.glob('../../../../contract/watercolor/barrier-*.json', { eager: true, import: 'default' });
const names = Object.keys(files)
  .filter((p) => p.endsWith('.input.json'))
  .map((p) => p.split('/').pop()!.replace('.input.json', ''))
  .sort();
const file = (name: string) => structuredClone(files[`../../../../contract/watercolor/${name}`]);

// The wasm build is optional, as in core/timeline/golden.test.ts.
const wasmUrl = Object.values(import.meta.glob('../../wasm-out/amoeba-core.wasm', { query: '?inline', import: 'default' }))[0];
const jsffi = Object.values(import.meta.glob('../../wasm-out/amoeba-core.jsffi.js', { import: 'default' }))[0];
const wasmBuilt = wasmUrl !== undefined && jsffi !== undefined;
let wasm: WatercolorClient | null = null;

beforeAll(async () => {
  if (wasmBuilt) wasm = await loadWasmWatercolor({ wasmUrl, jsffi });
});

function crc32(bytes: Uint8Array): number {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

test('there are barrier examples', () => expect(names.length).toBeGreaterThan(0));

for (const name of names) {
  const golden = file(`${name}.result.json`);
  test(`${name}: has a golden result`, () => expect(golden, `watercolor/${name}.result.json is missing; run: cd hs && cabal run golden -- write ../contract`).toBeDefined());
  test.skipIf(!wasmBuilt)(`${name}: wasm matches the Haskell golden result`, async () => {
    expect(wasm, 'the wasm module did not load or lacks waterBarrier').not.toBeNull();
    const input = file(`${name}.input.json`) as { request: BarrierRequest; colors: Record<string, number[]>; lineart: string[] };
    const { result, mask } = await wasm!.waterBarrier(input.request, Uint8ClampedArray.from(input.lineart.join('').split('').flatMap((c) => input.colors[c])));
    expectSame({ ...result, maskCrc: mask ? crc32(mask) : 0 }, golden);
  });
}
