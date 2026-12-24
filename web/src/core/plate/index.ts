import type { PlateClient, PlateRequest } from '../contract';
import { plateOverPort } from './port';

export type PlateAnswer = Awaited<ReturnType<PlateClient['cutPlate']>>;

/** The plate client in a worker of its own, or null when the wasm module or the worker did not load. */
export function createPlateClient(): Promise<PlateClient | null> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  return Promise.race([plateOverPort(worker), new Promise<null>((resolve) => (worker.onerror = () => resolve(null)))]);
}

/**
 * Sends requests one at a time. While one runs only the newest waiting request is kept, so dragging a slider
 * never queues up work, and an old answer never comes after a newer one. The answer is null when the call throws.
 */
export function followPlate(client: PlateClient, onAnswer: (key: string, answer: PlateAnswer | null) => void): (key: string, request: PlateRequest, alpha: Uint8Array) => void {
  type Asked = { key: string; request: PlateRequest; alpha: Uint8Array };
  let running = false;
  let waiting: Asked | null = null;

  async function run(first: Asked) {
    running = true;
    for (let asked: Asked | null = first; asked; asked = waiting) {
      waiting = null;
      let answer: PlateAnswer | null = null;
      try {
        answer = await client.cutPlate(asked.request, asked.alpha);
      } catch (e) {
        console.warn('The acrylic could not be cut.', e);
      }
      onAnswer(asked.key, answer);
    }
    running = false;
  }

  return (key, request, alpha) => {
    if (running) waiting = { key, request, alpha };
    else void run({ key, request, alpha });
  };
}
