// The Haskell timeline core, compiled to WebAssembly by hs/build-wasm.sh. Loading follows docs/setup-wasm.md.
import type { Preset, TimelineClient, TimelineResult } from '../contract';

/** The `evaluate` export of amoeba-core.wasm: presets JSON and request JSON in, result JSON out. */
export type EvaluateExport = (presetsJson: string, requestJson: string) => string;

/** Loaders for the two build outputs; either is missing when the wasm has not been built. */
export interface BuildOutput {
  wasmUrl?: () => Promise<unknown>;
  jsffi?: () => Promise<unknown>;
}

type JsffiFactory = (exports: Record<string, unknown>) => WebAssembly.ModuleImports;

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
    const [url, makeJsffi, { WASI, OpenFile, File, ConsoleStdout }] = await Promise.all([
      output.wasmUrl() as Promise<string>,
      output.jsffi() as Promise<JsffiFactory>,
      import('@bjorn3/browser_wasi_shim'),
    ]);
    const wasi = new WASI(
      [],
      [],
      [
        new OpenFile(new File([])), // stdin
        ConsoleStdout.lineBuffered((m) => console.log(m)), // stdout
        ConsoleStdout.lineBuffered((m) => console.warn(m)), // stderr
      ],
      { debug: false },
    );
    const exports: Record<string, unknown> = {};
    const { instance } = await WebAssembly.instantiateStreaming(fetch(url), {
      ghc_wasm_jsffi: makeJsffi(exports),
      wasi_snapshot_preview1: wasi.wasiImport,
    });
    Object.assign(exports, instance.exports); // the glue needs the exports: tie the knot
    wasi.initialize(instance as Parameters<typeof wasi.initialize>[0]); // calls _initialize exactly once
    return exports.evaluate as EvaluateExport;
  } catch (e) {
    console.warn('The Haskell timeline could not load; using the TypeScript stand-in.', e);
    return null;
  }
}
