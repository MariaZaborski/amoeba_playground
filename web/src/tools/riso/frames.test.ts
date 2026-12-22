import { expect, test } from 'vitest';
import type { RisoClient, RisoRequest, RisoResult } from '../../core/contract';
import { framesFor, followFrames, type HeldFrames } from './frames';

const request = (seed: number): RisoRequest => ({ version: 1, seed, wearSeed: 0, frames: 1, misregistration: 2, folds: 0, tears: 0, inks: 1, linePlate: -1 });
const answer = (seed: number): RisoResult => ({ ok: true, version: 1, frames: [{ plates: [{ offset: [seed, 0], rotation: 0, stretch: 1, grainSeed: seed }] }], creases: [], tornCorner: null });

/** A client whose answers the test releases by hand, in any order. */
function heldClient() {
  const pending: { request: RisoRequest; ok: (r: RisoResult) => void; fail: (e: unknown) => void }[] = [];
  const client: RisoClient = { risoFrames: (r) => new Promise((ok, fail) => pending.push({ request: r, ok, fail })) };
  return { client, pending };
}

const settle = () => new Promise((ok) => setTimeout(ok, 0));

test('an answer that arrives after a newer request is dropped', async () => {
  const { client, pending } = heldClient();
  const held: (HeldFrames | null)[] = [];
  const ask = followFrames(client, (h) => held.push(h));
  ask(request(1));
  ask(request(2));
  pending[1].ok(answer(2));
  pending[0].ok(answer(1));
  await settle();
  expect(held).toEqual([{ key: JSON.stringify(request(2)), frames: answer(2), failed: false }]);
});

test('a failed ask gives no frames and is marked failed, without an unhandled rejection', async () => {
  const { client, pending } = heldClient();
  const held: (HeldFrames | null)[] = [];
  followFrames(client, (h) => held.push(h))(request(1));
  pending[0].fail(new Error('wasm trapped'));
  await settle();
  expect(held).toEqual([{ key: JSON.stringify(request(1)), frames: null, failed: true }]);
});

test('a refused request gives no frames and is marked failed', async () => {
  const client: RisoClient = { risoFrames: async () => ({ ok: false, error: { code: 'badValue', path: 'frames', message: '' } }) };
  const held: (HeldFrames | null)[] = [];
  followFrames(client, (h) => held.push(h))(request(1));
  await settle();
  expect(held).toEqual([{ key: JSON.stringify(request(1)), frames: null, failed: true }]);
});

test('frames held for an older request are not used for the current one', () => {
  const held: HeldFrames = { key: JSON.stringify(request(1)), frames: answer(1) as Extract<RisoResult, { ok: true }>, failed: false };
  expect(framesFor(held, JSON.stringify(request(2)))).toBeNull();
  expect(framesFor(held, JSON.stringify(request(1)))).toBe(held.frames);
  expect(framesFor(null, JSON.stringify(request(1)))).toBeNull();
});
