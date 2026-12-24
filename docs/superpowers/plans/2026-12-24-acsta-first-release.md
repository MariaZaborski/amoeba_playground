# Acsta studio, first release: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An `/acsta/` tool that shows a transparent drawing as a 3D acrylic standee or keychain, turning in real light, and exports the turn and stills.

**Architecture:** A pure Haskell call, `cutPlate`, turns the drawing's alpha into the plate: outline, distance field, foot, hole. A WebGL2 renderer follows every ray inside the plate using that distance field. A Svelte 5 page beside Impact Frames and Manga / Riso reuses the core's input, export dialog, undo and links.

**Tech Stack:** TypeScript, Svelte 5, Vite, Vitest, WebGL2 (GLSL ES 3.00), Haskell (GHC 9.14, aeson, bytestring, hspec, QuickCheck), the GHC wasm backend.

**Spec:** `docs/superpowers/specs/2026-12-24-acsta-design.md`. The look reference is W's private artifact "Teste do acrílico" (slug `02d972c7-4096-4fe9-a37e-b6f45dfb21a0`, files `shared.js` and `custom.js`). Port its shaders into readable functions; do not paste them. `three-way.js` is the rejected way.

## Global Constraints

- Client-side only. No request carries image data; after load only the site's own scripts and wasm are fetched.
- No new npm, Cabal or wasm package. No Three.js, no earcut.
- Geometry comes from `cutPlate`; shaders only draw. There is no TypeScript stand-in for it.
- Every sampling offset comes from a Halton sequence or an integer hash with fixed seeds. No `Math.random`, no `sin`-based hash.
- Lengths are millimetres, x to the right and **y up**, in the contract, the project and the shaders.
- Defaults: standee, size 100, thickness 4, margin 2.8, oval base, hole at the top with diameter 3, white 1, light from -38° (0 is straight behind, negative is left), strength 1, table light 10, mat background, square frame, turning on. Under `prefers-reduced-motion` turning starts off, and a link cannot turn it on.
- UI copy follows `CLAUDE.md`: sentence case, direct, none of its banned words or styles. Styles come from `web/src/core/base.css` and the riso page's controls.
- Every key in `en.json` has a drafted twin in `ja.json`, which stays off for users.
- Commits: English, imperative, prefixed `hs:`, `web:`, `docs:` or `ci:`, ending with the session's attribution lines. Branch `claude/tender-gauss-66kq15`. No pull request unless W asks; its description must then say that the contract changed.
- Done means verified: `pnpm -C web check`, `pnpm -C web test`, `pnpm -C web build`, `cd hs && cabal test`, `cd hs && cabal run golden -- check ../contract`, `hs/build-wasm.sh`.

## Review Focus

1. **Many loose specks (sparkles, splashes):** all are joined into one plate, and quickly. Pinned in Task 2 (60 dots).
2. **Legs or hems far apart:** the standee stands on both and nothing floats beside the foot. Pinned in Task 2.
3. **Soft shadows or glow around the art:** pixels from 10% alpha up stay on the plate. Pinned in Task 2.
4. **Fast slider drags:** an old geometry answer never replaces a newer one, and the last piece stays on screen meanwhile. Pinned in Task 3.
5. **Extreme pictures (1×1, 4000×40, fully transparent, a JPEG):** a valid plate or a clear message, never a crash. Pinned in Tasks 2, 3 and 5.

## Before starting

- [ ] **Speed on a phone (W).** Open "Teste do acrílico" on a mid-range Android, tap "Só o 2", then "Girar", and write down the frames per second. At 24 or more, go on. Below 24, go on through Task 4, then cut work in Task 5 in this order before Task 6 starts: ray steps 12 → 8, light points 78,400 → 30,000, table map 512² → 256², one sample per moving frame. If it still misses, the turn runs only while dragging. Record the number in Task 5's commit.
- [ ] **Haskell toolchain.** This container has no GHC. Install native GHC 9.14 and cabal through ghcup, and `~/.ghc-wasm` as `docs/setup-wasm.md` says (about 6.4 GB). Ask W first.

---

### Task 1: The `cutPlate` contract

**Files:**
- Modify: `contract/README.md` (new section "Plate", before "Golden files"; one line on `contract/plate/` in "Golden files")
- Create: `contract/plate/*.input.json`
- Modify: `web/src/core/contract.ts`

**Interfaces:**
- Produces, in `core/contract.ts`:
  ```ts
  export interface PlateRequest { version: 1; piece: 'standee' | 'keychain'; width: number; height: number; mmPerCell: number; margin: number; hole: { at: number; diameter: number } | null }
  export type Box = [x: number, y: number, width: number, height: number]; // mm, y up, [x, y] the lower left corner
  export type PlateResult =
    | { ok: true; version: 1; grid: [number, number]; box: Box; drawing: Box; outline: [number, number][]; bridges: number; footWidth: number | null; hole: { center: [number, number]; diameter: number } | null }
    | { ok: false; error: { code: ErrorCode; path: string; message: string } };
  export interface PlateClient { cutPlate(request: PlateRequest, alpha: Uint8Array): Promise<{ result: PlateResult; field: Float32Array | null }> }
  ```
  `ErrorCode` gains `'emptyDrawing'`.

- [ ] **Step 1: Write the README section.** Validation, in this order, first failure reported (`badJson` at `""` for text that does not parse):

  | Field | Rule | Code |
  |---|---|---|
  | `version` | equals 1 | `badVersion` |
  | `piece` | `"standee"` or `"keychain"` | `badValue` |
  | `width`, `height` | integer, 1 to 440 | `badValue` |
  | `mmPerCell` | number, 0.05 to 0.5 (coarser grids would smooth small dots away) | `badValue` |
  | `margin` | number, 1 to 6 | `badValue` |
  | `hole` | an object for a keychain, `null` for a standee | `badValue` |
  | `hole.at` | number, 0 to 1 | `badValue` |
  | `hole.diameter` | number, 2 to 6 | `badValue` |
  | alpha | exactly `width × height` bytes | `badValue` at `alpha` |
  | alpha | at least one byte of 26 or more | `emptyDrawing` at `alpha` |

  Then the algorithm. Alpha is one byte per cell, top row first. `close = 4.5`. "Grow by d" keeps cells within `d` of the set; "shrink by d" removes cells within `d` of its outside. Distances are Euclidean between cell centres.

  ```
  1. ink    = cells with alpha >= 26, on a grid padded on every side by margin + close + 12 mm
  2. plate  = grow(ink, margin + close), then shrink(close)
  3. joints = the minimum spanning tree over the plate's connected parts, by the distance between their nearest
              cells; each joint adds every cell within 2.5 mm of the segment between those two cells.
              bridges = number of joints. If there are any: plate = grow(plate, close), then shrink(close)
  4. standee: the drawing's lowest cell lies margin + 1 mm above y = 0. Over the ink in the lowest 8% of the drawing,
              span = [leftmost, rightmost]. footWidth = max(25, span length), centred on the span's middle (x = 0).
              Add the rectangle footWidth wide from y = 0 to margin + 5 mm.
     keychain: walk the outline of the plate clockwise from its highest point (leftmost on a tie) to the fraction `at`
              of its length. The hole's centre is that point moved outward by diameter / 2.
              Add the disc of radius diameter / 2 + 2.5 around it. The origin is the middle of the drawing.
  5. fill every inner gap
  6. field  = signed distance in mm, negative inside, then a box blur of radius 2 cells, twice
  7. outline = the zero line of the field by marching squares: one closed loop, counterclockwise, not repeated at the end
  8. keychain: field = max(field, diameter / 2 - distance to the hole's centre). `outline` does not include the hole.
  ```
  The field is `grid[0] × grid[1]` little-endian 32-bit floats, **bottom row first**, covering `box`. `drawing` is where the alpha grid lies.
- [ ] **Step 2: Write the inputs,** as `{ "request": {...}, "alpha": ["..##..", ...] }`, `#` = 255, `+` = 60, `.` = 0, `mmPerCell` 0.5, margin 2.8:
  - `disc-standee`: a 40×40 disc. `disc-keychain`: the same, hole at 0, diameter 3. `keychain-side`: hole at 0.25, diameter 6.
  - `legs-apart`: 60 wide, two 6-cell legs 40 cells apart under a body. `three-parts`: three squares at least 36 cells apart. `ring`: a ring whose middle must be filled.
  - `soft-shadow`: a disc of `#` with a 4-cell rim of `+`. `one-pixel`: 1×1. `banner`: 120×2.
  - `empty`: all `.` → `emptyDrawing`. `bad-hole`: a standee with a hole → `badValue` at `hole`. `bad-version`: version 2.
- [ ] **Step 3:** Add the types. Run `pnpm -C web check`. Expected: PASS.
- [ ] **Step 4:** Commit: `docs: contract for the acrylic plate, with examples`.

### Task 2: `cutPlate` in Haskell

**Files:**
- Create: `hs/src/Amoeba/Plate/Distance.hs` (distance transform, nearest cell, blur), `hs/src/Amoeba/Plate/Outline.hs` (marching squares, walking a loop), `hs/src/Amoeba/Plate.hs` (request, steps 1 to 8), `hs/test/PlateSpec.hs`
- Modify: `hs/amoeba.cabal`, `hs/src/Amoeba/Api.hs`, `hs/src/Amoeba/Contract.hs` (`EmptyDrawing`), `hs/wasm/Core.hs`, `hs/app/golden/Main.hs`, `hs/test/Spec.hs`
- Create (generated): `contract/plate/*.result.json`

**Interfaces:**
- Consumes: `ContractError`, `ErrorCode` (`Amoeba.Contract`); `decodeWith`, `badValue`, `finiteNumber`, `safeInt` (`Amoeba.Contract.Validate`); the CRC in `Amoeba.Export.Crc`.
- Produces:
  - `Amoeba.Plate`: `data PlateRequest`, `data Plate`, `parsePlateRequest :: BL.ByteString -> Either ContractError PlateRequest`, `cutPlate :: PlateRequest -> B.ByteString -> Either ContractError Plate`, `plateField :: Plate -> B.ByteString`, `ToJSON Plate` in Task 1's shape.
  - `Amoeba.Api.cutPlateJson :: BL.ByteString -> B.ByteString -> (BL.ByteString, B.ByteString)`: result text and field bytes (empty on an error). Total.
  - wasm exports of `amoeba-core`, all sync: `coreAlloc(n) -> pointer`, `coreFree(pointer)`, `cutPlate(requestJson, pointer, n) -> resultJson`, `coreTake(pointer)`, which copies the last field out.
  - Golden results are the result object plus `"fieldCrc"`, the CRC-32 of the field bytes (0 on an error).

- [ ] **Step 1: Write failing tests in `PlateSpec.hs`.** Generators: grids of 1 to 48 cells a side made of 1 to 6 random discs and boxes, at least one inked cell, `mmPerCell` 0.2 to 0.35, margin 1 to 6, both pieces. `cell` is `mmPerCell`.
  - `the distance transform equals brute force` on random sets up to 20×20 (exact squared distances), nearest cells included.
  - `the outline is one simple loop`: no two non-adjacent edges cross, first point ≠ last, positive signed area.
  - `the clear margin holds`: the field is negative at every inked cell's centre, and every outline point is at least `margin - 1.5 × cell` from all of them.
  - `the hole keeps its rim`: every outline point is at least `diameter / 2 + 2.5 - 1.5 × cell` from the hole's centre, and every inked cell centre at least `diameter / 2 + margin - 1.5 × cell`.
  - `the standee stands`: the lowest outline point is within one cell of `y = 0`, and `footWidth >= 25`.
  - `the same request gives the same bytes`.
  - Examples: 60 scattered single cells give `bridges = 59`, when no two are close enough to merge; `legs-apart` gives `footWidth >= 25.5` and `bridges = 0`; `soft-shadow` contains its `+` cells; `ring` has a negative field at its middle; `cutPlateJson` on random bytes always returns valid JSON.
- [ ] **Step 2:** Run `cd hs && cabal test`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `Distance.hs`.** Felzenszwalb and Huttenlocher's exact transform, one axis at a time, carrying the index of the nearest cell. Work in flat mutable memory (`ForeignPtr`, as `Amoeba.Export.Quantize` does), pure from outside. Cell counts fit in `Int`; keep squared distances in `Double`.
- [ ] **Step 4: Implement `Outline.hs` and `Plate.hs`.** For the joints, take one nearest-cell transform of all parts. Neighbouring cells whose nearest parts differ give the candidate links; run Kruskal over them, shortest first, ties by cell index. This keeps many loose parts as cheap as two.
- [ ] **Step 5:** Run `cd hs && cabal test`. Expected: PASS.
- [ ] **Step 6:** Add the `plate` kind to `golden`, turning the `alpha` rows into bytes. Run `cabal run golden -- write ../contract`, read the results for sense, then `-- check`. Expected: all checked.
- [ ] **Step 7:** Add the four wasm exports and their `--export` flags. Guard them as `hs/wasm/Export.hs` does, so no exception reaches JavaScript. Run `hs/build-wasm.sh`. Expected: `amoeba-core.wasm` is written.
- [ ] **Step 8:** Commit: `hs: cut an acrylic plate from a drawing's alpha`.

### Task 3: The plate client and the drawing's grid

**Files:**
- Create: `web/src/core/plate/index.ts`, `web/src/core/plate/golden.test.ts`, `web/src/core/plate/client.test.ts`, `web/src/tools/acsta/drawing.ts`, `web/src/tools/acsta/drawing.test.ts`
- Modify: `web/src/core/timeline/wasm.ts` (`CoreExports` gains the four optional exports; `loadWasmPlate`)

**Interfaces:**
- Consumes: Task 1's types, Task 2's wasm exports.
- Produces:
  - `loadWasmPlate(output?: BuildOutput): Promise<PlateClient | null>`; `null` when the module is missing or predates `cutPlate`.
  - `followPlate(client: PlateClient, onAnswer: (key: string, answer: { result: PlateResult; field: Float32Array | null } | null) => void): (key: string, request: PlateRequest, alpha: Uint8Array) => void`. One call at a time; while one runs, only the newest waiting request is kept; `null` when the call throws.
  - `alphaBounds(rgba: Uint8ClampedArray, width: number, height: number): { x: number; y: number; width: number; height: number; opaque: boolean } | null`: pixels of alpha 26 or more; `opaque` when no pixel is under 26.
  - `gridSize(width: number, height: number, sizeMm: number): { width: number; height: number; mmPerCell: number }`: longer side always 440 cells (small pictures are scaled up), shorter side at least 1.
  - `interface Drawing { art: OffscreenCanvas; alpha: Uint8Array; gridWidth: number; gridHeight: number; opaque: boolean }` and `prepareDrawing(image: ImageBitmap): Drawing | null`, cropped to its bounds; `null` when nothing is visible.

- [ ] **Step 1: Write failing tests.**
  - `golden.test.ts`, shaped like `core/riso/golden.test.ts` without a stand-in: every `contract/plate` input through wasm equals its result, `fieldCrc` included; skipped when wasm is not built.
  - `followPlate`: requests a, b, c sent while a runs answer a, then c, never b; a rejected call answers `null` and the next request still runs.
  - `gridSize(1000, 500, 100)` → 440 × 220 at 100/440; `(1, 1, 100)` → 440 × 440; `(4000, 40, 100)` → 440 × 4.
  - `alphaBounds`: a 10×10 picture with one pixel of alpha 26 at (3, 4) → that pixel; alpha 25 only → `null`; all 255 → `opaque: true`.
- [ ] **Step 2:** Run `pnpm -C web test`. Expected: FAIL.
- [ ] **Step 3:** Implement. `cutPlate` in the client copies the alpha in with `coreAlloc`, frees it in `finally`, and reads the field into a new `Float32Array`.
- [ ] **Step 4:** Run `pnpm -C web check && pnpm -C web test`. Expected: PASS, golden cases through wasm included.
- [ ] **Step 5:** Time `cutPlate` in Chromium at 440 × 440 with 20 loose parts. The target is 300 ms. If it misses, the page asks at 220 cells while a slider moves and at 440 when it stops. Record the time in the commit message.
- [ ] **Step 6:** Commit: `web: plate client and the drawing's alpha grid`.

### Task 4: Project, links and export timing

**Files:**
- Create: `web/src/tools/acsta/project.ts`, `link.ts`, `export.ts`, and a `.test.ts` beside each
- Modify: `web/src/core/link.ts`, `web/src/core/link.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface AcstaProject {
    piece: 'standee' | 'keychain'; size: number; thickness: number; margin: number;
    base: 'oval' | 'rectangle' | 'rounded'; holeAt: number; holeDiameter: number; white: number;
    lightTurn: number; lightStrength: number; tableLight: number;
    background: 'mat' | 'color' | 'transparent'; backgroundColor: string; // '#rrggbb'
    frame: 'square' | '4:5' | '9:16'; turn: number; pitch: number; spinning: boolean; // turn in radians, pitch in degrees
  }
  export function defaultProject(reducedMotion: boolean): AcstaProject; // turn 0.5, pitch 13, backgroundColor '#e8e2da'
  export function plateRequest(p: AcstaProject, d: { gridWidth: number; gridHeight: number }): PlateRequest;
  export function frameSize(frame: AcstaProject['frame']): { width: number; height: number }; // 1080×1080, 1080×1350, 1080×1920
  export function linkJson(p: AcstaProject): string; // version 1, tool 'acsta'
  export function projectFromLink(json: string, base: AcstaProject, opts?: { reducedMotion?: boolean }): AcstaProject | null;
  export function exportFormats(p: AcstaProject): ExportFormat[];
  export function exportTiming(p: AcstaProject, format: ExportFormat): { frameTimes: number[]; durationUs: number; turnAt: (i: number) => number };
  export function linkTool(json: string): 'impact' | 'riso' | 'acsta' | null; // core/link.ts
  ```
- Ranges, for links and sliders: size 50–150, thickness 2–10, margin 1–6, holeAt 0–1, holeDiameter 2–6, white 0–1, lightTurn -180–180, lightStrength 0–2, tableLight 0–25, pitch 2–50, turn any finite number.

- [ ] **Step 1: Write failing tests.**
  - Defaults equal the Global Constraints; `spinning` is false with reduced motion.
  - `plateRequest`: a standee has `hole: null`, a keychain its hole; changing light, white, thickness, base or background does not change the request.
  - A project survives `linkJson` → `projectFromLink`. Each out-of-range or wrong-typed field keeps base's value. Garbage, version 2 and a riso link give `null`. With `reducedMotion`, `spinning: true` in the link stays off.
  - `exportFormats`: `['mp4', 'gif', 'zip', 'frame']`; transparent: `['apng', 'zip', 'frame']`.
  - `exportTiming`: MP4 has 180 frames in 6,000,000 µs; GIF, APNG and ZIP 90. `turnAt(0)` is the project's `turn`, the steps are equal, and one more step would land on `turn + 2π`.
  - `linkTool` returns `'acsta'` for an Acsta link and still answers the old cases.
- [ ] **Step 2:** Run `pnpm -C web test`. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run `pnpm -C web check && pnpm -C web test`. Expected: PASS.
- [ ] **Step 5:** Commit: `web: Acsta project, links and export timing`.

### Task 5: The renderer, on a page that opens a drawing

**Files:**
- Create: `web/acsta/index.html`, `web/src/tools/acsta/main.ts`, `Acsta.svelte`, `renderer.ts`, `renderer.test.ts`, `plate.glsl` (plates, ray in, ray out, ink, room, mat), `view.frag`, `shade.frag`, `photon.vert`, `web/scripts/smoke-acsta.mjs`
- Modify: `web/vite.config.ts` (`acsta` entry), `web/package.json` (`smoke:acsta`), `en.json`, `ja.json`

**Interfaces:**
- Consumes: Tasks 3 and 4.
- Produces:
  ```ts
  export interface PieceData { art: OffscreenCanvas; field: Float32Array; plate: Extract<PlateResult, { ok: true }> }
  export interface AcstaRenderer {
    setPiece(piece: PieceData): void;
    /** Starts the picture over with `samples` samples, at `scale` of `size`. */
    draw(p: AcstaProject, size: { width: number; height: number }, opts?: { samples?: number; scale?: number }): void;
    /** Adds one sample to the last picture; false once it has 48. */
    refine(): boolean;
    /** draw with many samples, yielding to the browser every 4. */
    drawClean(p: AcstaProject, size: { width: number; height: number }, samples: number): Promise<void>;
    dispose(): void;
  }
  export function createRenderer(canvas: HTMLCanvasElement): AcstaRenderer | null; // null: no WebGL2 or no half-float target
  export function baseSize(footWidth: number, drawingWidth: number): { width: number; depth: number };
  export function nextScale(scale: number, frameMs: number): number;
  export function sampleOffset(i: number): [number, number]; // Halton 2, 3
  ```
- Values: index 1.49; 12 ray steps in the view and 9 for light points; corners rounded by 0.45 mm; edge scatter 0.3; ink stops `mix(0.12, 1, white)` of the light; absorption per mm `(.0022, .0008, .0012)`; table map 512² over ±130 mm; 280² light points, 3 in 4 aimed at the piece's outline and 1 in 4 at the base's; base 4 mm thick. Camera: 28° field of view, 320 mm away, aimed 44 mm above the table at size 100, scaling with size. Everything else starts from the test page.

- [ ] **Step 1: Write failing unit tests.** `baseSize`: width is `max(footWidth + 10, 0.6 × drawingWidth, 45)`, depth `0.6 × width` clamped to 30–60. `nextScale`: over 33 ms → `max(0.5, scale × 0.85)`; under 20 ms → `min(1, scale × 1.1)`; otherwise unchanged. `sampleOffset(0)` is `[0, 0]` and offsets stay in [-0.5, 0.5).
- [ ] **Step 2:** Run `pnpm -C web test`. Expected: FAIL.
- [ ] **Step 3: Write the shaders and `renderer.ts`** for the standee on the mat, following the spec's "Rendering" and the test page. The oval base uses the test page's distance; the rectangle and rounded rectangle (8 mm corners) the exact box distance. The context has `alpha: true` and premultiplied colours. A lost context is restored as `riso/renderer.ts` does it.
- [ ] **Step 4: Write the page's core:** drop, paste, picker and shared file (`takeSharedFile`); `prepareDrawing` → `followPlate` → `setPiece`; drag to turn (0.01 rad per pixel) and tilt (0.2° per pixel); a "Turn" button at 0.6 rad/s, which passes `draw` the project with the angle of the moment; 2 samples and `nextScale` while moving, then full scale and `refine` while still. Messages, in `en.json`:
  - `acsta.drop`: "Drop a transparent PNG, paste one, or choose a file"
  - `acsta.empty`: "This picture is fully transparent. Open one with a drawing in it."
  - `acsta.opaque`: "This picture has no transparent background, so it is cut as a rectangle."
  - `acsta.bridges`: "{n} loose parts were joined with clear acrylic."; `acsta.bridgesOne`: "1 loose part was joined with clear acrylic."
  - `acsta.noWebgl`: "This browser can't draw the acrylic. Try a recent Chrome, Edge, Firefox or Safari."
  - `acsta.noCore`: "The cutting module didn't load. Reload the page."
- [ ] **Step 5: Write `smoke-acsta.mjs`,** shaped like `smoke-riso.mjs`. Checks: a flat `#ff7d86` disc opens, and the canvas pixel at its middle is within 12/255 per channel; turning by 0.5 rad changes the edge pixels; the same project drawn twice gives the same pixels; a fully transparent PNG shows `acsta.empty` and a JPEG shows `acsta.opaque`; a 4000×40 and a 1×1 picture draw without errors; no request after load; no CSP errors.
- [ ] **Step 6:** Run `pnpm -C web check && pnpm -C web test && pnpm -C web build`, then `pnpm -C web preview --port 4173` and `pnpm -C web smoke:acsta http://localhost:4173/acsta/`. Expected: all PASS.
- [ ] **Step 7:** Look at screenshots beside the test page at turns 0.5, -0.6 and 0.9, at white 0 and 1. Edge glow, table light and stained glass must be at least as good. Send W the set.
- [ ] **Step 8:** Commit: `web: draw an acrylic standee from a drawing`.

### Task 6: Keychain and backgrounds

**Files:**
- Modify: `plate.glsl`, `view.frag`, `shade.frag`, `photon.vert`, `renderer.ts`, `web/scripts/smoke-acsta.mjs`

**Interfaces:** `AcstaRenderer` is unchanged; `draw` now honours `piece`, `background` and `backgroundColor`.

- [ ] **Step 1: Add failing smoke checks.** A keychain shows the background through the hole's centre, away from the ring. With background `color` `#e8e2da`, a lit corner of the canvas is within 12/255 of it. With `transparent`, a corner has alpha 0, the clear margin has alpha strictly between 0 and 255, and the inked middle has alpha 255.
- [ ] **Step 2: Keychain.** No base. The piece's lowest point is 15 mm above the table. A steel ring, a torus of radius 7 mm and wire 0.7 mm at right angles to the plate, passes through the hole; it reflects the room and casts a shadow. Find it by stepping along its exact distance inside its bounding box only.
- [ ] **Step 3: Backgrounds.** `color`: the same table and wall in one flat colour, with shadow and table light. `transparent`: rays that reach the table or wall add no colour, and alpha is 1 minus the light they still carry; room reflections stay; the table passes are skipped.
- [ ] **Step 4:** Run the build and the smoke script. Expected: PASS. Commit: `web: acrylic keychains, plain and transparent backgrounds`.

### Task 7: Controls, undo and links

**Files:**
- Create: `web/src/tools/acsta/Controls.svelte`
- Modify: `Acsta.svelte`, `Riso.svelte`, `Impact.svelte`, `en.json`, `ja.json`, `smoke-acsta.mjs`

**Interfaces:**
- Consumes: `createHistory`, `undoKey` (`core/history.ts`); `encodeLink`, `decodeLink`, `linkTool`, `LINK_PREFIX` (`core/link.ts`).
- Produces: `Controls` with props `{ project, disabled, onpreview(next), oncommit(next) }`, as in `riso/Controls.svelte`.

- [ ] **Step 1: Add failing smoke checks.** A slider release is one undo step and Undo restores the pixels; dragging the piece is one step per drag; a copied link opened on the same drawing gives the same pixels; each of the three tools, given another tool's link, shows a link to that tool.
- [ ] **Step 2: Build the controls** in the spec's groups and order, showing Base only for a standee and Hole only for a keychain. Labels: Piece (Standee, Keychain), Size, Thickness, Clear margin; Base (Oval, Rectangle, Rounded); Hole position, Hole size; White behind the ink; Light from, Light strength, Light on the table; Background (Cutting mat, Colour, Transparent); Frame (Square, 4:5, 9:16). Values show mm, % or ×. Table light 1 reads "as in real life".
- [ ] **Step 3: Wire undo and links** as `Riso.svelte` does. Turning by itself is never an undo step; stopping it stores the angle. Replace the two pages' single "other tool" link with one for whichever tool `linkTool` names, under the keys `link.forTool` ("This link is for {tool}.") and `link.openTool` ("Open it there").
- [ ] **Step 4:** Lay the page out as the riso page: preview, controls on the right, bar under the preview; stacked on narrow screens. The preview keeps the chosen frame's shape.
- [ ] **Step 5:** Run check, tests, build and all three smoke scripts. Expected: PASS. Look at the page at 1280 and 390 px wide. Commit: `web: Acsta controls, undo and preset links`.

### Task 8: Export

**Files:**
- Modify: `Acsta.svelte`, `en.json`, `ja.json`, `smoke-acsta.mjs`

**Interfaces:** Consumes `ExportDialog`, `exportMp4`, `exportAnimated`, `exportFrames`, the estimates, and Task 4's `exportFormats` and `exportTiming`.

- [ ] **Step 1: Add failing smoke checks.** The GIF has 90 frames and the ZIP 90 PNGs; a transparent project offers APNG and no MP4 or GIF, and its APNG keeps partly transparent pixels; the PNG is 1080 × 1080 and, exported twice, has the same bytes; Cancel stops an export and the preview comes back; controls are locked meanwhile. The MP4 is checked where the browser can encode it, as in `smoke.mjs`. CI has no GPU, so GIF, ZIP and APNG are checked at `/acsta/?draft`, and only the still PNG at full quality.
- [ ] **Step 2: Implement,** following `Riso.svelte`'s export section. Every frame uses `drawClean` at 24 samples, the still PNG 64, always at full `frameSize` and `scale` 1. Estimates use 2 samples. `?draft` in the address makes exports 1 sample per frame at a third of the size; it exists for the smoke script and is not linked anywhere. Names: `acsta-turn.mp4`, `.gif`, `.png` (APNG), `acsta-turn-15fps.zip`, `acsta.png`.
- [ ] **Step 3:** Run build and smoke. Expected: PASS. Watch one exported MP4 through its loop point: no jump. Commit: `web: export the acrylic turn and stills`.

### Task 9: Home page, share menu, docs and the final check

**Files:**
- Modify: `web/src/home/Home.svelte`, `web/public/manifest.webmanifest`, `en.json`, `ja.json`, `.github/workflows/ci.yml`, `docs/decisions.md`, `docs/mvp-scope.md`

- [ ] **Step 1:** Home lists Acsta after Manga / Riso, and the share chooser offers it for stills. Keys: `home.acstaLink` "Acsta studio"; `home.acstaAbout` "Your drawing as an acrylic standee or keychain, turning in real light." The manifest's description names the three tools.
- [ ] **Step 2:** Run `smoke:acsta` in CI's `web` job after the Impact one.
- [ ] **Step 3:** In `docs/mvp-scope.md` section 3, mark as **(updated)** what this release covers, the renderer in "Planned stack", and the xTool tool in the competitors table. Log in `docs/decisions.md`: loose parts are joined with bridges; the back mirrors the front; `cutPlate` joins the contract with no stand-in; the measured phone speed.
- [ ] **Step 4: The full check.** Every command under "Done means verified", and the three smoke scripts. Then try 5 real drawings, at least one with thin hair and one with loose parts. Fix what breaks, with a test for each fix.
- [ ] **Step 5:** Commit: `web, docs: list Acsta studio on the home page and record its decisions`. Ask W to try it with their own drawings on a computer and a phone.
