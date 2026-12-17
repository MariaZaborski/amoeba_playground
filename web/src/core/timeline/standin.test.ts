import { expect, test } from 'vitest';
import { evaluateStandin } from './standin';
import { allPresets, generatedRequest, load, maxFlashesPerSecond, punch } from './test-support';

test('still-punch: 48 frames, flashes on frames 0 and 2 only', () => {
  const r = evaluateStandin([punch], load('still-punch'));
  expect(r.ok && r.frames.length).toBe(48);
  expect(r.ok && r.frames.slice(0, 4).map((f) => f.flash)).toEqual(['invert', 'none', 'highContrast', 'none']);
  expect(r.ok && r.frames.filter((f) => f.flash !== 'none').length).toBe(2);
});

test('still-punch frame 0: lines 0.8, phase 0, seed 2274029318, zoom 1.12', () => {
  const r = evaluateStandin([punch], load('still-punch'));
  const f = r.ok ? r.frames[0] : null;
  expect(f?.lines).toMatchObject({ kind: 'focus', amount: 0.8, phase: 0, seed: 2274029318 });
  expect(f?.zoom).toBeCloseTo(1.12, 9);
});

test('still-punch frame 30 is neutral', () => {
  const r = evaluateStandin([punch], load('still-punch'));
  expect(r.ok && r.frames[30]).toEqual({
    flash: 'none',
    impact: -1,
    lines: { kind: 'none', center: [0.5, 0.5], amount: 0, phase: 0, seed: 0, travel: 0, steadySeed: 0 },
    smear: { center: [0.5, 0.5], amount: 0 },
    shake: [0, 0],
    zoom: 1,
    point: [0.5, 0.5],
    source: 30,
    timeUs: load('still-punch').frameTimes[30],
  });
});

test('holds and shake are checked like the Haskell side', () => {
  const still = load('still-punch');
  const clip = { ...still, loops: false };
  const pathOf = (req: unknown) => {
    const r = evaluateStandin([punch], req);
    return r.ok ? 'ok' : r.error.path;
  };
  expect(pathOf({ ...still, holds: [{ at: 0, durationUs: 100000 }] })).toBe('holds');
  expect(pathOf({ ...clip, holds: [{ at: 5, durationUs: 100000 }] })).toBe('holds[0].at');
  expect(pathOf({ ...clip, holds: [{ at: 0, durationUs: 0 }] })).toBe('holds[0].durationUs');
  expect(pathOf({ ...clip, holds: [{ at: 0, durationUs: 500000 }] })).toBe('ok');
  const shake = (s: object) => ({ ...still, impacts: [{ ...still.impacts[0], shake: { strength: 1, length: 1, axis: 'both', rate: 1, ...s } }] });
  expect(pathOf(shake({ strength: 3 }))).toBe('impacts[0].shake.strength');
  expect(pathOf(shake({ axis: 'z' }))).toBe('impacts[0].shake.axis');
  expect(pathOf(shake({ rate: 5 }))).toBe('impacts[0].shake.rate');
});

test('limit-crowded is held to 3 flashes per second and reports limited impacts', () => {
  const req = load('limit-crowded');
  const r = evaluateStandin([punch], req);
  expect(r.ok && maxFlashesPerSecond(req.frameTimes, req.duration, r.frames.map((f) => f.flash))).toBeLessThanOrEqual(3);
  expect(r.ok && r.limited.length).toBeGreaterThan(0);
});

test('intense-crowded is not limited', () => {
  const req = load('intense-crowded');
  const r = evaluateStandin([punch], req);
  expect(r.ok && r.limited).toEqual([]);
  expect(r.ok && maxFlashesPerSecond(req.frameTimes, req.duration, r.frames.map((f) => f.flash))).toBeGreaterThan(3);
});

test.each([
  ['bad-version', 'badVersion', 'version'],
  ['bad-times', 'badJson', ''],
])('%s fails with %s at "%s"', (name, code, path) => {
  const r = evaluateStandin([punch], load(name));
  expect(!r.ok && [r.error.code, r.error.path]).toEqual([code, path]);
});

test.each([
  ['an unknown preset', (r: any) => { r.impacts[0].preset = 'kick'; }, 'unknownPreset', 'impacts[0].preset'],
  ['intensity 1.5', (r: any) => { r.impacts[0].sliders.intensity = 1.5; }, 'badValue', 'impacts[0].sliders.intensity'],
  ['repeated frame times', (r: any) => { r.frameTimes = [0, 41667, 41667]; r.impacts = []; }, 'badValue', 'frameTimes[2]'],
  ['a duration not beyond the last frame', (r: any) => { r.duration = 1958333; }, 'badValue', 'duration'],
  ['empty frame times', (r: any) => { r.frameTimes = []; }, 'badValue', 'frameTimes'],
  ['65 impacts', (r: any) => { r.impacts = Array(65).fill(r.impacts[0]); }, 'badValue', 'impacts'],
  ['a seed of 2^32', (r: any) => { r.seed = 4294967296; }, 'badValue', 'seed'],
  ['a three-number center', (r: any) => { r.impacts[0].center = [0.5, 0.5, 0.5]; }, 'badValue', 'impacts[0].center'],
])('rejects %s', (_label, edit, code, path) => {
  const req = load('still-punch');
  edit(req);
  const r = evaluateStandin([punch], req);
  expect(!r.ok && [r.error.code, r.error.path]).toEqual([code, path]);
});

test('a non-object request fails and does not throw', () => {
  for (const bad of [null, 42, 'x', [], { version: 1 }]) {
    const r = evaluateStandin([punch], bad);
    expect(!r.ok && r.error.code).toBe('badJson');
  }
});

test('still-sakuga: light, light, shadow, shadow, owned by impact 0, with smear 0.48', () => {
  const r = evaluateStandin(allPresets, load('still-sakuga'));
  expect(r.ok && r.frames.slice(0, 5).map((f) => f.flash)).toEqual(['light', 'light', 'shadow', 'shadow', 'none']);
  expect(r.ok && r.frames.slice(0, 5).map((f) => f.impact)).toEqual([0, 0, 0, 0, -1]);
  expect(r.ok && r.frames[0].smear.amount).toBeCloseTo(0.48, 9);
});

test('500 generated requests over every preset never exceed 3 flashes per second', () => {
  for (let i = 0; i < 500; i++) {
    const req = generatedRequest(i, allPresets.map((p) => p.id));
    const r = evaluateStandin(allPresets, req);
    expect(r.ok).toBe(true);
    expect(r.ok && r.frames.length).toBe(req.frameTimes.length);
    expect(r.ok && maxFlashesPerSecond(req.frameTimes, req.duration, r.frames.map((f) => f.flash))).toBeLessThanOrEqual(3);
  }
});

test('a two-frame 16 ms loop loses its flash; a one-frame loop keeps it', () => {
  const two = { ...load('no-impacts'), frameTimes: [0, 8000], duration: 16000, impacts: [{ at: 0, preset: 'punch', sliders: { intensity: 1, length: 0 }, center: [0.5, 0.5] as [number, number] }] };
  const r2 = evaluateStandin([{ ...punch, flashes: [{ frame: 0, style: 'invert' }] }], two);
  expect(r2.ok && r2.frames.map((f) => f.flash)).toEqual(['none', 'none']);
  const one = { ...two, frameTimes: [0], duration: 8000 };
  const r1 = evaluateStandin([{ ...punch, flashes: [{ frame: 0, style: 'invert' }] }], one);
  expect(r1.ok && r1.frames.map((f) => f.flash)).toEqual(['invert']);
});
