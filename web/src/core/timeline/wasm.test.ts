import { afterEach, expect, test, vi } from 'vitest';
import type { Preset } from '../contract';
import { clientFor, loadWasmTimeline } from './wasm';
import { load, punch } from './test-support';

afterEach(() => vi.restoreAllMocks());

test('gives null when the build output is absent', async () => {
  expect(await loadWasmTimeline([punch], {})).toBeNull();
  expect(await loadWasmTimeline([punch], { wasmUrl: async () => '/core.wasm' })).toBeNull();
  expect(await loadWasmTimeline([punch], { jsffi: async () => () => ({}) })).toBeNull();
});

test('a failed load gives null and warns once, however often it is asked', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const output = { wasmUrl: () => Promise.reject(new Error('missing')), jsffi: async () => () => ({}) };
  expect(await loadWasmTimeline([punch], output)).toBeNull();
  expect(await loadWasmTimeline([punch], output)).toBeNull();
  expect(warn).toHaveBeenCalledTimes(1);
});

test('the client sends presets and request as JSON and parses the reply', async () => {
  const presets: Preset[] = [punch];
  const request = load('still-punch');
  const evaluate = vi.fn((_p: string, _r: string) => '{"ok":true,"version":1,"frames":[],"limited":[]}');
  const result = await clientFor({ evaluate, readLink: () => '' }, presets).evaluate(request);
  expect(evaluate).toHaveBeenCalledWith(JSON.stringify(presets), JSON.stringify(request));
  expect(result).toEqual({ ok: true, version: 1, frames: [], limited: [] });
});

test('readLink sends presets, timing and the link text as it came', async () => {
  const timing = { frameTimes: [0], duration: 40000, loops: false };
  const readLink = vi.fn((_p: string, _t: string, _l: string) => '{"ok":false,"error":{"code":"badJson","path":"","message":""}}');
  const result = await clientFor({ evaluate: () => '', readLink }, [punch]).readLink('{"version":1}', timing);
  expect(readLink).toHaveBeenCalledWith(JSON.stringify([punch]), JSON.stringify(timing), '{"version":1}');
  expect(result.ok).toBe(false);
});
