# Impact Frames polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Undo/redo, a video-editor layout with manga-style bars, clips up to 60 s, holds and adjustable shake,
and an Export dialog with GIF, APNG and advanced options.

**Architecture:** Web state changes stay in `web/src/tools/impact`; timing (holds, shake) is Haskell timeline
math mirrored by the TypeScript stand-in; GIF/APNG/quantization are a new lazily loaded Haskell wasm module.

**Tech Stack:** Svelte 5 runes, TypeScript, Vite, Vitest, Playwright smoke; Haskell (GHC 9.14, wasm32-wasi),
hspec + QuickCheck; Mediabunny for MP4.

**Spec:** `docs/superpowers/specs/2026-12-11-impact-polish-design.md`

## Global Constraints

- No new npm, Cabal or wasm package; no network calls carrying image data.
- Copy: English, direct; no "unlock/elevate/seamless/robust/supercharge/delve"; no Inter/Roboto, no Tailwind
  palette, no gradients beyond black/white patterns, no heavy shadows.
- Flash limit 3/s by default, enforced on the output timeline (holds included).
- Determinism: every random value seeded from the request.
- Contract changes update `contract/README.md`, Haskell, the TS stand-in and golden examples together;
  `cabal run golden -- write ../contract` after any timeline change.
- Commits prefixed `hs:` / `web:` / `docs:` / `ci:`, English imperative.
- Done = `cabal test`, golden check, `hs/build-wasm.sh`, `pnpm -C web check|test|build`, smoke.

## Review Focus

- Undo during a brush stroke or slider drag: the step lands once, when the gesture ends.
- Undo after opening a new file: nothing from the old file comes back.
- A hold on the last frame, or overlapping holds: validation rejects overlap; the last frame can be held.
- Audio with holds when the codec cannot be encoded: video still exports, sound shifted with a gap.
- GIF/APNG of a 1080p clip: size defaults keep memory bounded; progress and cancel work.

---

### Task 1: Undo/redo history

**Files:** Create `web/src/tools/impact/history.ts`, `history.test.ts`; modify `Impact.svelte`, `paint.ts`,
`en.json`, `scripts/smoke.mjs`.

**Interfaces:**
- Produces: `createHistory<S>(limit = 100)` returning `{ push(step: Step<S>), undo(): Step<S> | null,
  redo(): Step<S> | null, clear(), canUndo, canRedo }` where
  `Step<S> = { kind: 'project'; before: S; after: S } | { kind: 'paint'; rect; before: Uint8Array; after: Uint8Array }`.
- `paint.ts`: `snapshot(rect) -> Uint8Array`, `restore(rect, data)`, and `stroke()` returns the dirty rect.

- [ ] Tests: push/undo/redo order; redo cleared by a new push; limit drops the oldest; clear.
- [ ] Implement history; project steps recorded on change end (pointerup, `change` events), paint steps per
      stroke (union rect of the stroke, before captured at pointerdown).
- [ ] Keyboard: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y; skipped when the target is an input of type text,
      number, a textarea or contenteditable.
- [ ] Buttons "Undo"/"Redo" above the preview; smoke: move a slider, undo, value restored.
- [ ] Commit `web: undo and redo for impacts, look, mask and brush strokes`.

### Task 2: Layout, buttons and manga bars

**Files:** `Impact.svelte`, `Timeline.svelte`, `LightControls.svelte`, `MaskControls.svelte`, shared CSS
(`web/src/app.css` or the tool's styles).

- [ ] Top bar, preview, transport bar, full-width timeline, right panel (spec 3+6).
- [ ] Button style; slider/timeline/progress style with hatching and screentone.
- [ ] Screenshots at desktop and phone widths; smoke still passes (update selectors if needed).
- [ ] Commit `web: video-editor layout, real buttons and manga-style bars`.

### Task 3: Longer clips

**Files:** `core/clip.ts` (+test), `Impact.svelte`, `core/export/frames.ts`, `docs/decisions.md`.

- [ ] `MAX_CLIP_US = 60_000_000`, `MAX_CLIP_BYTES = 500 * 1024 * 1024` (ClipError 'tooLarge'); tests.
- [ ] Mask cache LRU of 240 frames.
- [ ] ZIP estimated size; refuse past 2 GB.
- [ ] Decision row; commit `web: clips up to 60 s and 500 MB`.

### Task 4: Holds and shake in the timeline (Haskell + contract)

**Files:** `hs/src/Amoeba/Contract.hs`, `Contract/Validate.hs`, `Timeline/Eval.hs`, `Timeline/Flash.hs`,
`hs/test/*`, `contract/README.md`, `contract/examples/*`.

**Interfaces (JSON):**
- Request `holds?: [{ at: µs, durationUs: µs }]` (sorted, non-overlapping, ≤ 3, durationUs 1..1_000_000, at a
  frame time of the request, not with `loops: true`).
- Impact `shake?: { strength: 0..2, length: 0..1, axis: "both" | "x" | "y", rate: 1..4 }`.
- Result frame adds `source: Int` and `timeUs: Int`.
- Output frames: every source frame once; a held frame is then repeated `round(durationUs / d)` more times
  (`d` = that frame's own duration), each `d` long. Impacts' `at` maps to output time by adding the hold time
  before it. Effects and the flash limit run on output times.
- Shake: amplitude × strength; u past `length` gives 0 (length 0 = no shake); axis zeroes the other component;
  the noise index is `i div rate`.

- [ ] Tests (hspec + QuickCheck): no holds = old results plus `source = i`, `timeUs = frameTimes[i]`; output
      length; flash limit still ≤ 3/s on output; validation errors and paths; shake strength 0 = no shake.
- [ ] Implement; golden examples `clip-holds`, `still-shake`; README.
- [ ] Commit `hs: holds and per-impact shake in the timeline`.

### Task 5: Holds and shake in the web

**Files:** `core/contract.ts`, `core/timeline/standin.ts` (+tests), `project.ts`, `Impact.svelte`,
`Timeline.svelte`, `LightControls.svelte` (shake section), `core/export/mp4.ts` (+test), `frames.ts`.

- [ ] Stand-in mirrors Task 4 and passes the goldens.
- [ ] UI: "Hold this frame" with a length (frames) on the transport bar; hold marks on the timeline; shake
      controls per impact.
- [ ] Playback and export iterate output frames (draw source frame, params of output frame).
- [ ] MP4 audio: copy before, silence (AudioEncoder, same codec) during, shifted copy after; gap fallback.
- [ ] Commit `web: holds with paused sound, adjustable shake`.

### Task 6: Haskell export module (GIF, APNG, quantization)

**Files:** Create `hs/src/Amoeba/Export/{Quantize,Gif,Png,Deflate}.hs`, `hs/app/Export.hs`, tests; modify
`amoeba.cabal`, `build-wasm.sh`, CI if paths change, `contract/README.md` (export section).

- [ ] Quantize: deterministic median cut to N colors over sampled pixels; optional Floyd–Steinberg.
- [ ] GIF89a: global palette per frame set (local palette per frame), LZW, NETSCAPE loop, delays in cs with
      carried rounding.
- [ ] Deflate (LZ77 hash chains + fixed/dynamic Huffman), zlib wrapper, CRC32, Adler32; PNG/APNG writer
      (acTL, fcTL, IDAT/fdAT), RGBA or palette.
- [ ] Tests: inflate round-trip via a reference decoder written in the test (small), CRC known values, GIF
      header/trailer and LZW round-trip, frame count and delays.
- [ ] wasm exe `amoeba-export` with an encoder session API (begin, add frame, finish).
- [ ] Commit `hs: GIF and APNG encoders with color reduction`.

### Task 7: Export dialog

**Files:** Create `web/src/tools/impact/ExportDialog.svelte`, `core/export/{gif,apng,estimate}.ts` (+tests);
modify `Impact.svelte`, `mp4.ts`, `en.json`, smoke.

- [ ] Dialog with format, Advanced (hidden by default) per spec, size estimate.
- [ ] MP4 codec/quality/sound options; GIF/APNG through the lazily loaded module; scale option.
- [ ] Smoke: GIF and APNG export download and start with the right magic bytes.
- [ ] Commit `web: export dialog with GIF, APNG and advanced options`.

### Task 8: Docs and wrap-up

- [ ] `docs/decisions.md` rows for each call; `docs/mvp-scope.md` (updated) bullets.
- [ ] Full verification; push.
