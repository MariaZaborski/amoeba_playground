// Test-only helpers shared by the timeline tests.
import { expect } from 'vitest';
import type { FlashStyle, LinkTiming, Preset, TimelineRequest } from '../contract';
import { hash32, unit } from '../hash';
import punchJson from '../../../../contract/presets/punch.json';
import { PRESETS } from '../presets';

/** Strings and integers must match exactly; other numbers within 1e-9 (so -0 equals 0). Errors compare by code and path. */
export function expectSame(actual: unknown, expected: unknown, path = ''): void {
  if (typeof expected === 'number' && typeof actual === 'number') {
    if (Number.isInteger(expected) && Number.isInteger(actual)) expect(`${actual}`, path).toBe(`${expected}`); // template strings print -0 as 0
    else expect(Math.abs(actual - expected), path).toBeLessThanOrEqual(1e-9);
    return;
  }
  if (Array.isArray(expected)) {
    expect(Array.isArray(actual), path).toBe(true);
    expect((actual as unknown[]).length, `${path}.length`).toBe(expected.length);
    expected.forEach((e, i) => expectSame((actual as unknown[])[i], e, `${path}[${i}]`));
    return;
  }
  if (expected !== null && typeof expected === 'object') {
    const a = actual as Record<string, unknown>;
    const e = expected as Record<string, unknown>;
    // Error results are compared by code and path only.
    if (e.ok === false) {
      const ae = a.error as Record<string, unknown>;
      const ee = e.error as Record<string, unknown>;
      expect([a.ok, ae?.code, ae?.path], path).toEqual([false, ee.code, ee.path]);
      return;
    }
    expect(Object.keys(a).sort(), path).toEqual(Object.keys(e).sort());
    for (const k of Object.keys(e)) expectSame(a[k], e[k], `${path}.${k}`);
    return;
  }
  expect(actual, path).toEqual(expected);
}

export const punch = punchJson as Preset;
export const allPresets = PRESETS;

const examples = import.meta.glob('../../../../contract/examples/*.json', { eager: true, import: 'default' });

export function exampleNames(): string[] {
  return Object.keys(examples)
    .filter((p) => p.endsWith('.request.json'))
    .map((p) => p.split('/').pop()!.replace('.request.json', ''))
    .sort();
}

export function load(name: string): TimelineRequest {
  const v = examples[`../../../../contract/examples/${name}.request.json`];
  if (v === undefined) throw new Error(`no example ${name}`);
  return structuredClone(v) as TimelineRequest;
}

export function loadResult(name: string): unknown {
  const v = examples[`../../../../contract/examples/${name}.result.json`];
  return v === undefined ? undefined : structuredClone(v);
}

const links = import.meta.glob('../../../../contract/links/*.json', { eager: true, import: 'default' });

export function linkExampleNames(): string[] {
  return Object.keys(links)
    .filter((p) => p.endsWith('.input.json'))
    .map((p) => p.split('/').pop()!.replace('.input.json', ''))
    .sort();
}

/** A links example: the timing, and the link as the text a URL would carry. */
export function loadLink(name: string): { timing: LinkTiming; linkJson: string } {
  const v = links[`../../../../contract/links/${name}.input.json`] as { timing: LinkTiming; link: unknown } | undefined;
  if (v === undefined) throw new Error(`no links example ${name}`);
  return { timing: structuredClone(v.timing), linkJson: JSON.stringify(v.link) };
}

export function loadLinkResult(name: string): unknown {
  const v = links[`../../../../contract/links/${name}.result.json`];
  return v === undefined ? undefined : structuredClone(v);
}

/** The slow, obvious judge of the flash rule (same definition as the Haskell checker). */
export function maxFlashesPerSecond(frameTimes: number[], duration: number, styles: FlashStyle[]): number {
  const n = styles.length;
  const onsets: number[] = [];
  for (let i = 0; i < n; i++) {
    if (styles[i] !== 'none' && styles[i] !== styles[(i - 1 + n) % n]) onsets.push(frameTimes[i]);
  }
  if (onsets.length === 0) return 0;
  const periods = Math.ceil(1_000_000 / duration) + 1;
  const all: number[] = [];
  for (let p = 0; p <= periods; p++) for (const o of onsets) all.push(o + p * duration);
  let best = 0;
  for (const o of onsets) best = Math.max(best, all.filter((x) => x >= o && x < o + 1_000_000).length);
  return best;
}

/** A deterministic pseudo-random request: 1..120 frames, gaps 8000..100000 us, 0..12 impacts of the given presets. */
export function generatedRequest(i: number, presetIds: string[] = ['punch']): TimelineRequest {
  let c = 0;
  const r = () => unit(hash32(i, 77, c++, 0));
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const n = int(1, 120);
  const frameTimes = [0];
  for (let k = 1; k < n; k++) frameTimes.push(frameTimes[k - 1] + int(8000, 100000));
  const duration = frameTimes[n - 1] + int(8000, 100000);
  const impacts = Array.from({ length: int(0, 12) }, () => ({
    at: frameTimes[int(0, n - 1)],
    preset: presetIds[int(0, presetIds.length - 1)],
    sliders: { intensity: r(), length: r() },
    center: [r(), r()] as [number, number],
  }));
  return { version: 1, frameTimes, duration, loops: r() < 0.5, seed: int(0, 4294967295), intense: false, impacts };
}
