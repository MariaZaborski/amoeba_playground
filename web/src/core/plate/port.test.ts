import { expect, test } from 'vitest';
import type { PlateClient, PlateRequest } from '../contract';
import { answerPlates, plateOverPort } from './port';

const REQUEST: PlateRequest = { version: 1, piece: 'standee', width: 1, height: 1, mmPerCell: 0.5, margin: 2, hole: null };
const REFUSED = { result: { ok: false as const, error: { code: 'emptyDrawing' as const, path: 'alpha', message: '' } }, field: null };

/** Two ends of a channel on which messages are copied, as between a page and its worker. */
function connect(load: () => Promise<PlateClient | null>) {
  const { port1, port2 } = new MessageChannel();
  answerPlates(port2, load);
  return { client: plateOverPort(port1), close: () => (port1.close(), port2.close()) };
}

test('answers come back over the port, each to its own request', async () => {
  const { client, close } = connect(async () => ({
    cutPlate: async (request, alpha) => ({ result: { ...REFUSED.result, error: { ...REFUSED.result.error, message: `${request.margin} ${alpha[0]}` } }, field: null }),
  }));
  const plates = (await client)!;
  const answers = await Promise.all([plates.cutPlate(REQUEST, Uint8Array.of(7)), plates.cutPlate({ ...REQUEST, margin: 3 }, Uint8Array.of(8))]);
  expect(answers.map((a) => a.result.ok || a.result.error.message)).toEqual(['2 7', '3 8']);
  close();
});

test('the page keeps its alpha after sending it', async () => {
  const { client, close } = connect(async () => ({ cutPlate: async () => REFUSED }));
  const alpha = Uint8Array.of(1, 2, 3);
  await (await client)!.cutPlate(REQUEST, alpha);
  expect(Array.from(alpha)).toEqual([1, 2, 3]);
  close();
});

test('a failure on the other side rejects that request only', async () => {
  const { client, close } = connect(async () => ({
    cutPlate: async (request) => {
      if (request.margin === 3) throw new Error('out of memory');
      return REFUSED;
    },
  }));
  const plates = (await client)!;
  await expect(plates.cutPlate({ ...REQUEST, margin: 3 }, Uint8Array.of(1))).rejects.toThrow('out of memory');
  await expect(plates.cutPlate(REQUEST, Uint8Array.of(1))).resolves.toEqual(REFUSED);
  close();
});

test('there is no client when the module did not load', async () => {
  const { client, close } = connect(async () => null);
  expect(await client).toBeNull();
  close();
});
