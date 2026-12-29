# Lineart-bounded Watercolor, first release: design

Milestone 6, first step. Written 2026-12-28 after a design conversation with H and research on watercolor simulation and similar tools. Scope: section 6 of `docs/mvp-scope.md`. Items marked **(call)** were decided by Claude while writing and are open to change.

## Why

Artists who draw lineart want to color it with watercolor that behaves like watercolor (soft blooms, darker dried edges, pigment settling in the paper) without leaving the lines. Today they choose between a digital brush with clipping (clean, but it does not look like water) and a desktop simulator that knows nothing about their lineart. Watercolor that flows up to the artist's own lines, in the browser, is what this tool adds. It is also the suite's technical showcase.

## What we found

- **No browser tool uses lineart as a barrier.** The closest browser simulator, **Inkwash** (MIT, June 2026), is a pen-and-wash app: stable fluids on a coarse grid (about 256 cells on the short side), pigment as optical density shown with Beer-Lambert, edge darkening from the density gradient, and a claim of 60 fps on a phone. It does not import images. **Rebelle 8** (desktop, US$ 90 to 150) has the most realistic simulation but no web version and no lineart barrier.
- **What artists do now:** a line mask (線マスク) or a clipped color layer in Clip Studio, plus a "watercolor edge" (水彩境界) effect. Neither simulates water.
- **Curtis et al. (1997)**: three layers (water with velocity, suspended pigment, deposited pigment), capillary flow in the paper, edge darkening from faster drying at the edge of a wet area, granulation from the paper's height, and Kubelka-Munk compositing of glazes. The patent (US 6,198,489, filed 1998) has expired.
- **Phones.** Float render targets (`EXT_color_buffer_float`) work on about 99.9% of Android devices with WebGL2. Float blending works on about 99.7% of Android but only about 55% of iPhones, so the simulation must not depend on blending.
- **Reusable here:** file input, the Impact Frames brush (`web/src/tools/impact/paint.ts`), history (`web/src/core/history.ts`), the MP4 writer and the export dialog.

## Goals

- Open a lineart (PNG, JPEG, WebP; drop, paste, file picker, Android share), on a transparent or white background. The barrier comes from alpha or luminance.
- **Click** drops ink that spreads; **drag** paints with a wet brush; a **clear water brush** wets the paper, lifts ink and makes blooms.
- **Pigments, not colors:** about 12 named pigments (for example ultramarine, quinacridone rose, yellow ochre, burnt sienna), each with its own granulation, staining and spread. They mix like paint (yellow over blue gives green), using Kubelka-Munk. The artist picks **up to 4 for a painting**, like a travel palette, and can swap one that has not been used yet.
- **Lineart leakage:** a slider from a full barrier to realistic. **The default is nearly full:** ink respects thin lines and closes gaps of a few pixels; moving towards realistic lets thin lines and gaps leak, as on paper.
- **Effects:** edge darkening, paper granulation, wet-on-wet mixing, drying over time. Dry ink stays and takes new layers on top.
- **Three papers:** smooth, medium (the default) and rough, generated in code from the seed.
- Brush size, undo and redo.
- **Exports, all three with the same care:**
  - the final PNG with lineart and color;
  - a PNG of the watercolor layer alone, without the lineart, to finish in a drawing program;
  - an MP4 timelapse of the ink spreading, with the length chosen by the artist at export (10 s to 2 min).
- Works on a computer (mouse or pen tablet) and on a phone, where the simulation runs at a lower resolution and is scaled up on screen.
- Preset links, English text with Japanese keys, as in the other tools.

## Non-goals (this release)

- Layers, eraser, color picker, mixing on a palette.
- Other media (gouache, sumi-e) and custom brushes.
- Free color choice outside the pigment list.
- Paper color.
- Pressure curves beyond what the brush already reads.

## Anti-goals

- An airbrush with soft edges: watercolor is judged by its dried edges and its granulation.
- Ink crossing the lines at the default setting.
- Muddy mixes: two pigments that make a clean green on paper must make one here.
- A phone that freezes: lower the resolution before dropping frames.

## Constraints

- Client-side only. The lineart and the painting never leave the machine.
- Random values (paper texture, granulation noise) come from the preset's seed.
- **The final PNGs are read from the GPU.** This is an exception to "Haskell final files", logged in `docs/decisions.md`: the painting only exists in the live simulation, and the PNG is a picture of what the artist painted, not a print file. Replaying the strokes in Haskell would take minutes and could differ from what was on screen. The Haskell reference model keeps the shader honest instead (below).
- No float blending; every pass reads one texture and writes another.

## Approaches considered

**Simulation.** (a) Curtis's three layers with Kubelka-Munk, simplified for real time. (b) Inkwash's approach: stable fluids and per-channel density, cheaper but with one granulation for every color and no real pigment mixing. Chosen: **(a)**, because pigments with their own behavior are what H chose and what sets this tool apart; the velocity grid stays coarse, as in Inkwash, to keep phones fast **(call)**.

**Where the PNG comes from.** (a) Read from the GPU, with the exception logged. (b) Replay the strokes in Haskell wasm. Chosen: **(a)**, see Constraints.

**Pigments per painting.** (a) Up to 4. (b) Up to 8. (c) All 12. Chosen: **(a)**: four concentrations fit in one RGBA texture per layer, which keeps phones fast, and watercolorists often paint with a limited palette.

## Design

### Where it lives

- `web/src/tools/watercolor/`: page, brushes, simulation shaders, undo, timelapse, export.
- `hs/src/Amoeba/Watercolor/`: barrier extraction (in the core wasm module) and the reference model.
- `hs/app/watercolor-ref/`: a native-only executable for the parameter grid and the shader comparison. It is not built for wasm.
- `contract/watercolor/`: the pigment table, the simulation parameters, the barrier request and result, and the stroke recording format, with golden examples.

### Simulation (shaders, W)

- **State at simulation resolution** **(call:** up to 1024 px on the short side on a computer, 512 on a phone, set by a quick measurement at start**)**: water amount, suspended pigment (RGBA, one channel per palette pigment), deposited pigment (RGBA), paper saturation, and the barrier. Velocity and pressure on a coarser grid.
- **Each step**, after Curtis: move water (with the barrier as walls), move suspended pigment with it, deposit and lift pigment (granulation from the paper's height and each pigment's granulation), capillary flow in the paper, evaporation that is faster at the edge of a wet area (edge darkening).
- **Display:** Kubelka-Munk compositing of deposited and suspended pigment over the paper, using each pigment's absorption and scattering from the contract; the lineart on top at full resolution.
- **Undo:** a snapshot of the state textures before each stroke **(call:** 20 steps on a computer, fewer on a phone if memory is short**)**.

### Barrier (Haskell, H)

`waterBarrier`: the lineart's RGBA bytes, the simulation size and the leakage value in; a barrier mask at simulation size out. A cell is a wall if any line pixel falls in it, so thin lines survive the downscale. Near the full-barrier end, gaps up to a few cells are closed; towards realistic, thin lines become partly permeable and gaps stay open. It runs once at load and again when the slider moves. Because the shader and the reference model read the same mask, they agree on where the walls are. Properties:
- Every line pixel's cell is a wall at the full-barrier end.
- More leakage never adds walls.
- The same request gives the same mask.

### Reference model (Haskell, H)

The same model as the shaders, in native Haskell with `Double`, step for step.

1. **Parameter grid first.** `watercolor-ref grid` takes a recorded stroke file (from the contract) and ranges for some parameters, runs the model for each combination, and writes a contact sheet PNG with the values under each tile. W and H pick what looks like watercolor; the chosen values go into the contract's parameters, which the shader reads. This is the tool that lowers the biggest risk.
2. **Shader comparison, later.** A browser test (software renderer, as in the smoke tests) replays a recorded stroke file and saves the state at a few steps. `watercolor-ref compare` runs the same strokes and reports where they differ beyond a tolerance that allows for half-float precision. It runs in CI.

Properties for the model: water and pigment never go negative; pigment is conserved except what leaves through evaporation rules; no water enters a wall cell at the full-barrier end; the same strokes and seed give the same result.

### Timelapse

While the artist paints, the page keeps reduced frames (**call:** 540 px tall) after steps where something changed, within a memory budget; when the budget is full, every other frame is dropped. At export, the artist picks a length from 10 s to 2 min, and the frames are spread over it.

### Export

- Final PNG at the lineart's resolution: the watercolor layer scaled up smoothly, the lineart on top.
- Watercolor layer PNG at the same size, with alpha from the pigment, so it can sit under the lineart in a drawing program.
- MP4 timelapse through the existing writer.

### Project and links

The project holds the palette (up to 4 pigments), paper, leakage, brush size and seed, saved as JSON for links (`tool: "watercolor"`). The lineart and the painting are never in a link.

## Risks

| Risk | What we do |
|---|---|
| It does not look like watercolor (the biggest schedule risk in the suite) | The parameter grid comes first, before the page is polished. Try 5 real linearts before the release. |
| Too slow on phones | Measure on a mid-range Android (the Poco X6 Pro used for Acsta) before building controls. Lower the simulation resolution first, then steps per frame. |
| Memory: undo snapshots and timelapse frames | Fixed budgets that shrink on phones; the page says when undo history is shortened. |
| iPhones with half-float targets only | Keep every value in a range half floats hold; the comparison tolerance covers it. |

## Left to the builder

- Shader structure, step counts, exact grid sizes.
- The pigment list's exact names and coefficients, within the roles above (at least one strongly granulating, one staining, one transparent yellow, one blue, one red).
- How the model's arrays are stored in Haskell, with the packages already in `amoeba.cabal`.
- Test split. At least: property and golden tests for `waterBarrier`; property tests for the reference model; unit tests for project, links and timelapse frame spacing; a smoke check that a stroke paints, the three exports download, and nothing is sent after load.

## Work split

- **H (hs/):** `waterBarrier`, the reference model, `watercolor-ref grid` and later `compare`. With W: the contract (pigment table, parameters, stroke format).
- **W (web/):** page, brushes, simulation shaders, undo, timelapse, export.

## Done when

The build, typecheck, tests, wasm build and smoke check pass, the parameters come from a grid that W and H chose from, and W has painted over their own lineart on a computer and on a phone.
