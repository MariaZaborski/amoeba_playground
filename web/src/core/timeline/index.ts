import type { Preset, TimelineClient } from '../contract';
import { evaluateStandin } from './standin';

/** The one way the app evaluates timelines. Backed by the TypeScript stand-in until the Haskell wasm core is wired in. */
export async function createTimelineClient(presets: Preset[]): Promise<TimelineClient> {
  return { evaluate: async (request) => evaluateStandin(presets, request) };
}
