// The Haskell timeline core, compiled to WebAssembly by hs/build-wasm.sh. Loading follows docs/setup-wasm.md.
import type { LinkResult, PlateClient, PlateResult, Preset, RisoClient, RisoResult, TimelineClient, TimelineResult } from '../contract';
import { instantiateGhcWasm, type BuildOutput } from '../ghcWasm';

/** The `evaluate` export of amoeba-core.wasm: presets JSON and request JSON in, result JSON out. */
export type EvaluateExport = (presetsJson: string, requestJson: string) => string;
/** The `readLink` export: presets JSON, timing JSON and the link's text in, the fitted link JSON out. */
export type ReadLinkExport = (presetsJson: string, timingJson: string, linkJson: string) => string;
/** The `risoFrames` export: riso request JSON in, result JSON out. Builds before the riso tool lack it. */
export type RisoFramesExport = (requestJson: string) => string;
/** What `cutPlate` needs: pixels go through a buffer in the module's memory, and `coreTake` copies the last field into one. */
export interface PlateExports {
  memory: WebAssembly.Memory;
  coreAlloc(bytes: number): number;
  coreFree(pointer: number): void;
  cutPlate(requestJson: string, alpha: number, bytes: number): string;
  coreTake(pointer: number): void;
}
export interface CoreExports { evaluate: EvaluateExport; readLink: ReadLinkExport; risoFrames?: RisoFramesExport; plate?: PlateExports }

export type { BuildOutput };

// Globs, not imports, so a missing wasm-out folder is not a build error.
const built: BuildOutput = {
  wasmUrl: Object.values(import.meta.glob('../../wasm-out/amoeba-core.wasm', { query: '?url', import: 'default' }))[0],
  jsffi: Object.values(import.meta.glob('../../wasm-out/amoeba-core.jsffi.js', { import: 'default' }))[0],
};

const loaded = new WeakMap<BuildOutput, Promise<CoreExports | null>>();

/** The wasm timeline client, or null when the build output is absent or fails to load (the page then uses the stand-in). */
export async function loadWasmTimeline(presets: Preset[], output: BuildOutput = built): Promise<TimelineClient | null> {
  const exports = await load(output);
  return exports ? clientFor(exports, presets) : null;
}

/** The wasm riso client, or null when the build output is absent, fails to load or predates `risoFrames`. */
export async function loadWasmRiso(output: BuildOutput = built): Promise<RisoClient | null> {
  const risoFrames = (await load(output))?.risoFrames;
  return risoFrames ? risoClientFor(risoFrames) : null;
}

export function risoClientFor(risoFrames: RisoFramesExport): RisoClient {
  return { risoFrames: async (request) => JSON.parse(risoFrames(JSON.stringify(request))) as RisoResult };
}

/** The wasm plate client, or null when the build output is absent, fails to load or predates `cutPlate`. It has no stand-in. */
export async function loadWasmPlate(output: BuildOutput = built): Promise<PlateClient | null> {
  const plate = (await load(output))?.plate;
  return plate ? plateClientFor(plate) : null;
}

function plateClientFor(core: PlateExports): PlateClient {
  // The memory's buffer is replaced when it grows, so it is read again for every copy.
  const withBuffer = <T>(bytes: number, use: (pointer: number) => T): T => {
    const pointer = core.coreAlloc(bytes);
    try {
      return use(pointer);
    } finally {
      core.coreFree(pointer);
    }
  };
  return {
    cutPlate: async (request, alpha) => {
      const answer = withBuffer(alpha.length, (pointer) => {
        new Uint8Array(core.memory.buffer, pointer, alpha.length).set(alpha);
        return core.cutPlate(JSON.stringify(request), pointer, alpha.length);
      });
      if (!answer) throw new Error('cutPlate failed inside the wasm module');
      const result = JSON.parse(answer) as PlateResult;
      if (!result.ok) return { result, field: null };
      const bytes = 4 * result.grid[0] * result.grid[1];
      const field = withBuffer(bytes, (pointer) => {
        core.coreTake(pointer);
        return new Float32Array(core.memory.buffer.slice(pointer, pointer + bytes));
      });
      return { result, field };
    },
  };
}

function load(output: BuildOutput): Promise<CoreExports | null> {
  let core = loaded.get(output);
  if (!core) {
    core = instantiate(output); // once per build output, so a failure is logged once
    loaded.set(output, core);
  }
  return core;
}

export function clientFor(core: CoreExports, presets: Preset[]): TimelineClient {
  const presetsJson = JSON.stringify(presets);
  return {
    evaluate: async (request) => JSON.parse(core.evaluate(presetsJson, JSON.stringify(request))) as TimelineResult,
    readLink: async (linkJson, timing) => JSON.parse(core.readLink(presetsJson, JSON.stringify(timing), linkJson)) as LinkResult,
  };
}

async function instantiate(output: BuildOutput): Promise<CoreExports | null> {
  if (!output.wasmUrl || !output.jsffi) return null;
  try {
    const exports = await instantiateGhcWasm(output);
    const { evaluate, readLink, risoFrames, cutPlate } = exports;
    if (typeof evaluate !== 'function' || typeof readLink !== 'function') throw new Error('amoeba-core.wasm lacks evaluate or readLink; rebuild it');
    return {
      evaluate: evaluate as EvaluateExport,
      readLink: readLink as ReadLinkExport,
      ...(typeof risoFrames === 'function' ? { risoFrames: risoFrames as RisoFramesExport } : {}),
      ...(typeof cutPlate === 'function' ? { plate: exports as unknown as PlateExports } : {}),
    };
  } catch (e) {
    console.warn('The Haskell timeline could not load; using the TypeScript stand-in.', e);
    return null;
  }
}
