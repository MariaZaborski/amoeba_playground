import { WASI, OpenFile, File, ConsoleStdout } from '@bjorn3/browser_wasi_shim';
import wasmUrl from './wasm/proof.wasm?url';
import makeJsffi from './wasm/proof.jsffi.js';

const out = document.getElementById('out');
try {
  const wasi = new WASI([], [], [
    new OpenFile(new File([])),
    ConsoleStdout.lineBuffered((m) => console.log(m)),
    ConsoleStdout.lineBuffered((m) => console.warn(m)),
  ]);
  const exports = {};
  const t0 = performance.now();
  const { instance } = await WebAssembly.instantiateStreaming(fetch(wasmUrl), {
    ghc_wasm_jsffi: makeJsffi(exports),
    wasi_snapshot_preview1: wasi.wasiImport,
  });
  Object.assign(exports, instance.exports);
  wasi.initialize(instance);
  const t1 = performance.now();
  const result = exports.evaluate('[]', '{"a":1}');
  const t2 = performance.now();
  out.textContent = result;
  out.dataset.timing = JSON.stringify({ loadMs: Math.round(t1 - t0), callMs: +(t2 - t1).toFixed(2) });
} catch (e) {
  out.textContent = 'ERROR ' + (e?.stack ?? e);
}
