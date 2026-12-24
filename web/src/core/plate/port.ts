// The plate client across a message port, so that cutting runs in a worker and never holds up the page.
import type { PlateClient, PlateRequest } from '../contract';

type Answer = Awaited<ReturnType<PlateClient['cutPlate']>>;
type Ask = { id: number; request: PlateRequest; alpha: Uint8Array };
type Reply = { ready: boolean } | { id: number; answer: Answer } | { id: number; error: string };

/** What a Worker, a worker's own scope and a MessagePort share. */
interface Port {
  onmessage: ((e: MessageEvent) => unknown) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
}

/** Serves plates on a port, after telling the other end whether the module loaded. */
export function answerPlates(port: Port, load: () => Promise<PlateClient | null>): void {
  const reply = (message: Reply, transfer: Transferable[] = []) => port.postMessage(message, transfer);
  const loading = load();
  port.onmessage = async ({ data }) => {
    const { id, request, alpha } = data as Ask;
    try {
      const answer = await (await loading)!.cutPlate(request, alpha);
      reply({ id, answer }, answer.field ? [answer.field.buffer] : []);
    } catch (e) {
      reply({ id, error: String(e) });
    }
  };
  loading.then((client) => reply({ ready: client !== null }), () => reply({ ready: false }));
}

/** The client at the other end; null when the module did not load there. */
export function plateOverPort(port: Port): Promise<PlateClient | null> {
  const waiting = new Map<number, { resolve: (answer: Answer) => void; reject: (e: Error) => void }>();
  let last = 0;
  const client: PlateClient = {
    cutPlate: (request, alpha) =>
      new Promise((resolve, reject) => {
        waiting.set(++last, { resolve, reject });
        port.postMessage({ id: last, request, alpha } satisfies Ask, []);
      }),
  };
  return new Promise((resolve) => {
    port.onmessage = ({ data }) => {
      const message = data as Reply;
      if ('ready' in message) return resolve(message.ready ? client : null);
      const asked = waiting.get(message.id);
      waiting.delete(message.id);
      if ('error' in message) asked?.reject(new Error(message.error));
      else asked?.resolve(message.answer);
    };
  });
}
