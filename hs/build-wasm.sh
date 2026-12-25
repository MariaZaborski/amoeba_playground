#!/usr/bin/env bash
# Builds the Haskell core for the browser into web/src/wasm-out. Toolchain: docs/setup-wasm.md.
set -euo pipefail
cd "$(dirname "$0")"
source ~/.ghc-wasm/env
wasm32-wasi-cabal build exe:amoeba-core exe:amoeba-export exe:amoeba-print
out=../web/src/wasm-out
mkdir -p "$out"
# amoeba-core: the timeline. amoeba-export: GIF and APNG, loaded only when someone exports one.
# amoeba-print: kits for print shops, loaded only when someone asks for one.
for exe in amoeba-core amoeba-export amoeba-print; do
  cp "$(wasm32-wasi-cabal list-bin "exe:$exe")" "$out/$exe.wasm"
  "$(wasm32-wasi-ghc --print-libdir)/post-link.mjs" -i "$out/$exe.wasm" -o "$out/$exe.jsffi.js"
done
