import type { RisoClient } from '../contract';
import { loadWasmRiso } from '../timeline/wasm';
import { risoFramesStandin } from './standin';

/** The one way the riso tool gets its frames: the Haskell wasm core when it is built and exports `risoFrames`, the TypeScript stand-in otherwise. */
export async function createRisoClient(): Promise<RisoClient> {
  return (await loadWasmRiso()) ?? { risoFrames: async (request) => risoFramesStandin(request) };
}
