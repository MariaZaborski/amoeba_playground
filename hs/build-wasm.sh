#!/usr/bin/env bash
# Builds the Haskell core for the browser into web/src/wasm-out. Toolchain: docs/setup-wasm.md.
set -euo pipefail
cd "$(dirname "$0")"
source ~/.ghc-wasm/env
wasm32-wasi-cabal build exe:amoeba-core
out=../web/src/wasm-out
mkdir -p "$out"
cp "$(wasm32-wasi-cabal list-bin exe:amoeba-core)" "$out/amoeba-core.wasm"
"$(wasm32-wasi-ghc --print-libdir)/post-link.mjs" -i "$out/amoeba-core.wasm" -o "$out/amoeba-core.jsffi.js"
