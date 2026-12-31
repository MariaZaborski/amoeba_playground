// The Haskell timeline core, compiled to WebAssembly by hs/build-wasm.sh. Loading follows docs/setup-wasm.md.
import type { BarrierResult, CelClient, CelResult, DiffResult, LinkResult, PlateClient, PlateResult, PortraitSize, Preset, RisoClient, RisoResult, TachieClient, TachieResult, TimelineClient, TimelineResult, WatercolorClient } from '../contract';
import { instantiateGhcWasm, type BuildOutput } from '../ghcWasm';

/** The `evaluate` export of amoeba-core.wasm: presets JSON and request JSON in, result JSON out. */
export type EvaluateExport = (presetsJson: string, requestJson: string) => string;
/** The `readLink` export: presets JSON, timing JSON and the link's text in, the fitted link JSON out. */
export type ReadLinkExport = (presetsJson: string, timingJson: string, linkJson: string) => string;
/** The `risoFrames` export: riso request JSON in, result JSON out. Builds before the riso tool lack it. */
export type RisoFramesExport = (requestJson: string) => string;
/** Pixels go through a buffer in the module's memory, and `coreTake` copies the bytes the last call made into one. */
interface PixelExports {
  memory: WebAssembly.Memory;
  coreAlloc(bytes: number): number;
  coreFree(pointer: number): void;
  coreTake(pointer: number): void;
}
export interface PlateExports extends PixelExports {
  cutPlate(requestJson: string, alpha: number, bytes: number): string;
}
export interface TachieExports extends PixelExports {
  tachieMotion(requestJson: string): string;
  diffMask(sizeJson: string, pictures: number, bytes: number): string;
  swayWeights(sizeJson: string, pictures: number, bytes: number): string;
}
export interface BarrierExports extends PixelExports {
  waterBarrier(requestJson: string, lineart: number, bytes: number): string;
}
/** The `celFrames` export: cel request JSON in, result JSON out. Builds before Anime Cel lack it. */
export type CelFramesExport = (requestJson: string) => string;
export interface CoreExports { evaluate: EvaluateExport; readLink: ReadLinkExport; risoFrames?: RisoFramesExport; celFrames?: CelFramesExport; plate?: PlateExports; tachie?: TachieExports; barrier?: BarrierExports }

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

/** The wasm client for Anime Cel, or null when the build output is absent, fails to load or predates it. It has no stand-in. */
export async function loadWasmCel(output: BuildOutput = built): Promise<CelClient | null> {
  const celFrames = (await load(output))?.celFrames;
  return celFrames ? { celFrames: async (request) => JSON.parse(celFrames(JSON.stringify(request))) as CelResult } : null;
}

/** The wasm plate client, or null when the build output is absent, fails to load or predates `cutPlate`. It has no stand-in. */
export async function loadWasmPlate(output: BuildOutput = built): Promise<PlateClient | null> {
  const plate = (await load(output))?.plate;
  return plate ? plateClientFor(plate) : null;
}

function plateClientFor(core: PlateExports): PlateClient {
  return {
    cutPlate: async (request, alpha) => {
      const answer = withPixels(core, [alpha], (pointer, bytes) => core.cutPlate(JSON.stringify(request), pointer, bytes));
      if (!answer) throw new Error('cutPlate failed inside the wasm module');
      const result = JSON.parse(answer) as PlateResult;
      return { result, field: result.ok ? new Float32Array(taken(core, 4 * result.grid[0] * result.grid[1])) : null };
    },
  };
}

/** The wasm client for Living Tachie, or null when the build output is absent, fails to load or predates it. It has no stand-in. */
export async function loadWasmTachie(output: BuildOutput = built): Promise<TachieClient | null> {
  const tachie = (await load(output))?.tachie;
  return tachie ? tachieClientFor(tachie) : null;
}

function tachieClientFor(core: TachieExports): TachieClient {
  const pixels = ({ width, height }: PortraitSize) => width * height;
  return {
    tachieMotion: async (request) => JSON.parse(core.tachieMotion(JSON.stringify(request))) as TachieResult,
    diffMask: async (size, base, variant) => {
      const answer = withPixels(core, [base, variant], (pointer, bytes) => core.diffMask(JSON.stringify(size), pointer, bytes));
      if (!answer) throw new Error('diffMask failed inside the wasm module');
      const result = JSON.parse(answer) as DiffResult;
      return { result, mask: result.ok ? new Uint8Array(taken(core, pixels(size))) : null };
    },
    swayWeights: async (size, painted, alpha) => {
      const answer = withPixels(core, [painted, alpha], (pointer, bytes) => core.swayWeights(JSON.stringify(size), pointer, bytes));
      if (!answer || !(JSON.parse(answer) as { ok: boolean }).ok) throw new Error('swayWeights failed inside the wasm module');
      return new Uint8Array(taken(core, pixels(size)));
    },
  };
}

/** The wasm client for Watercolor, or null when the build output is absent, fails to load or predates it. It has no stand-in. */
export async function loadWasmWatercolor(output: BuildOutput = built): Promise<WatercolorClient | null> {
  const core = (await load(output))?.barrier;
  if (!core) return null;
  return {
    waterBarrier: async (request, lineart) => {
      const answer = withPixels(core, [lineart], (pointer, bytes) => core.waterBarrier(JSON.stringify(request), pointer, bytes));
      if (!answer) throw new Error('waterBarrier failed inside the wasm module');
      const result = JSON.parse(answer) as BarrierResult;
      return { result, mask: result.ok ? new Uint8Array(taken(core, request.cells[0] * request.cells[1])) : null };
    },
  };
}

// The memory's buffer is replaced when it grows, so it is read again for every copy.
function withBuffer<T>(core: PixelExports, bytes: number, use: (pointer: number) => T): T {
  const pointer = core.coreAlloc(bytes);
  try {
    return use(pointer);
  } finally {
    core.coreFree(pointer);
  }
}

/** Calls the module with pictures laid one after the other in its memory. */
function withPixels<T>(core: PixelExports, pictures: ArrayLike<number>[], use: (pointer: number, bytes: number) => T): T {
  const bytes = pictures.reduce((sum, p) => sum + p.length, 0);
  return withBuffer(core, bytes, (pointer) => {
    const memory = new Uint8Array(core.memory.buffer, pointer, bytes);
    pictures.reduce((at, p) => (memory.set(p, at), at + p.length), 0);
    return use(pointer, bytes);
  });
}

/** The bytes the last call made. */
function taken(core: PixelExports, bytes: number): ArrayBuffer {
  return withBuffer(core, bytes, (pointer) => {
    core.coreTake(pointer);
    return core.memory.buffer.slice(pointer, pointer + bytes) as ArrayBuffer;
  });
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
    const { evaluate, readLink, risoFrames, celFrames, cutPlate, swayWeights, waterBarrier } = exports;
    if (typeof evaluate !== 'function' || typeof readLink !== 'function') throw new Error('amoeba-core.wasm lacks evaluate or readLink; rebuild it');
    return {
      evaluate: evaluate as EvaluateExport,
      readLink: readLink as ReadLinkExport,
      ...(typeof risoFrames === 'function' ? { risoFrames: risoFrames as RisoFramesExport } : {}),
      ...(typeof celFrames === 'function' ? { celFrames: celFrames as CelFramesExport } : {}),
      ...(typeof cutPlate === 'function' ? { plate: exports as unknown as PlateExports } : {}),
      ...(typeof swayWeights === 'function' ? { tachie: exports as unknown as TachieExports } : {}),
      ...(typeof waterBarrier === 'function' ? { barrier: exports as unknown as BarrierExports } : {}),
    };
  } catch (e) {
    console.warn('The Haskell timeline could not load; using the TypeScript stand-in.', e);
    return null;
  }
}
