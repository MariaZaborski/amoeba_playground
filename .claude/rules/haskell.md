---
paths:
  - "hs/**"
---

# Haskell rules

- **Pure core, thin edges.** Keep functions pure; IO and JSFFI only at the export boundary.
- **Test natively, ship wasm.** Tests and the watercolor reference model run with the native GHC for speed. The wasm build must still compile before a PR is merged.
- **wasm32 integers.** `Int` and `Word` are 32-bit on the wasm backend. Use `Int64`/`Word64` for byte offsets and products of image dimensions that could overflow.
- **Buffers.** JSFFI doesn't marshal unboxed types such as `ByteArray#`. Pass pixel data as bytes in wasm memory, not element by element.
- **Large images.** Process print outputs (e.g. B5 at 600 dpi ≈ 4300×6070 px) in tiles and report progress. Never assume the whole image fits in one buffer pass.
- **Property tests (QuickCheck)** for every invariant the scope names, for example:
  - Timelines: no preset exceeds 3 flashes/s outside intense mode.
  - Acsta: the cut-line offset never self-intersects; the 白版 stays inside the art; the keychain hole respects the minimum margin; the base slot matches the acrylic thickness.
  - Determinism: the same preset and seed give identical output.
