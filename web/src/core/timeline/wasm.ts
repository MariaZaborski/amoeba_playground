// The Haskell timeline core, compiled to WebAssembly by hs/build-wasm.sh. Loading follows docs/setup-wasm.md.
import type { Preset, TimelineClient, TimelineResult } from '../contract';
import { instantiateGhcWasm, type BuildOutput } from '../ghcWasm';

/** The `evaluate` export of amoeba-core.wasm: presets JSON and request JSON in, result JSON out. */
export type EvaluateExport = (presetsJson: string, requestJson: string) => string;

export type { BuildOutput };

// Globs, not imports, so a missing wasm-out folder is not a build error.
const built: BuildOutput = {
  wasmUrl: Object.values(import.meta.glob('../../wasm-out/amoeba-core.wasm', { query: '?url', import: 'default' }))[0],
  jsffi: Object.values(import.meta.glob('../../wasm-out/amoeba-core.jsffi.js', { import: 'default' }))[0],
};

const loaded = new WeakMap<BuildOutput, Promise<EvaluateExport | null>>();

/** The wasm timeline client, or null when the build output is absent or fails to load (the page then uses the stand-in). */
export async function loadWasmTimeline(presets: Preset[], output: BuildOutput = built): Promise<TimelineClient | null> {
  let core = loaded.get(output);
  if (!core) {
    core = instantiate(output); // once per build output, so a failure is logged once
    loaded.set(output, core);
  }
  const evaluate = await core;
  return evaluate ? clientFor(evaluate, presets) : null;
}

export function clientFor(evaluate: EvaluateExport, presets: Preset[]): TimelineClient {
  const presetsJson = JSON.stringify(presets);
  return { evaluate: async (request) => JSON.parse(evaluate(presetsJson, JSON.stringify(request))) as TimelineResult };
}

async function instantiate(output: BuildOutput): Promise<EvaluateExport | null> {
  if (!output.wasmUrl || !output.jsffi) return null;
  try {
    return (await instantiateGhcWasm(output)).evaluate as EvaluateExport;
  } catch (e) {
    console.warn('The Haskell timeline could not load; using the TypeScript stand-in.', e);
    return null;
  }
}
