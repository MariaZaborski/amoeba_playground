// The page's side of the print kit's worker. The worker starts with the first plan and is thrown away after a kit,
// or to stop one: a wasm module never gives memory back.
import type { KitPlan, PrintJob } from '../contract';

/** The picture's own file, and where in it the job's picture starts, in the file's pixels. */
export interface KitSource { file: Blob; crop: { x: number; y: number } }
export interface Progress { done: number; total: number }

export type Ask = { id: number; job: PrintJob; small: Uint8Array } | { id: number; job: PrintJob; small: Uint8Array; source: KitSource };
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
  plan(job: PrintJob, small: Uint8Array): Promise<KitPlan | null>;
  /** The kit as a ZIP; null when it was stopped. */
  make(job: PrintJob, small: Uint8Array, source: KitSource, onProgress: (p: Progress) => void): Promise<Blob | null>;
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

  function ask(message: { job: PrintJob; small: Uint8Array; source?: KitSource }, onProgress?: Call['onProgress']): Promise<Reply | null> {
    return new Promise((resolve, reject) => {
      const id = ++last;
      calls.set(id, { resolve, reject, onProgress });
      open().postMessage({ id, ...message } as Ask);
    });
  }

  return {
    plan(job, small) {
      return new Promise((resolve, reject) => {
        const run = async () => {
          planning = true;
          try {
            const reply = await ask({ job, small });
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
    async make(job, small, source, onProgress) {
      try {
        const reply = await ask({ job, small, source }, onProgress);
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
