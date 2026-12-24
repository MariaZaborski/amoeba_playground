// The page's side of the print kit's worker. The worker starts with the first plan and is thrown away after a kit,
// or to stop one: a wasm module never gives memory back.
import type { KitPlan, PrintJob } from '../contract';

type Size = { width: number; height: number };
/** A picture's own file, and which part of it the job is about, in the file's pixels; or pixels made on the page, one
 * byte each. */
export type KitSource = { file: Blob; crop: { x: number; y: number } & Size; mirrored?: boolean } | { pixels: Uint8Array };
/** What a kit is made from. For a riso book, the job's `pages` are all of its pages, and the pictures are theirs. */
export interface KitOrder {
  job: PrintJob;
  /** The small copies that a plan looks at: the plate's alpha grid for Acsta, each page's RGBA for riso. */
  smalls: Uint8Array[];
}
export interface Progress { done: number; total: number }

export type Ask = ({ id: number } & KitOrder) | ({ id: number; sources: KitSource[]; total: number } & KitOrder);
export type Reply = { id: number } & ({ plan: KitPlan } | { progress: Progress } | { zip: Blob } | { error: string });

/** The part of a Worker that the maker uses. */
export interface KitWorker {
  onmessage: ((e: MessageEvent<Reply>) => unknown) | null;
  onerror: ((e: ErrorEvent) => unknown) | null;
  postMessage(message: Ask): void;
  terminate(): void;
}

export interface KitMaker {
  /** Only the newest waiting plan is made; the ones it replaces answer null. */
  plan(order: KitOrder): Promise<KitPlan | null>;
  /** The kit as a ZIP, from the pictures in the job's order; null when it was stopped. `total` is the plan's files. */
  make(order: KitOrder, sources: KitSource[], total: number, onProgress: (p: Progress) => void): Promise<Blob | null>;
  /** Ends whatever runs. The next call starts afresh. */
  stop(): void;
}

const startWorker = (): KitWorker => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

export function createKitMaker(start: () => KitWorker = startWorker): KitMaker {
  type Call = { resolve: (reply: Reply | null) => void; reject: (e: Error) => void; onProgress?: (p: Progress) => void };
  let worker: KitWorker | null = null;
  let last = 0;
  const calls = new Map<number, Call>();
  let planning = false;
  let waiting: { run: () => void; drop: () => void } | null = null;

  function open(): KitWorker {
    if (worker) return worker;
    const w = (worker = start());
    w.onmessage = ({ data }) => {
      const call = calls.get(data.id);
      if (!call) return;
      if ('progress' in data) return call.onProgress?.(data.progress);
      calls.delete(data.id);
      if ('error' in data) call.reject(new Error(data.error));
      else call.resolve(data);
    };
    w.onerror = () => {
      const failed = [...calls.values()];
      close();
      failed.forEach((call) => call.reject(new Error('the print module did not load')));
    };
    return w;
  }

  function close() {
    worker?.terminate();
    worker = null;
    calls.clear();
  }

  function ask(message: KitOrder & { sources?: KitSource[]; total?: number }, onProgress?: Call['onProgress']): Promise<Reply | null> {
    return new Promise((resolve, reject) => {
      const id = ++last;
      calls.set(id, { resolve, reject, onProgress });
      open().postMessage({ id, ...message } as Ask);
    });
  }

  return {
    plan(order) {
      return new Promise((resolve, reject) => {
        const run = async () => {
          planning = true;
          try {
            const reply = await ask(order);
            resolve(reply && 'plan' in reply ? reply.plan : null);
          } catch (e) {
            reject(e);
          }
          planning = false;
          const next = waiting;
          waiting = null;
          next?.run();
        };
        if (!planning) return void run();
        waiting?.drop();
        waiting = { run, drop: () => resolve(null) };
      });
    },
    async make(order, sources, total, onProgress) {
      try {
        const reply = await ask({ ...order, sources, total }, onProgress);
        return reply && 'zip' in reply ? reply.zip : null;
      } finally {
        if (calls.size === 0) close();
      }
    },
    stop() {
      waiting?.drop();
      waiting = null;
      const stopped = [...calls.values()];
      close();
      stopped.forEach((call) => call.resolve(null));
    },
  };
}
