import { afterEach, expect, test, vi } from 'vitest';
import type { RisoRequest } from '../contract';
import { loadWasmRiso, loadWasmTimeline, risoClientFor } from '../timeline/wasm';
import { punch } from '../timeline/test-support';

const ghc = vi.hoisted(() => ({ exports: {} as Record<string, unknown> }));
vi.mock('../ghcWasm', () => ({ instantiateGhcWasm: async () => ghc.exports }));

afterEach(() => vi.restoreAllMocks());

const request: RisoRequest = { version: 1, seed: 1, wearSeed: 1, frames: 1, misregistration: 2, folds: 0, tears: 0, inks: 2, linePlate: 1 };
const output = () => ({ wasmUrl: async () => 'core.wasm', jsffi: async () => () => ({}) });

test('a build without risoFrames still loads for the timeline, and gives no riso client', async () => {
  ghc.exports = { evaluate: () => '', readLink: () => '' };
  const built = output();
  expect(await loadWasmTimeline([punch], built)).not.toBeNull();
  expect(await loadWasmRiso(built)).toBeNull();
});

test('a build with risoFrames gives a riso client', async () => {
  ghc.exports = { evaluate: () => '', readLink: () => '', risoFrames: () => '{"ok":true}' };
  expect(await loadWasmRiso(output())).not.toBeNull();
});

test('the riso client sends the request as JSON and parses the reply', async () => {
  const risoFrames = vi.fn((_r: string) => '{"ok":false,"error":{"code":"badValue","path":"frames","message":""}}');
  const result = await risoClientFor(risoFrames).risoFrames(request);
  expect(risoFrames).toHaveBeenCalledWith(JSON.stringify(request));
  expect(result.ok).toBe(false);
});
