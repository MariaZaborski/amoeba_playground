# Watercolor rework: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Watercolor opens on a lit cream sheet ready to paint, with all 12 pigments, an oval brush, a board that tilts, paint that runs, an optional lineart whose lines hold the water, and paintings that can be saved.

**Architecture:** The present passes stay and gain gravity, a firmer edge, faster settling at the rims and an oval dab. Paint is stored as its own optical sums, not as amounts of pigments. Runs are drops outside the grid: chosen live, written into the recording, and from there a pure function of the recording. The Haskell model follows every rule, and a browser check compares the shaders with its results.

**Tech Stack:** As before. No new package.

**Spec:** `docs/superpowers/specs/2027-01-02-watercolor-rework-design.md`.

## Global Constraints

- Nothing of the artist's leaves the device. No new npm, Cabal or wasm package.
- Contract, TypeScript and Haskell change together; `contract/README.md` says what the numbers mean.
- Seeded randomness only (`hash32`); the same recording gives the same painting.
- At most 4 textures of state and 4 draw buffers in a pass. No float blending.
- Files at most 4096 px on a side and 16 million pixels. Wet paper is darker and shines in the preview only.
- English and Japanese texts, `CLAUDE.md`'s UI and copy rules.
- The user's two drawings are for local checks only and never enter the repository.

## Speed on the phone

The user's Poco X6 Pro held 60 frames a second with the prototype. Its step count only settles below 4 when frames are late, so that is 4 steps a frame over 3 textures of full floats on a grid 560 cells wide. Here the 512 grid takes 2 steps a frame over 4 textures: about two thirds of that work. So format C goes ahead. The page still times the steps at the start, and the phone gets the last word.

## Decisions the tasks share

**State**, four RGBA textures: `water` (depth, damp, grain carried, grain settled); `carried` (K red, green, blue, S blue); `settled` (the same); `body` (S red and green carried, S red and green settled). The grain channel holds `sum(amount * mean K * granulation)`, so that a cell's grain is that over its mean K.

**Recording, version 2.** No palette. Events, in the order of their `step`:

| `kind` | Fields |
|---|---|
| `brush` | `at`, `radius`, `lean` 0..1, `turn` radians, `water` 0..1, `pigment` 0..1, `mix`: parts of 1 to 8 by pigment key |
| `water`, `towel` | `at`, `radius`, `lean`, `turn`, `water` |
| `tilt` | `tilt`: degrees to the right and down, at most 80 long |
| `dryer` | `on` |
| `run` | `at`, `depth`, `ink`: the 7 sums of its paint for a depth of 1, `seed` |

**Steps a second:** 120 at scale 1.

**Runs** live in reference cells (grid cells over the scale) and move `1 / scale` of a tick each step, so a run is the same on every grid.

## Review Focus

1. A tap without moving, and holding still: both leave paint, and holding never floods the sheet.
2. Turning the board while runs are moving, then Undo: the runs that were there come back and the tilt stays as it is now.
3. A lineart placed on a wet painting: its lines hold what is already flowing.
4. A project file cut short, from a newer version, or of another tool: a plain message, and the painting on screen is untouched.
5. The graphics card resets after a saved painting was opened: the painting comes back, including what the file brought.

---

### Task 1: The model and the contract

**Files:** `contract/watercolor/{parameters,pigments}.json`, `contract/watercolor/strokes/*.recording.json`, `contract/watercolor/runs/*.run.json`, `contract/README.md`, `hs/src/Amoeba/Watercolor/{Model,Runs}.hs`, `hs/test/WatercolorModelSpec.hs`, `hs/app/{golden,watercolor-ref}/Main.hs`, `hs/amoeba.cabal`, `web/src/core/contract.ts`.

**Produces:** `Amoeba.Watercolor.Runs`: `Run`, `startRun :: RunParameters -> Double -> Event -> Run`, `moveRuns :: RunParameters -> Double -> (Double, Double) -> (Int -> Int -> Double) -> [Run] -> [Trace]`. Goldens: `runs/*.result.json` (the path of a run), and `strokes/*.result.json` (block means of the state at the recording's end).

- [x] Write the properties first: nothing negative; paint kept by a step on a flat sheet; nothing enters a closed wall, runs included; the same recording gives the same painting; a flat board prefers no direction; on a sheet without tooth, turning the tilt by 90° turns the painting; more tilt never leaves the middle of the water higher; a towel and a run's spring only take away; a dab at 5% water misses the hollows; a version 1 recording is still read.
- [x] See them fail, then change the model until they pass: `cd hs && cabal test`.
- [x] `cabal run golden -- write ../contract`, commit.

### Task 2: The shaders

**Files:** `web/src/tools/watercolor/sim/*`, `web/scripts/compare-watercolor.mjs`, `.github/workflows/ci.yml`, `web/package.json` (script only).

**Produces:** `Simulation` with `dab(events)`, `step(count, { tilt, drying, runs })`, `gather()`, `save()`, `load()`, `draw(size, { mode, paper, wetness, runs })`; `runs.ts` with `startRun`, `moveRuns`, `choose`.

- [x] `runs.test.ts` reads the run goldens; see it fail; write `runs.ts`.
- [x] `compare-watercolor.mjs` serves `web/` with Vite, paints every recording in Chromium and compares block means with the goldens: water, damp, K, S and grain, each within 0.5% in all and 6% in one block.
- [x] Look at washes, glazes, dry strokes and runs next to the prototype, flat and at 15°, 45° and 70°. Choose the numbers, write the goldens again.

### Task 3: The page

**Files:** `web/src/tools/watercolor/{Watercolor,Controls,Paints,Brush,Board}.svelte`, `painting.ts`, `project.ts`, `link.ts`, `strokes.ts`, `lineart.ts`, `swatch.ts`, tests, `web/src/core/i18n/{en,ja}.json`, `web/scripts/smoke-watercolor.mjs`.

- [x] Unit tests: old links open with the first pigment of their palette in the brush; a mix takes up to 8 parts; held brushes feed at a steady pace; tilt and dryer are recorded; undo brings runs back; a lineart is fitted and centered on a sheet.
- [x] Smoke: the page opens ready; a stroke paints with no lineart; all pigments can meet; tilt moves paint down; a line stops paint and a run; towel lifts; dryer dries; picture with its paper and with white paper.

### Task 4: Saving

**Files:** `web/src/core/project-file.ts` and test, `web/src/core/keep.ts`, `web/src/tools/watercolor/saved.ts` and test, the page, the smoke check.

**Produces:** `packProject(tool, json, parts) -> Promise<Blob>`, `openProject(blob, tool) -> Promise<{ ok: true, json, parts } | { ok: false, reason: 'broken' | 'newer' | 'otherTool' }>`; `keep(tool, blob)`, `kept(tool)`, `forget(tool)`.

- [x] Unit tests: what goes in comes out; a cut file, a wrong checksum, a newer version, another tool's file, sizes that do not match and a number that is not finite are each refused.
- [x] Smoke: save a wet painting, reload, open it, and the picture is the same; the last painting is offered after a reload and can be deleted; the graphics reset after opening brings the painting back.

### Task 5: Close

- [x] `docs/decisions.md`, `docs/mvp-scope.md` section 6, the home page's line.
- [x] `pnpm -C web check`, `test`, `build`; `cabal test`; goldens; every Watercolor smoke; the other tools' smokes that share changed core files.
- [x] Both of the user's drawings, by hand in a browser: lines hold, runs stop, files come out at their size.
