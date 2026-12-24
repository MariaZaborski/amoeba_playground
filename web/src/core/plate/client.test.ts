import { expect, test } from 'vitest';
import type { PlateClient, PlateRequest, PlateResult } from '../contract';
import { followPlate } from './index';

const request: PlateRequest = { version: 1, piece: 'standee', width: 1, height: 1, mmPerCell: 0.5, margin: 2.8, hole: null };
const failed: PlateResult = { ok: false, error: { code: 'emptyDrawing', path: 'alpha', message: '' } };
const alpha = (n: number) => Uint8Array.of(n);
const settle = () => new Promise((ok) => setTimeout(ok, 0));

/** A client whose answers arrive when the test says so. */
function slowClient() {
  const calls: { asked: number; answer: () => void; fail: () => void }[] = [];
  const client: PlateClient = {
    cutPlate: (_, a) =>
      new Promise((ok, no) => calls.push({ asked: a[0], answer: () => ok({ result: failed, field: null }), fail: () => no(new Error('out of memory')) })),
  };
  return { client, calls };
}

test('while one request runs, only the newest waiting one is kept', async () => {
  const { client, calls } = slowClient();
  const answers: string[] = [];
  const ask = followPlate(client, (key) => answers.push(key));
  ask('a', request, alpha(1));
  ask('b', request, alpha(2));
  ask('c', request, alpha(3));
  expect(calls.map((c) => c.asked)).toEqual([1]);
  calls[0].answer();
  await settle();
  expect(calls.map((c) => c.asked)).toEqual([1, 3]);
  calls[1].answer();
  await settle();
  expect(answers).toEqual(['a', 'c']);
});

test('a call that throws answers null, and the next request still runs', async () => {
  const { client, calls } = slowClient();
  const answers: [string, boolean][] = [];
  const ask = followPlate(client, (key, answer) => answers.push([key, answer === null]));
  ask('a', request, alpha(1));
  ask('b', request, alpha(2));
  calls[0].fail();
  await settle();
  calls[1].answer();
  await settle();
  expect(answers).toEqual([['a', true], ['b', false]]);
});
