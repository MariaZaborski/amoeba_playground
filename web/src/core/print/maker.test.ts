import { expect, test } from 'vitest';
import type { KitPlan, PrintJob } from '../contract';
import { createKitMaker, type Ask, type KitWorker, type Reply } from './maker';

const job = (name: string) => ({ name }) as PrintJob;
const small = new Uint8Array(1);
const source = { file: new Blob([]), crop: { x: 0, y: 0 } };
const plan: KitPlan = { ok: true, version: 1, files: ['a'], checks: [] };

function fakes() {
  const workers: { asked: Ask[]; ended: boolean; answer(reply: Reply): void; fail(): void }[] = [];
  const start = (): KitWorker => {
    const worker: KitWorker = { onmessage: null, onerror: null, postMessage: (m) => state.asked.push(m), terminate: () => (state.ended = true) };
    const state = { asked: [] as Ask[], ended: false, answer: (data: Reply) => worker.onmessage!({ data } as MessageEvent<Reply>), fail: () => worker.onerror!({} as ErrorEvent) };
    workers.push(state);
    return worker;
  };
  return { workers, maker: createKitMaker(start) };
}

test('no worker starts before the first plan', () => expect(fakes().workers).toHaveLength(0));

test('of the plans asked for while one is made, only the newest is made', async () => {
  const { workers, maker } = fakes();
  const answers = [maker.plan(job('1'), small), maker.plan(job('2'), small), maker.plan(job('3'), small)];
  expect(await answers[1]).toBeNull();
  workers[0].answer({ id: 1, plan });
  expect(await answers[0]).toEqual(plan);
  await Promise.resolve();
  expect(workers[0].asked.map((a) => a.job.name)).toEqual(['1', '3']);
  workers[0].answer({ id: 2, plan });
  expect(await answers[2]).toEqual(plan);
});

test('a finished kit ends its worker, and the next plan starts another', async () => {
  const { workers, maker } = fakes();
  const seen: number[] = [];
  const made = maker.make(job('1'), small, source, (p) => seen.push(p.done));
  workers[0].answer({ id: 1, progress: { done: 1, total: 1 } });
  const zip = new Blob(['zip']);
  workers[0].answer({ id: 1, zip });
  expect(await made).toBe(zip);
  expect(seen).toEqual([1]);
  expect(workers[0].ended).toBe(true);
  void maker.plan(job('2'), small);
  expect(workers).toHaveLength(2);
});

test('stopping answers null and ends the worker', async () => {
  const { workers, maker } = fakes();
  const made = maker.make(job('1'), small, source, () => {});
  maker.stop();
  expect(await made).toBeNull();
  expect(workers[0].ended).toBe(true);
});

test('a worker that breaks is an error, not a wait without end', async () => {
  const { workers, maker } = fakes();
  const planned = maker.plan(job('1'), small);
  workers[0].fail();
  await expect(planned).rejects.toThrow('did not load');
});
