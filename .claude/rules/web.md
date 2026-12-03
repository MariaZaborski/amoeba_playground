---
paths:
  - "web/**"
---

# TypeScript / web rules

- **No image data over the network.** No fetch, analytics or error reporting that could carry user art.
- **GPU limits.** Check `MAX_TEXTURE_SIZE` before allocating textures. Fall back to tiles (or to the Haskell path) for large images, especially on iOS Safari.
- **Shaders draw, they don't decide.** Per-frame parameters come from the timeline (Haskell, or a `TODO(hs-port)` stopgap), not from ad-hoc math in TS.
- **Export formats.** MP4 via WebCodecs is the default for social media. APNG, animated WebP (libwebp wasm) and GIF are for CCFOLIA, OBS and Discord.
- **Lazy-load wasm.** Load the print/export module only when the user asks for a production file.
