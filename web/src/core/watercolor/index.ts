import type { WatercolorClient } from '../contract';
import { callWorker } from '../rpc';

/** Watercolor's Haskell function in a worker of its own, or null when the wasm module did not load. It has no stand-in. */
export function createWatercolorClient(): Promise<WatercolorClient | null> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  return callWorker<WatercolorClient>(worker, ['waterBarrier']).catch((e) => {
    console.warn('Watercolor could not load.', e);
    return null;
  });
}
