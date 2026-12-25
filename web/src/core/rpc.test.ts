import { expect, test } from 'vitest';
import { callOver, serve, type Port } from './rpc';

interface Adder {
  add(a: number, b: number): Promise<number>;
  bytes(n: number): Promise<{ made: Uint8Array }>;
  take(bytes: Uint8Array): Promise<number>;
}

const adder: Adder = {
  add: async (a, b) => {
    if (a < 0) throw new Error('too small');
    return a + b;
  },
  bytes: async (n) => ({ made: new Uint8Array(n) }),
  take: async (bytes) => bytes.length,
};

test('methods answer across a port, and their failures come back', async () => {
  const { port1, port2 } = new MessageChannel();
  serve(port2 as unknown as Port, async () => adder);
  const far = await callOver<Adder>(port1 as unknown as Port, ['add', 'bytes', 'take'], ['take']);
  expect(await Promise.all([far.add(1, 2), far.add(3, 4)])).toEqual([3, 7]);
  await expect(far.add(-1, 0)).rejects.toThrow('too small');
  expect((await far.bytes(5)).made).toHaveLength(5);
  const given = new Uint8Array(6);
  expect(await far.take(given)).toBe(6);
  expect(given).toHaveLength(0); // handed over
  port1.close();
});

test('an object that does not load is an error at the other end', async () => {
  const { port1, port2 } = new MessageChannel();
  serve(port2 as unknown as Port, () => Promise.reject(new Error('missing')));
  await expect(callOver<Adder>(port1 as unknown as Port, ['add'])).rejects.toThrow('missing');
  port1.close();
});
