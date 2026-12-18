# Manga / Riso, first release: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `/riso/` tool that prints a still picture as a riso zine page on screen. It has automatic separation into 1 to 3 inks, solid line art on one ink, print flaws, paper, page wear and a boil loop. It exports PNG, MP4, GIF and frames.

**Architecture:** WebGL2 shaders draw everything: a separation pass into a coverage texture, then a print pass per frame. A new pure Haskell call, `risoFrames`, computes the per-frame plate drift, the grain seeds and the wear geometry. Until the wasm export loads, a TypeScript stand-in answers through the same client, as the timeline did in milestone 1. The page is a Svelte 5 tool beside Impact Frames and reuses its input, export, link and undo code.

**Tech Stack:** TypeScript, Svelte 5, Vite, Vitest, WebGL2 (GLSL ES 3.00), Haskell (GHC 9.14, aeson, hspec, QuickCheck), the GHC wasm backend.

**Spec:** `docs/superpowers/specs/2026-12-17-riso-design.md`. Research behind it: `docs/research/2026-12-17-riso-look.md`. The look reference is W's spike, the private "Riso test print" artifact; its shader code is in this session's scratchpad. Port it into readable functions; do not paste it.

## Global Constraints

- Client-side only. No network request carries image data; nothing is fetched after load except the site's own scripts and wasm.
- No new npm, Cabal or wasm package.
- Every random value comes from `seed` or `wearSeed` through `hash32` (contract/README.md "hash32"). The same project on the same picture gives the same frames.
- Shaders only draw. Plate drift, per-frame jitter, grain seeds, crease lines and the torn corner come from `risoFrames`.
- Stand-in files start with `// TODO(hs-port): replaced by the Haskell core module; delete after the swap.`
- Input: PNG, JPEG, WebP through drop, paste, file picker and the Android share target. Alpha is kept: transparent pixels are paper.
- Working size: `fitWithin` from `web/src/core/still.ts` (1920 px long side, even sides). The coverage texture is at most 1024 px on the long side.
- Drift and screen sizes are given in reference pixels, for a picture whose long side is 1200 px. The page multiplies them by `longSide / 1200`.
- Defaults are print look **Light** and wear **New**. Under `prefers-reduced-motion` the boil starts off.
- UI copy follows `CLAUDE.md`: sentence case, no "unlock, elevate, seamless, robust, supercharge, delve". There is no Inter or Roboto, no Tailwind palette, no gradient, no glassmorphism, no heavy shadows, and no 01/02/03 numbering. Styles come from `web/src/core/base.css` and the 2026-12-11 look: bordered buttons, hatched sliders.
- Every English key in `web/src/core/i18n/en.json` has a drafted Japanese twin in `ja.json`, because the existing test checks the two match.
- Commits: English, imperative, prefixed `hs:`, `web:`, `docs:` or `ci:`, ending with the session's attribution lines. Branch `claude/great-curie-1fq5bs`.
- Done means verified: `pnpm -C web check`, `pnpm -C web test`, `pnpm -C web build`, `cd hs && cabal test`, `cd hs && cabal run golden -- check ../contract` and `hs/build-wasm.sh`. GHC is not installed in this container. Install it from `docs/setup-wasm.md` (native GHC 9.14 and cabal through ghcup, plus `~/.ghc-wasm`) before Task 3, after asking W, since it downloads several GB.

## Review Focus

1. **A transparent PNG:** its transparent pixels print as bare paper, with no ink, no line art and no halo. Pinned by the smoke check in Task 10.
2. **One ink only:** line art still prints solid, on that ink. "The darkest ink" resolves to index 0, and the plate never drifts. Pinned by `linePlateIndex` tests in Task 5.
3. **A link that is garbage, from a newer version, or for Impact Frames:** the page opens with defaults or keeps the current project. It never throws and never turns on anything unexpected. Pinned by link tests in Task 8.
4. **No WebGL2, or the context is lost mid-session:** the page shows a plain message and does not crash. After a restore it redraws. Pinned in Task 6.
5. **A very small or very large picture (1×1, 8000×300):** the sizes stay even and at least 2, the coverage texture at least 1×1, and the drift scales with the long side. Pinned by `outputSize` and `coverageSize` tests in Task 6.

---

### Task 1: Move shared pieces into `core`

Riso needs Impact's export dialog, undo history and link encoding. Move them; behaviour does not change.

**Files:**
- Move: `web/src/tools/impact/ExportDialog.svelte` → `web/src/core/export/ExportDialog.svelte`
- Move: `web/src/tools/impact/history.ts`, `history.test.ts` → `web/src/core/history.ts`, `history.test.ts`
- Create: `web/src/core/link.ts`, `web/src/core/link.test.ts` (move `LINK_PREFIX`, `MAX_LINK_BYTES`, `encodeLink`, `decodeLink` and their tests out of `tools/impact/link.ts` and `link.test.ts`)
- Modify: `web/src/tools/impact/Impact.svelte`, `web/src/tools/impact/link.ts` (imports only)

**Interfaces:**
- Produces:
  - `ExportDialog` gains the prop `formats: ExportFormat[]`. Its default is today's `['mp4','gif','apng','zip','frame','lines']`, so Impact passes nothing.
  - `createHistory<S>(limit?: number): History<S>` and `undoKey(e)`, from `core/history.ts`.
  - `encodeLink(json: string): Promise<string>`, `decodeLink(hash: string): Promise<string | null>`, `LINK_PREFIX = '#p='` and `MAX_LINK_BYTES = 65536`, from `core/link.ts`.

- [ ] **Step 1:** Run `git mv` for the three moves. Cut the four link items and their tests into `core/link.ts` and `core/link.test.ts`, and re-export nothing from the old path.
- [ ] **Step 2:** Add the `formats` prop to `ExportDialog.svelte`. Replace the dialog's `const formats` with the prop.
- [ ] **Step 3:** Fix the imports in `Impact.svelte` and `tools/impact/link.ts`.
- [ ] **Step 4:** Run `pnpm -C web check && pnpm -C web test`. Expected: PASS with the same test count as before the move.
- [ ] **Step 5:** Commit: `web: move the export dialog, undo history and link encoding into core`.

### Task 2: The `risoFrames` contract

**Files:**
- Modify: `contract/README.md` (new section "Riso frames", after "Preset links")
- Create: `contract/riso/*.request.json` (inputs; the results are written in Task 3)
- Modify: `web/src/core/contract.ts` (types)

**Interfaces:**
- Produces (TypeScript, in `core/contract.ts`):
  ```ts
  export interface RisoRequest { version: 1; seed: number; wearSeed: number; frames: number; misregistration: number; folds: number; tears: number; inks: number; linePlate: number }
  export interface PlateParams { offset: [number, number]; rotation: number; stretch: number; grainSeed: number }
  export interface Crease { point: [number, number]; normal: [number, number]; weight: number }
  export type RisoResult =
    | { ok: true; version: 1; frames: { plates: PlateParams[] }[]; creases: Crease[]; tornCorner: { corner: number; size: number } | null }
    | { ok: false; error: { code: ErrorCode; path: string; message: string } };
  export interface RisoClient { risoFrames(request: RisoRequest): Promise<RisoResult> }
  ```

- [ ] **Step 1: Write the README section.** Use this validation table, checked in order, where the first failure is reported. Paths are the field names. A bad type is `badValue`, except that unparsable text is `badJson` at `""`. Unknown fields are ignored.

  | Field | Rule | Code |
  |---|---|---|
  | `version` | equals 1 | `badVersion` |
  | `seed`, `wearSeed` | integer, 0 to 4294967295 | `badValue` |
  | `frames` | integer, 1 to 8 | `badValue` |
  | `misregistration` | number, 0 to 16 (reference pixels) | `badValue` |
  | `folds`, `tears` | number, 0 to 1 | `badValue` |
  | `inks` | integer, 1 to 3 | `badValue` |
  | `linePlate` | integer, -1 to `inks - 1` | `badValue` |

  Then the algorithm, verbatim. `h(s,a,b,c) = hash32(s,a,b,c)`; `unit` and `signed` are as in "hash32"; `m = misregistration`. Coordinates are y-down, in page fractions for creases and in reference pixels for offsets.

  ```
  anchor = linePlate if linePlate >= 0 else 0
  drift  = 2π · unit(h(seed, 1, 0, 0))
  for ink i in 0 .. inks-1, frame f in 0 .. frames-1:
    if i == anchor: offset = [0, 0], rotation = 0, stretch = 1
    else:
      a      = drift + 0.55 · signed(h(seed, 2, i, 0))
      mag    = m · (0.6 + 0.4 · unit(h(seed, 3, i, 0)))
      jx, jy = if frames == 1 then 0, 0 else m · 0.09 · signed(h(seed, 6, i, f)), m · 0.09 · signed(h(seed, 7, i, f))
      offset   = [cos a · mag + jx, sin a · mag + jy]
      rotation = 0.0004 · m · signed(h(seed, 4, i, 0))          (radians)
      stretch  = 1 + 0.00025 · m · signed(h(seed, 5, i, 0))
    grainSeed = h(seed, 8, i, f)
  creases: for k in 0..3 with th = [0, 0.35, 0.6, 0.8], kept only when folds > th[k]:
    k = 0: point [0.5 + 0.03·signed(h(wearSeed,10,0,0)), 0.5],   angle 0.015·signed(h(wearSeed,11,0,0))
    k = 1: point [0.5, 0.5 + 0.04·signed(h(wearSeed,10,1,0))],   angle π/2 + 0.02·signed(h(wearSeed,11,1,0))
    k ≥ 2: point [0.15 + 0.7·unit(h(wearSeed,10,k,0)), 0.15 + 0.7·unit(h(wearSeed,12,k,0))], angle π·unit(h(wearSeed,11,k,0))
    normal = [cos angle, sin angle];  weight = min(1, (folds − th[k])·3 + 0.25) · sqrt(folds)
  tornCorner = if tears > 0.45 then { corner: h(wearSeed,13,0,0) mod 4, size: (tears − 0.45) · 0.22 } else null
  ```
  Corners are 0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left. `size` is a fraction of the short side.
- [ ] **Step 2:** Write the inputs in `contract/riso/`:
  - `still-light.request.json`: frames 1, m 2, folds 0, tears 0, inks 2, linePlate 1.
  - `boil-zine.request.json`: frames 4, m 5, inks 2, linePlate -1.
  - `three-inks-battered.request.json`: frames 4, m 10, folds 0.85, tears 0.7, inks 3, linePlate 2.
  - `one-ink.request.json`: inks 1, linePlate 0.
  - `bad-plate.request.json`: inks 2, linePlate 2 → `badValue` at `linePlate`.
  - `bad-version.request.json`: version 2.
  - `bad-frames.request.json`: frames 9.
- [ ] **Step 3:** Add the types to `core/contract.ts`. Run `pnpm -C web check`. Expected: PASS.
- [ ] **Step 4:** Commit: `docs: contract for riso frames, with examples`. Say in the PR description that the contract changed on both sides.

### Task 3: `risoFrames` in Haskell

**Files:**
- Create: `hs/src/Amoeba/Riso.hs`, `hs/test/RisoSpec.hs`
- Modify: `hs/src/Amoeba/Api.hs`, `hs/amoeba.cabal` (module, test module, wasm `--export=risoFrames`), `hs/wasm/Core.hs`, `hs/app/golden/Main.hs`, `hs/test/Spec.hs`
- Create (generated): `contract/riso/*.result.json`

**Interfaces:**
- Consumes: `hash32`, `unit` and `signed` from `Amoeba.Hash`; `ContractError` and `ErrorCode` from `Amoeba.Contract`.
- Produces:
  - `Amoeba.Riso`: `data RisoRequest`, `data RisoResult`, `parseRisoRequest :: BL.ByteString -> Either ContractError RisoRequest`, `risoFrames :: RisoRequest -> RisoResult`, and `ToJSON RisoResult` in the shape of Task 2.
  - `Amoeba.Api.risoFramesJson :: BL.ByteString -> BL.ByteString`, which is total.
  - The wasm export `risoFrames(requestJson) -> resultJson`, sync.

- [ ] **Step 1: Write failing properties in `RisoSpec.hs`.** Use QuickCheck generators of valid requests.
  - `same request → same result`.
  - Anchor plate `offset == [0,0]`, `rotation == 0` and `stretch == 1` in every frame.
  - Every non-anchor offset has length ≤ `m · (1 + 0.09·√2) + 1e-9`.
  - `frames == 1` gives exactly one frame.
  - Each crease's weight does not decrease when `folds` grows, and the number of creases does not shrink.
  - `folds == 0` gives `[]`; `tears <= 0.45` gives `tornCorner == Nothing`.
  - `parseRisoRequest` reports `BadValue` at `"linePlate"` for `inks 2, linePlate 2`.
- [ ] **Step 2:** Run `cd hs && cabal test`. Expected: FAIL to compile, because `Amoeba.Riso` does not exist yet.
- [ ] **Step 3:** Implement `Amoeba.Riso` following the README algorithm. Write `parseRisoRequest` in the style of `Amoeba.Contract.Validate`: same order and same error shape, with `maxSafeInt` reuse for integers. Wire `risoFramesJson` into `Api`, the wasm export into `Core.hs` (its own `foreign export javascript "risoFrames sync"`) and the cabal flags.
- [ ] **Step 4:** Add `Kind "riso" ".request.json" (\_ input -> risoFramesJson input)` to `golden`, then run `cabal run golden -- write ../contract`. Expected: `wrote N results`, and 7 new files appear in `contract/riso/`. Check that `bad-*.result.json` hold the expected code and path.
- [ ] **Step 5:** Run `cabal test && cabal run golden -- check ../contract && ./build-wasm.sh`. Expected: all pass, and `web/src/wasm-out/amoeba-core.wasm` exports `risoFrames`.
- [ ] **Step 6:** Commit: `hs: risoFrames, with properties and golden results`.

### Task 4: Riso client and TypeScript stand-in

**Files:**
- Create: `web/src/core/riso/standin.ts`, `web/src/core/riso/index.ts`, `web/src/core/riso/golden.test.ts`
- Modify: `web/src/core/timeline/wasm.ts` (load `risoFrames` alongside the other exports)

**Interfaces:**
- Consumes: the Task 2 types; `hash32`, `unit` and `signed` from `core/hash.ts`.
- Produces: `risoFramesStandin(request: unknown): RisoResult` and `createRisoClient(): Promise<RisoClient>`. The client uses wasm when `risoFrames` is exported, and the stand-in otherwise.

- [ ] **Step 1: Write the failing golden test.** For every `contract/riso/NAME.request.json`, `risoFramesStandin` must equal `NAME.result.json` under the same rule as `core/timeline/golden.test.ts`: integers exact, other numbers within 1e-9, errors by code and path. Extract `expectSame` from that file into `core/timeline/test-support.ts` and reuse it. If the wasm build is present, run the same check through it.
- [ ] **Step 2:** Run `pnpm -C web test src/core/riso`. Expected: FAIL, because `standin.ts` does not exist yet.
- [ ] **Step 3:** Implement the stand-in from the README algorithm, and the client. In `wasm.ts`, an older wasm without `risoFrames` must still load for the timeline; `createRisoClient` then falls back to the stand-in.
- [ ] **Step 4:** Run `pnpm -C web test`. Expected: PASS.
- [ ] **Step 5:** Commit: `web: riso frames client with a TypeScript stand-in`.

### Task 5: Riso project model

**Files:**
- Create: `web/src/tools/riso/inks.ts`, `web/src/tools/riso/project.ts`, `web/src/tools/riso/project.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // inks.ts
  export type InkId = 'fluorescent-pink' | 'blue' | 'yellow' | 'black' | 'teal' | 'bright-red' | 'orange' | 'green' | 'purple' | 'federal-blue' | 'aqua' | 'medium-blue' | 'fluorescent-orange' | 'burgundy' | 'sunflower' | 'light-gray';
  export const INKS: { id: InkId; hex: string }[];   // the spike's 16 colours, in that order
  export type PaperId = 'white' | 'natural' | 'recycled' | 'newsprint' | 'pink' | 'sky' | 'kraft';
  export const PAPERS: { id: PaperId; hex: string }[];  // spike's six plus newsprint '#d9d6cc'
  // project.ts
  export type LookId = 'light' | 'zine' | 'heavy';
  export type WearId = 'new' | 'read' | 'old' | 'battered';
  export interface RisoProject {
    inks: [InkId, InkId | null, InkId | null]; density: [number, number, number];
    linePlate: 'darkest' | 'none' | 0 | 1 | 2; lineTexture: number;
    screen: 'grain' | 'dots'; screenSize: number; coverage: number;
    misregistration: number; grain: number; uneven: number; fibre: number; paper: PaperId;
    warp: number; folds: number; wrinkles: number; yellowing: number; tears: number; fade: number;
    binding: 'none' | 'left' | 'right'; background: 'crop' | 'table' | 'grey' | 'transparent';
    boil: boolean; fps: number; seed: number; wearSeed: number;
  }
  export const LOOKS: Record<LookId, Pick<RisoProject, 'misregistration' | 'grain' | 'uneven' | 'coverage' | 'lineTexture'>>;
  export const WEARS: Record<WearId, Pick<RisoProject, 'warp' | 'folds' | 'wrinkles' | 'yellowing' | 'tears' | 'fade'>>;
  export function defaultProject(reducedMotion: boolean): RisoProject;
  export function applyManga(p: RisoProject): RisoProject;
  export function activeInks(p: RisoProject): InkId[];        // non-null inks, in order
  export function linePlateIndex(p: RisoProject): number;      // index into activeInks, or -1
  export function risoRequest(p: RisoProject): RisoRequest;    // frames = boil ? 4 : 1
  export function lookOf(p: RisoProject): LookId | null;       // which preset the values match within 0.005
  export function wearOf(p: RisoProject): WearId | null;
  ```
  Values:
  - LOOKS: light `{2, .3, .25, .9, .1}`, zine `{5, .55, .45, .88, .3}`, heavy `{10, .8, .7, .82, .7}`, in the field order above.
  - WEARS: new `{.1, 0, 0, 0, 0, 0}`, read `{.3, .3, .15, .15, .1, .1}`, old `{.45, .55, .35, .5, .35, .3}`, battered `{.65, .85, .7, .8, .7, .5}`.
  - Defaults: inks `['fluorescent-pink', 'blue', null]`, density `[1,1,1]`, linePlate `'darkest'`, screen `'grain'`, screenSize 3, fibre .4, paper `'white'`, binding `'none'`, background `'table'`, boil `!reducedMotion`, fps 6, seed 1, wearSeed 1. The rest comes from light and new.
  - Manga: inks `['black', null, null]`, screen `'dots'`, screenSize 6, paper `'newsprint'`, plus the light look.

- [ ] **Step 1: Write failing tests.**
  - `defaultProject(true).boil === false`.
  - `lookOf(defaultProject(false)) === 'light'` and `wearOf(...) === 'new'`.
  - `linePlateIndex` with inks `[pink, blue, null]` and `'darkest'` is 1.
  - With `[blue, null, null]` it is 0.
  - With `'none'` it is -1.
  - With `linePlate: 2` and only two inks, it is -1.
  - `risoRequest(defaultProject(false))` equals `{version:1, seed:1, wearSeed:1, frames:4, misregistration:2, folds:0, tears:0, inks:2, linePlate:1}`.
  - `applyManga` gives `activeInks === ['black']`.
- [ ] **Step 2:** Run `pnpm -C web test src/tools/riso`. Expected: FAIL.
- [ ] **Step 3:** Implement. "Darkest" means the lowest relative luminance of the linearised hex.
- [ ] **Step 4:** Run `pnpm -C web test`. Expected: PASS.
- [ ] **Step 5:** Commit: `web: riso project model with looks, wear and manga presets`.

### Task 6: Renderer

**Files:**
- Create: `web/src/tools/riso/renderer.ts`, `web/src/tools/riso/separate.frag`, `web/src/tools/riso/print.frag`, `web/src/tools/riso/renderer.test.ts`

**Interfaces:**
- Consumes: `RisoProject`, `INKS`, `PAPERS` and `linePlateIndex` (Task 5); `RisoResult` (Task 2).
- Produces:
  ```ts
  export function outputSize(page: { width: number; height: number }, background: RisoProject['background']): { width: number; height: number; pad: number };
  export function coverageSize(width: number, height: number): { width: number; height: number };
  export interface RisoRenderer {
    readonly canvas: HTMLCanvasElement;
    setPicture(source: TexImageSource, width: number, height: number): void;   // uploads and separates
    separate(p: RisoProject): void;                                              // after an ink or line-plate change
    draw(p: RisoProject, frames: Extract<RisoResult, { ok: true }>, frame: number, view: 'print' | 'original'): void;
    onLost(cb: () => void): void; onRestored(cb: () => void): void;
  }
  export function createRenderer(canvas: HTMLCanvasElement): RisoRenderer | null;   // null without WebGL2
  ```
  Rules:
  - `pad` is `round(0.05 · max(w, h))`, or 0 for `'crop'`.
  - `outputSize` sides are `page + 2·pad`.
  - `coverageSize` fits the page within 1024 on the long side, each side at least 1.

- [ ] **Step 1: Write failing tests.**
  - `outputSize({width:1200,height:900},'table')` is `{1320, 1020, 60}`, and with `'crop'` it is `{1200, 900, 0}`.
  - `coverageSize(1920,1080)` is `{1024, 576}`.
  - `coverageSize(2,8000)` gives width ≥ 1 and height 1024.
  - `createRenderer` returns null for a canvas whose `getContext('webgl2')` returns null (stub it).
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement the separation pass in `separate.frag`.**
  - Grid search with 9 levels per ink, then 3 refinement rounds of a ±1 step that halves from 1/16, with the spike's error weights.
  - Before solving, replace line-art pixels with the mean of 12 directions × 3 radii (2.5 texels apart) of non-line neighbours. `lineM(g) = smoothstep(.45,.2,lum) · smoothstep(.24,.08,chroma)`.
  - Composite on white, so transparent pixels get no coverage.
  - Output RGBA8 at `coverageSize`.
- [ ] **Step 4: Implement the print pass in `print.frag`** as separate GLSL functions: `pageShape` (warp, wrinkles, creases from uniforms), `edges` (rough edge, torn corner, rim), `plateInk` (sample, uneven, screen, flaws, solid line for the line plate), `age` (yellowing, foxing, fade), `binding`, `background`.
  - Plate drift, rotation, stretch and grainSeed come from `frames.frames[frame].plates`.
  - Creases and the torn corner come from the result. Convert the y-down fractions to the canvas's y-up pixels.
  - The shader takes noise seeds only from `grainSeed`, `seed` and `wearSeed`.
  - `view: 'original'` draws the picture over paper, with the background.
- [ ] **Step 5:** Handle `webglcontextlost` with `preventDefault` and call the `onLost` callbacks. On `webglcontextrestored`, rebuild the programs and textures from the last picture, then call `onRestored`.
- [ ] **Step 6:** Run `pnpm -C web test && pnpm -C web check`. Expected: PASS.
- [ ] **Step 7:** Commit: `web: riso renderer with separation and print passes`.

### Task 7: The riso page

**Files:**
- Create: `web/riso/index.html`, `web/src/tools/riso/main.ts`, `web/src/tools/riso/Riso.svelte`, `web/src/tools/riso/Controls.svelte`
- Modify: `web/vite.config.ts` (input `riso`), `web/src/core/i18n/en.json`, `web/src/core/i18n/ja.json`

**Interfaces:**
- Consumes: Tasks 1, 4, 5 and 6; `acceptStill`, `fitWithin`, `fileFromEvent` and `decodeStill` from `core/still.ts`; `takeSharedFile`.
- Produces: the page at `/riso/`. Later tasks add to `Riso.svelte`.

- [ ] **Step 1: Build the page.**
  - **Start screen:** drop, paste or choose a file, with `riso.privacy` copy. Opening a file runs the Task 6 renderer.
  - **Layout from the spike:** preview on the left; the bar under it has "Hold to see the original" (pointer and Space/Enter), zoom (Fit / 100% / 200%), "Open image" and "Export".
  - **Controls in `Controls.svelte`,** in groups:
    - Inks: 3 selects with chips, a density slider each, "Line art and black go on", line texture.
    - Screen: grain or dots, size, solid coverage.
    - Print flaws: Light, Zine and Heavy buttons; misregistration, stencil grain, uneven ink, paper fibre; "Print again".
    - Paper.
    - Page and wear: New, Read, Old and Battered buttons; the six sliders; binding; behind the page; "Wear it again".
    - Boil: on/off, frames per second 2 to 12.
    - Presets: "Manga".
- [ ] **Step 2: Wire the state.**
  - Each change makes a new project. `risoRequest` goes through the client, and the renderer draws.
  - `separate` reruns only when `inks` or `linePlate` change.
  - Boil plays the 4 frames at `fps` with `requestAnimationFrame` timing.
  - Undo and redo use `createHistory<RisoProject>()` and `undoKey`. A slider drag is one step, committed on `change`.
  - On WebGL2 missing or lost, show `riso.noWebgl` or `riso.lost` in place of the canvas.
- [ ] **Step 3:** Add `riso.*` keys to `en.json`, with direct English. Add drafted twins to `ja.json`. Ink and paper names are keys too: `riso.ink.<id>`, `riso.paper.<id>`.
- [ ] **Step 4:** Run `pnpm -C web check && pnpm -C web test && pnpm -C web build`. Expected: PASS, and `dist/riso/index.html` exists.
- [ ] **Step 5:** Run `pnpm -C web dev`. Open `/riso/` in Playwright at a 1280×900 viewport and screenshot it with a picture loaded: it matches the spike's look at Light and New. Screenshot again at a 390×844 viewport: the controls stack under the preview with no sideways scroll.
- [ ] **Step 6:** Commit: `web: riso page with controls, boil and undo`.

### Task 8: Preset links

**Files:**
- Create: `web/src/tools/riso/link.ts`, `web/src/tools/riso/link.test.ts`
- Modify: `web/src/tools/riso/Riso.svelte` ("Copy link" button; read `#p=` on open)

**Interfaces:**
- Consumes: `encodeLink`, `decodeLink` and `LINK_PREFIX` (Task 1); `RisoProject` and `defaultProject` (Task 5).
- Produces: `linkJson(p: RisoProject): string`, which writes `{version: 1, tool: 'riso', ...every RisoProject field}`, and `projectFromLink(json: string, base: RisoProject): RisoProject | null`.

- [ ] **Step 1: Write failing tests.**
  - Round trip: `projectFromLink(linkJson(p), defaultProject(false))` deep-equals `p` for the defaults, for Manga and for a battered three-ink project.
  - `'not json'` gives null.
  - `{version: 2, tool: 'riso'}` gives null.
  - An Impact link (no `tool`) gives null.
  - `{version: 1, tool: 'riso', folds: 7, inks: ['nope', null, null], seed: -1}` keeps `base` for those three fields.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. Each field is checked for type and range; a bad field keeps `base`'s value. Ranges are the slider ranges, and seeds are integers from 0 to 4294967295. Opening a link applies it as one undo step to the next picture opened, or to the picture open now, then clears the hash, as in Impact.
- [ ] **Step 4:** Run `pnpm -C web test`. Expected: PASS.
- [ ] **Step 5:** Commit: `web: riso preset links`.

### Task 9: Export

**Files:**
- Create: `web/src/tools/riso/export.ts`, `web/src/tools/riso/export.test.ts`
- Modify: `web/src/tools/riso/Riso.svelte`

**Interfaces:**
- Consumes: `ExportDialog` with `formats` (Task 1); `exportMp4`, `exportAnimated` and `exportFrames` from `core/export`; `loopFrameTimes` from `core/loop.ts`.
- Produces: `exportFormats(p: RisoProject): ExportFormat[]` and `exportTiming(p: RisoProject, format: ExportFormat): { frameTimes: number[]; durationUs: number; boilFrame: (i: number) => number }`.

- [ ] **Step 1: Write failing tests.**
  - `exportFormats` with boil off is `['frame']`; with boil on it is `['mp4', 'gif', 'zip', 'frame']`.
  - `exportTiming(fps 6, 'mp4')` has `durationUs` 3 000 000 and 18 frames, and `boilFrame(5) === 1`.
  - `exportTiming(fps 6, 'gif')` has 4 frames and `durationUs` 666 667.
  - `'zip'` matches `'gif'`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement and wire the dialog. `draw(i)` draws boil frame `boilFrame(i)` at full output size; `'frame'` saves the frame on screen. The canvas has `preserveDrawingBuffer: true` and `premultipliedAlpha: true`, so a transparent background stays transparent in the PNG. Opening the dialog pauses the boil.
- [ ] **Step 4:** Run `pnpm -C web test && pnpm -C web check`. Expected: PASS.
- [ ] **Step 5:** Commit: `web: riso export of PNG, MP4, GIF and frames`.

### Task 10: Home page, share chooser and smoke check

**Files:**
- Modify: `web/src/home/Home.svelte`, `web/src/home/main.ts`, `web/src/pwa/shared.ts`, `web/service-worker/sw.js` (redirect to `/?shared`), `web/public/manifest.webmanifest` (`start_url: "/"`, a description naming both tools), `web/src/core/i18n/en.json`, `ja.json`, `web/package.json` (script `"smoke:riso": "node scripts/smoke-riso.mjs"`)
- Create: `web/scripts/smoke-riso.mjs`, `web/scripts/fixtures/` if a transparent PNG fixture is needed

**Interfaces:**
- Produces: `peekSharedFile(): Promise<File | null>` in `shared.ts`, which reads the cached file without deleting it.

- [ ] **Step 1: Home page.**
  - The home page links to Impact Frames and to Riso.
  - When opened with `?shared`, it shows the shared picture (through `peekSharedFile`) and two buttons, to `/impact/?shared` and `/riso/?shared`.
  - Clips go to Impact only: for a shared video, show only the Impact button.
- [ ] **Step 2: Write `smoke-riso.mjs`,** modelled on `smoke.mjs`. It checks:
  - A colour image opens and the canvas is not blank.
  - A PNG with a transparent left half, opened with background `'crop'`, reads back the paper colour (±6 per channel) at the middle of the left half.
  - Light and New are pressed by default.
  - Boil changes the canvas between frames.
  - The GIF starts with `GIF89a`; the ZIP holds 4 PNGs.
  - Copy link, then reload with the hash, gives the same pixels at frame 0.
  - No request after load except the site's own files; no CSP errors.
- [ ] **Step 3:** Run `pnpm -C web build && pnpm -C web preview`, then `pnpm -C web smoke:riso http://localhost:4173/riso/` and `pnpm -C web smoke http://localhost:4173/impact/`. Expected: every check passes in both.
- [ ] **Step 4:** Run the full verification from Global Constraints. Remove debug logs. Commit: `web: home page links both tools and lets a share choose one`.
- [ ] **Step 5:** Add a line to `docs/decisions.md` for the share chooser and the manifest's `start_url` (#37), then commit: `docs: log the share chooser`.
