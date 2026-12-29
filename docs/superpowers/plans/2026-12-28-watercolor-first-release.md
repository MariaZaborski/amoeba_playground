# Watercolor, first release: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `/watercolor/` tool where the artist drops and paints watercolor over their own lineart, the ink stops at the lines, and the result exports as a final PNG, a watercolor layer PNG and an MP4 timelapse.

**Architecture:** A WebGL2 simulation after Curtis et al. (1997), with up to 4 pigments in one RGBA texture per layer and Kubelka-Munk display. A pure Haskell call, `waterBarrier`, turns the lineart into walls at simulation size. A native Haskell reference model runs the same steps on the CPU, renders parameter grids to choose the look, and later checks the shaders. A Svelte 5 page beside the other tools reuses the core's input, history, export dialog, MP4 writer and links.

**Tech Stack:** TypeScript, Svelte 5, Vite, Vitest, WebGL2 (GLSL ES 3.00), Haskell (GHC 9.14, aeson, bytestring, containers, hspec, QuickCheck), the GHC wasm backend.

**Spec:** `docs/superpowers/specs/2026-12-28-watercolor-design.md`.

## Global Constraints

- Client-side only. No request carries image data; after load only the site's own scripts and wasm are fetched.
- No new npm, Cabal or wasm package without asking both H and W (see "Before starting").
- Walls come from `waterBarrier`; shaders only draw and step the simulation with parameters from the contract.
- No float blending. Every pass reads one texture and writes another. Values stay in a range half floats hold.
- Every random value (paper, granulation noise) comes from an integer hash of the preset's seed. No `Math.random`.
- The PNG exports are read from the GPU (decision of 2026-12-28). Nothing else in the suite may cite this as a reason to read a print file from a shader.
- UI copy follows `CLAUDE.md`. Every key in `en.json` has a drafted twin in `ja.json`.
- Branches `mz/...` for H's tasks, W's own prefix for W's tasks. Commits in English, imperative, prefixed `hs:`, `web:`, `docs:` or `ci:`. A contract change updates both sides in the same PR and says so.
- Done means verified: `pnpm -C web check`, `pnpm -C web test`, `pnpm -C web build`, `cd hs && cabal test`, `cd hs && cabal run golden -- check ../contract`, `hs/build-wasm.sh`, and the tool's smoke check.

## Review Focus

1. **Thin lines (1 px, anti-aliased, light grey):** they stay walls at simulation size by default. Pinned in Task 2.
2. **Open lineart (a gap of 2 to 3 px):** ink stays in by default, leaks when the slider moves to realistic. Pinned in Tasks 2 and 6.
3. **Two pigments that mix to green:** the mix reads as green, not grey or brown. Pinned in Task 5.
4. **A 20-minute session on a phone:** undo and timelapse stay within their memory budgets; the page says when undo history is shortened. Pinned in Task 7.
5. **Extreme input (1×1, 6000×400, fully transparent, a JPEG with a grey background):** a clear message or a usable barrier, never a crash. Pinned in Tasks 2 and 6.

## Before starting

- [ ] **Array package (H and W decide).** The reference model steps grids of `Double` many times; the library has no array package today. Options:
  1. `array` (`Data.Array.Unboxed`, `Data.Array.ST`). Ships with GHC, so nothing is downloaded, but it is a new line in `build-depends`. **Recommended:** a pure interface over `ST` fits the "pure core" rule.
  2. `vector`. Faster to write, but a download and a new dependency.
  3. `base` only, with `Foreign` arrays in `IO`. No new package, but the model is no longer pure.
  Record the choice in `docs/decisions.md`. The choice affects only the native executable and the library modules it uses. `waterBarrier` (Task 2) is small enough for `ByteString` and needs no package.

---

### Task 1: The Watercolor contract (H and W)

**Files:**
- Modify: `contract/README.md`: new section "Watercolor".
- Create: `contract/watercolor/` with golden examples.
- Modify: `web/src/core/contract.ts`.

- [ ] **Pigment table:** about 12 pigments, each with a key, an English and a Japanese name, Kubelka-Munk absorption and scattering per RGB channel, granulation, staining and spread. At least one strongly granulating (ultramarine), one staining, one transparent yellow, one blue, one red.
- [ ] **Simulation parameters:** one object read by the shaders and the reference model. The values are placeholders until Task 5 picks them.
- [ ] **`waterBarrier` request and result:** lineart width and height, simulation width and height, leakage 0 to 1, and how the line is read (alpha or luminance). The result holds the wall count and the mask bytes at simulation size, one byte per cell, with 255 for a full wall.
- [ ] **Stroke recording:** a list of events (drop, wet brush, clear water) with position in simulation cells, radius, pigment slot, amount, and the step it starts on. Recorded by the page (Task 6) and read by `watercolor-ref` (Tasks 5 and 9).
- [ ] **Project:** palette (up to 4 pigment keys), paper (smooth, medium, rough), leakage, brush size, seed, `tool: "watercolor"`.
- [ ] Commit: `docs: add the Watercolor contract`.

### Task 2: `waterBarrier` (H)

**Files:**
- Create: `hs/src/Amoeba/Watercolor/Barrier.hs`, `hs/test/BarrierSpec.hs`.
- Modify: `hs/amoeba.cabal` (module, test module, `--export=waterBarrier` on `amoeba-core`), `hs/wasm/Core.hs` (the export, shaped like `diffMask`: JSON and a pointer to the bytes), `hs/src/Amoeba/Api.hs`, `hs/app/golden/Main.hs`, `contract/watercolor/barrier-*.json`.

- [ ] Parse and validate the request (sizes above 0, leakage in 0..1, byte count equal to width × height × 4). Use `Int64` for products of sizes, as `.claude/rules/haskell.md` asks.
- [ ] Read the line: alpha, or `1 − luminance` on an opaque picture with a light background.
- [ ] Downscale conservatively: a cell is a wall if any line pixel above the threshold falls in it.
- [ ] Close gaps: near leakage 0, close gaps up to a few cells (a dilation followed by an erosion); towards 1, close none and let walls weaken where the line is thin or faint.
- [ ] Properties (QuickCheck): at leakage 0 every line pixel's cell is a wall; more leakage never adds walls; same request, same bytes; mask length = simulation width × height.
- [ ] Golden examples: a closed circle, a circle with a 2 px gap, a 1 px grey line, a fully transparent picture.
- [ ] Verify with `cabal test`, `cabal run golden -- check ../contract` and `hs/build-wasm.sh`.
- [ ] Commits: `hs: add waterBarrier, the walls for Watercolor`; `hs: export waterBarrier from the core module`.

### Task 3: Simulation spike and phone measurement (W)

**Files:**
- Create: `web/src/tools/watercolor/sim/` (shaders and a small driver), a throwaway test page.

- [ ] The state textures and passes from the spec: water, suspended and deposited pigment (RGBA), paper saturation, barrier; velocity and pressure on a coarser grid.
- [ ] Kubelka-Munk display over a generated paper, with the lineart on top.
- [ ] Measure on the Poco X6 Pro and a computer: steps per second at 512 and 1024 cells on the short side. Set the defaults and the start-up test that picks them. Record the numbers in the commit and in `docs/decisions.md`.
- [ ] Commit: `web: add the Watercolor simulation`.

### Task 4: Reference model (H)

**Files:**
- Create: `hs/src/Amoeba/Watercolor/Model.hs`, `hs/test/WatercolorModelSpec.hs`.
- Modify: `hs/amoeba.cabal`.

- [ ] The same state and the same passes as Task 3, in `Double`, one function per pass, in the same order as the shaders. Write the passes' order and names into the module header, so W and H can match them.
- [ ] Apply a stroke recording event by event.
- [ ] Properties: water and pigment never go negative; pigment is conserved by moving and depositing (only the rules that remove it may lower the total); no water enters a full wall; same strokes and seed, same state.
- [ ] Commit: `hs: add the Watercolor reference model`.

### Task 5: `watercolor-ref grid` and choosing the look (H, then H and W)

**Files:**
- Create: `hs/app/watercolor-ref/Main.hs`.
- Modify: `hs/amoeba.cabal`: `executable watercolor-ref`, with `buildable: False` on wasm32. Create `contract/watercolor/strokes/` with a few recorded test strokes.

- [ ] `watercolor-ref grid STROKES GRID OUT.png`: for each combination of the ranges in `GRID` (JSON), run the strokes and write one tile; the sheet shows each tile's values under it. Use the PNG pieces in `hs/src/Amoeba/Export/Png.hs`.
- [ ] Test strokes: a flat wash, wet-on-wet of two pigments that should mix to green, a dried wash with a second layer, a drop against a wall, a drop at a 2 px gap.
- [ ] H and W look at the sheets together and pick the values. Write them into the contract's parameters, and the choice into `docs/decisions.md`.
- [ ] Commit: `hs: add watercolor-ref grid`; `docs: pick Watercolor's simulation values`.

### Task 6: The page (W)

**Files:**
- Create: `web/watercolor/index.html`, `web/src/tools/watercolor/` (page, brushes, palette, project, link).
- Modify: the home page, `en.json` and `ja.json`.

- [ ] Open a lineart; call `waterBarrier` at load and when the leakage slider settles.
- [ ] Drop (click), wet brush (drag), clear water brush; brush size; palette of up to 4 out of the pigment table, with a swap for an unused slot; three papers.
- [ ] Undo and redo with texture snapshots before each stroke (20 on a computer, fewer on a phone).
- [ ] Record strokes in the contract's format (used by Tasks 5 and 9 and for bug reports; never sent anywhere).
- [ ] Project and links.
- [ ] Commit: `web: add Watercolor at /watercolor/`.

### Task 7: Timelapse and exports (W)

- [ ] Keep reduced frames (540 px tall) after steps where something changed, within a memory budget; when full, drop every other frame.
- [ ] Export dialog: final PNG at the lineart's size (watercolor scaled up smoothly, lineart on top); watercolor layer PNG with alpha from the pigment; MP4 with a length from 10 s to 2 min.
- [ ] Unit tests: frame spacing for a chosen length, budget halving, PNG sizes.
- [ ] Commit: `web: export Watercolor's PNGs and timelapse`.

### Task 8: Smoke check and CI (W)

- [ ] `web/scripts/smoke-watercolor.mjs`: open the page with a test lineart, play a recorded stroke, check that paint appears inside the walls and not outside, download the three exports, and check that nothing is sent after load.
- [ ] Add it to CI like the other tools' smoke checks.
- [ ] Commit: `ci: add Watercolor's smoke check`.

### Task 9: Try it on real art (H and W)

- [ ] Five real linearts, including one with thin, light lines and one with open gaps, on a computer and on the phone.
- [ ] Fix what they show; log decisions.

---

## After the first release

### Shader comparison (H)

- [ ] A browser test (software renderer, as in the smoke checks) replays a stroke file and saves the state textures at a few steps.
- [ ] `watercolor-ref compare` runs the same strokes and reports cells that differ beyond a tolerance that allows for half floats.
- [ ] Run it in CI.
