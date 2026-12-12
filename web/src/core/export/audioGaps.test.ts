import { expect, test } from 'vitest';
import type { EncodedPacket } from 'mediabunny';
import { withGaps } from './audioGaps';

// Just enough of a packet for withGaps: a timestamp, a duration and clone.
const packet = (timestamp: number, duration = 0.1, kind = 'sound'): EncodedPacket =>
  ({ timestamp, duration, kind, clone: (o: { timestamp?: number; duration?: number }) => packet(o.timestamp ?? timestamp, o.duration ?? duration, kind) }) as unknown as EncodedPacket;

async function* from(list: EncodedPacket[]) {
  yield* list;
}

async function collect(it: AsyncIterable<EncodedPacket>) {
  const out: [number, number, string][] = [];
  for await (const p of it) out.push([+p.timestamp.toFixed(3), +p.duration.toFixed(3), (p as unknown as { kind: string }).kind]);
  return out;
}

const sound = [0, 0.1, 0.2, 0.3, 0.4].map((t) => packet(t));

test('silence fills each gap and later sound moves by its length', async () => {
  const quiet = async () => [0, 0.1, 0.2].map((t) => packet(t, 0.1, 'quiet'));
  const out = await collect(withGaps(from(sound), [{ atUs: 200_000, lengthUs: 250_000 }], quiet));
  expect(out).toEqual([
    [0, 0.1, 'sound'],
    [0.1, 0.1, 'sound'],
    [0.2, 0.1, 'quiet'],
    [0.3, 0.1, 'quiet'],
    [0.4, 0.05, 'quiet'],
    [0.45, 0.1, 'sound'],
    [0.55, 0.1, 'sound'],
    [0.65, 0.1, 'sound'],
  ]);
});

test('two gaps add up, and without an encoder the sound is only moved', async () => {
  const out = await collect(
    withGaps(from(sound), [{ atUs: 300_000, lengthUs: 100_000 }, { atUs: 100_000, lengthUs: 200_000 }], async () => null),
  );
  expect(out.map(([t]) => t)).toEqual([0, 0.3, 0.4, 0.6, 0.7]);
});

test('no gaps leaves the packets alone', async () => {
  const out = await collect(withGaps(from(sound), [], async () => null));
  expect(out.map(([t]) => t)).toEqual([0, 0.1, 0.2, 0.3, 0.4]);
});
