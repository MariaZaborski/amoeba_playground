// Instantiates a module built by the GHC wasm backend (hs/build-wasm.sh), as docs/setup-wasm.md describes: a WASI
// shim for its system calls, and the generated glue for its JavaScript exports.

/** Loaders for a module's two build outputs; either is missing when the wasm has not been built. */
export interface BuildOutput {
  wasmUrl?: () => Promise<unknown>;
  jsffi?: () => Promise<unknown>;
}

type JsffiFactory = (exports: Record<string, unknown>) => WebAssembly.ModuleImports;

/** The module's exports, memory included; throws when the build output is missing or fails to load. */
export async function instantiateGhcWasm(output: BuildOutput): Promise<Record<string, unknown>> {
  if (!output.wasmUrl || !output.jsffi) throw new Error('the wasm module has not been built');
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
  return exports;
}
