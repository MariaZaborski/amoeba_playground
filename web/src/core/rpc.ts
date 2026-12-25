// Calls to an object of async methods across a message port, so that a wasm module can work in a worker.

/** What a Worker, a worker's own scope and a MessagePort share. */
export interface Port {
  onmessage: ((e: MessageEvent) => unknown) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
}
type Methods = Record<string, (...args: never[]) => Promise<unknown>>;
type Ask = { id: number; call: string; args: unknown[] };
type Reply = { ready: true } | { failed: string } | { id: number; value: unknown } | { id: number; error: string };

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** The memory an answer can be handed over with instead of copied. */
const memoryOf = (value: unknown): Transferable[] =>
  value instanceof Uint8Array ? [value.buffer] : value && typeof value === 'object' ? Object.values(value).flatMap((v) => (v instanceof Uint8Array ? [v.buffer] : [])) : [];

/** Serves an object's methods on a port, after telling the other end whether it loaded. */
export function serve(port: Port, load: () => Promise<object>): void {
  const reply = (message: Reply, transfer: Transferable[] = []) => port.postMessage(message, transfer);
  const loading = load() as Promise<Methods>;
  port.onmessage = async ({ data }) => {
    const { id, call, args } = data as Ask;
    try {
      const value = await (await loading)[call](...(args as never[]));
      reply({ id, value }, memoryOf(value));
    } catch (e) {
      reply({ id, error: text(e) });
    }
  };
  loading.then(() => reply({ ready: true }), (e) => reply({ failed: text(e) }));
}

/** The object at the other end of a port; rejects when it did not load there. `gives` names the methods whose typed-array arguments are handed over, not copied. */
export function callOver<T extends object>(port: Port, methods: (keyof T & string)[], gives: (keyof T & string)[] = []): Promise<T> {
  const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (e: Error) => void }>();
  let last = 0;
  const far = Object.fromEntries(
    methods.map((call) => [
      call,
      (...args: unknown[]) =>
        new Promise((resolve, reject) => {
          waiting.set(++last, { resolve, reject });
          const transfer = gives.includes(call) ? args.flatMap((a) => (ArrayBuffer.isView(a) ? [a.buffer as ArrayBuffer] : [])) : [];
          port.postMessage({ id: last, call, args } satisfies Ask, transfer);
        }),
    ]),
  );
  return new Promise((resolve, reject) => {
    port.onmessage = ({ data }) => {
      const message = data as Reply;
      if ('ready' in message) return resolve(far as T);
      if ('failed' in message) return reject(new Error(message.failed));
      const asked = waiting.get(message.id);
      waiting.delete(message.id);
      if ('error' in message) asked?.reject(new Error(message.error));
      else asked?.resolve(message.value);
    };
  });
}

/** `callOver` a new worker, also rejecting when the worker's own script does not load. */
export function callWorker<T extends object>(worker: Worker, methods: (keyof T & string)[], gives: (keyof T & string)[] = []): Promise<T> {
  return Promise.race([callOver<T>(worker, methods, gives), new Promise<never>((_, reject) => (worker.onerror = () => reject(new Error('the worker did not load'))))]);
}
