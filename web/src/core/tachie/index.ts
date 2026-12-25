import type { TachieClient } from '../contract';
import { callWorker } from '../rpc';

/** Living Tachie's Haskell functions in a worker of their own, or null when the wasm module did not load. They have no stand-in. */
export function createTachieClient(): Promise<TachieClient | null> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  return callWorker<TachieClient>(worker, ['tachieMotion', 'diffMask', 'swayWeights']).catch((e) => {
    console.warn('Living Tachie could not load.', e);
    return null;
  });
}
