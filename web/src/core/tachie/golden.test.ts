import { beforeAll, expect, test } from 'vitest';
import type { PortraitSize, TachieClient, TachieRequest } from '../contract';
import { expectSame } from '../timeline/test-support';
import { loadWasmTachie } from '../timeline/wasm';

const files = import.meta.glob('../../../../contract/tachie/*.json', { eager: true, import: 'default' });
const named = (ending: string) =>
  Object.keys(files)
    .map((p) => p.split('/').pop()!)
    .filter((p) => p.endsWith(ending))
    .map((p) => p.replace(ending, ''))
    .sort();
const file = (name: string) => structuredClone(files[`../../../../contract/tachie/${name}`]) as never;

// The wasm build is optional, as in core/timeline/golden.test.ts. There is no stand-in to test instead.
const wasmUrl = Object.values(import.meta.glob('../../wasm-out/amoeba-core.wasm', { query: '?inline', import: 'default' }))[0];
const jsffi = Object.values(import.meta.glob('../../wasm-out/amoeba-core.jsffi.js', { import: 'default' }))[0];
const wasmBuilt = wasmUrl !== undefined && jsffi !== undefined;
let wasm: TachieClient | null = null;

beforeAll(async () => {
  if (wasmBuilt) wasm = await loadWasmTachie({ wasmUrl, jsffi });
});

function crc32(bytes: Uint8Array): number {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

test('there are examples', () => expect(named('.request.json').length * named('.input.json').length).toBeGreaterThan(0));

for (const name of named('.request.json')) {
  test.skipIf(!wasmBuilt)(`tachie ${name}: the wasm motion matches the Haskell golden result`, async () => {
    expectSame(await wasm!.tachieMotion(file(`${name}.request.json`) as TachieRequest), file(`${name}.result.json`));
  });
}

for (const name of named('.input.json')) {
  test.skipIf(!wasmBuilt)(`tachie ${name}: the wasm pictures match the Haskell golden result`, async () => {
    const input = file(`${name}.input.json`) as { request: PortraitSize; colors: Record<string, number[]>; base: string[]; variant: string[]; painted?: string[]; drawing: string[] };
    if (input.painted) {
      const cells = (rows: string[]) => Uint8Array.from(rows.join(''), (c) => (c === '#' ? 255 : 0));
      const weights = await wasm!.swayWeights(input.request, cells(input.painted), cells(input.drawing));
      return expectSame({ ok: true, version: 1, weightsCrc: crc32(weights) }, file(`${name}.result.json`));
    }
    const pixels = (rows: string[]) => Uint8ClampedArray.from(rows.join('').split('').flatMap((c) => input.colors[c]));
    const { result, mask } = await wasm!.diffMask(input.request, pixels(input.base), pixels(input.variant));
    expectSame({ ...result, maskCrc: mask ? crc32(mask) : 0 }, file(`${name}.result.json`));
  });
}
