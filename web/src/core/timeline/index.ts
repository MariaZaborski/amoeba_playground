import type { Preset, TimelineClient } from '../contract';
import { evaluateStandin, readLinkStandin } from './standin';
import { loadWasmTimeline } from './wasm';

let backend: 'wasm' | 'standin' = 'standin';

/** The one way the app evaluates timelines: the Haskell wasm core when it is built and loads, the TypeScript stand-in otherwise. */
export async function createTimelineClient(presets: Preset[]): Promise<TimelineClient> {
  const wasm = await loadWasmTimeline(presets);
  backend = wasm ? 'wasm' : 'standin';
  return (
    wasm ?? {
      evaluate: async (request) => evaluateStandin(presets, request),
      readLink: async (linkJson, timing) => readLinkStandin(presets, timing, linkJson),
    }
  );
}

/** Which backend the last `createTimelineClient` chose; valid once it has resolved. */
export function timelineBackend(): 'wasm' | 'standin' {
  return backend;
}
