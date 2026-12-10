# Building the Haskell code for the browser (wasm)

Recorded from the wasm proof on 2026-12-03 (W's Linux machine). Linux x86_64 only: the installer does not run on plain Windows (WSL2 would be needed). H never has to build wasm; W's machine and CI do.

## Install the toolchain (once, about 6.4 GB in `~/.ghc-wasm`)

Needs `curl`, `jq`, `unzip`, `zstd`. No sudo.

```bash
curl https://gitlab.haskell.org/haskell-wasm/ghc-wasm-meta/-/raw/master/bootstrap.sh | sh
source ~/.ghc-wasm/env
wasm32-wasi-ghc --version   # The Glorious Glasgow Haskell Compilation System, version 9.14.1.20260731
```

- Installed from `ghc-wasm-meta` commit `4c5d059d1c5a00240a818704406ff79c003cdab2` (default flavour `9.14`).
- It brings its own `cabal` (3.14.2.0) as `wasm32-wasi-cabal`. Use that one; the installer's README warns that cabal 3.16 has a fatal regression for this target.
- `aeson`, `text` and `bytestring` build for wasm from Hackage with no changes.

## Now: the real module

The proof below is kept as the record of how the toolchain was worked out; `spike/wasm-proof/` is gone. The real module is `exe:amoeba-core` in `hs/amoeba.cabal` (`hs/wasm/Core.hs`, buildable only on wasm32). Build it with `hs/build-wasm.sh`, which writes `web/src/wasm-out/amoeba-core.{wasm,jsffi.js}` (about 3 MB, 726 KB gzipped). CI does the same in job `hs-wasm`, with `~/.ghc-wasm` cached, and the `web` job downloads the result before `test` and `build`. `pnpm -C web test` then also runs every golden example through the wasm module.

## The Haskell side (from the proof)

The cabal stanza that builds the browser module:

```cabal
executable proof
  main-is:          Main.hs
  build-depends:    base, aeson, bytestring, text, ghc-experimental
  ghc-options:      -no-hs-main -optl-mexec-model=reactor "-optl-Wl,--export=evaluate"
```

- `ghc-experimental` (a GHC boot package) provides `GHC.Wasm.Prim`.
- Import the constructor too, or GHC refuses to marshal it: `import GHC.Wasm.Prim (JSString (..), fromJSString, toJSString)`.
- The export, synchronous so JavaScript gets the string back directly:

```haskell
foreign export javascript "evaluate sync"
  evaluateJs :: JSString -> JSString -> IO JSString
```

- The module still needs a `main` (`main = pure ()`); it is never called.
- Sync exports cannot pass a Haskell exception to JavaScript, so the exported function must be total (`evaluateJson` already is).

## Build and post-link

```bash
source ~/.ghc-wasm/env
wasm32-wasi-cabal update            # first time only
wasm32-wasi-cabal build exe:proof
wasm="$(wasm32-wasi-cabal list-bin exe:proof)"
"$(wasm32-wasi-ghc --print-libdir)/post-link.mjs" -i "$wasm" -o proof.jsffi.js
```

Output: `proof.wasm` (2.4 MB, 614 KB gzipped) and `proof.jsffi.js` (4 KB, the JavaScript glue).

## Loading it in the page

The module imports 20 WASI functions (`fd_write`, `clock_time_get`, `path_open`, ...), so the page needs a WASI implementation. We use `@bjorn3/browser_wasi_shim` 0.4.2 (MIT OR Apache-2.0).

```js
import { WASI, OpenFile, File, ConsoleStdout } from '@bjorn3/browser_wasi_shim';
import wasmUrl from './wasm/proof.wasm?url';
import makeJsffi from './wasm/proof.jsffi.js';

const wasi = new WASI([], [], [
  new OpenFile(new File([])),                                   // stdin
  ConsoleStdout.lineBuffered((m) => console.log(m)),           // stdout
  ConsoleStdout.lineBuffered((m) => console.warn(m)),          // stderr
], { debug: false });
const exports = {};
const { instance } = await WebAssembly.instantiateStreaming(fetch(wasmUrl), {
  ghc_wasm_jsffi: makeJsffi(exports),
  wasi_snapshot_preview1: wasi.wasiImport,
});
Object.assign(exports, instance.exports);   // the glue needs the exports: tie the knot
wasi.initialize(instance);                  // calls _initialize exactly once
const reply = exports.evaluate('[]', '{"a":1}');
```

- The site's Content-Security-Policy already allows this: `script-src 'self' 'wasm-unsafe-eval'`.
- Vite serves `.wasm` with the right content type in dev and copies it to `dist/assets` in the build.

## Result of the proof

| Where | Result |
|---|---|
| Firefox (headless, Linux), Vite dev server | `{"echo":{"a":1},"note":"from Haskell","ok":true,"presetsLength":2}`; load 34 ms, call under 1 ms |
| Firefox (headless, Linux), production build | same; load 132 ms, call 1 ms |
| Chrome, Safari | not checked: neither is installed on W's machine |

## Problems on the way

- `Could not load module 'GHC.Wasm.Prim' ... hidden package ghc-experimental`: add `ghc-experimental` to `build-depends`.
- `'JSString' cannot be marshalled ... its data constructor is not in scope`: import `JSString (..)`.
- The shim prints `wasi: 0 0` to the console unless it is created with `{ debug: false }`.
