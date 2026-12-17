# Manga / Riso, first release: design

Milestone 2, first step. Written 2026-12-17 after a design conversation with W, a throwaway spike (the private "Riso test print" artifact on W's claude.ai account) and the research in `docs/research/2026-12-17-riso-look.md`. Items marked **(call)** were decided by Claude while writing and are open to change.

## Why

Artists want their digital art to look printed on a risograph, like a zine page, so they can post it. The first release is judged on the look. Print-shop files (separations, 600 dpi halftone, ZIP) are postponed. Whether they come back, and in what form, is decided after people use the look. W: "o visual primeiro, dependendo do quão bom ficar a gente decide se muda um detalhe ou outro do escopo".

The two effects W named as "this looks like riso" are **misregistration** and **stencil grain**, as in a riso zine.

## Goals

- Open a still (PNG, JPEG, WebP; drop, paste, file picker, Android share). Alpha is kept: transparent pixels are paper.
- Split the picture automatically into 1 to 3 riso inks chosen from a list. Overlapping inks multiply, as on paper.
- **Line art and near-black print solid on one ink**, at full resolution, like the riso's Line mode. That ink is the registration reference, and the other inks drift around it. Fills continue under the line, so drift never opens a white gap. This was the fix for "o traço borra" in the spike, and it is what artists do by hand.
- A density per ink, and solid coverage under 100% by default (88 to 90%), as guides advise.
- Screen: grain (a diffusion dither, the riso's "Grain touch") or dots at the usual riso angles, with a size control.
- Print flaws: misregistration, stencil grain (specks and broken edges), uneven ink, paper fibre. Plus three presets, **Light** (the default, for artists new to print colour), **Zine** and **Heavy**, and a line texture control (0% is a clean, solid line).
- Paper colour.
- **Page and wear:** page warp, folds, wrinkles, yellowing, torn edges, faded ink, binding shadow (loose, bound left, bound right) and what is behind the page (nothing and cropped, a table, light grey, transparent). Four presets: **New** (a slight warp only, the default), **Read**, **Old**, **Battered**. "Wear it again" moves folds and tears.
- **Boil:** an animated loop where grain, specks and registration shift a little every frame, while folds and tears stay put.
- Hold to see the original. Zoom: fit, 100%, 200%.
- Export: PNG of the page; boil loop as MP4, GIF and PNG frames in a ZIP.
- Preset links, undo and redo, English text with Japanese keys, as in Impact Frames.

## Non-goals (this release)

- Print-shop files of any kind. Section 2 of `docs/mvp-scope.md` stays the long-term scope.
- Clips as input. Movement comes from the boil.
- Telling the tool "this colour goes on this ink" by hand, and layered PSD. If automatic separation plus the line plate is not enough, a manual ink map is the next thing to add.
- CMYK mode.

## Anti-goals

- Looking like a cheap filter: the same grain on every ink, 100% solids, perfectly aligned plates, pure white paper, smooth gradients.
- Line art that smears or doubles. Line art must stay sharp at the default settings.
- A default so strong that an artist new to print colours gives up. The defaults are Light and New.

## Constraints

From `CLAUDE.md` and `docs/decisions.md`:

- Client-side only, no AI, no new npm, Cabal or wasm package without asking.
- Every random value comes from the project's seeds. The same link on the same picture gives the same frames.
- Shaders only draw. Timeline and geometry math lives in Haskell: per-frame boil values, plate drift, fold lines, the torn corner. A TypeScript stand-in behind the same interface is allowed until the Haskell lands, marked `// TODO(hs-port)`.
- Exports of the effect (PNG, MP4, GIF, frames) come from the preview canvas, as in Impact Frames (call of 2026-12-03). The "Haskell, never a shader" rule applies to print files, which this release does not make.
- The boil makes small texture changes, not flashes. Under `prefers-reduced-motion` it starts off.

## Approaches considered

| | How | Trade-off |
|---|---|---|
| **A (chosen by W)** | Separation, screen, flaws and wear are drawn by WebGL2 shaders, as in the spike. Per-frame boil values and wear geometry come from Haskell through the contract (TypeScript stand-in first). Exports read the canvas. | Fast to build; the preview is exactly what is exported. If print files ever come, their Haskell separation may differ slightly from the screen. |
| B | Separation on the CPU now (TypeScript, then Haskell), shared with future print files; the shader only draws. | Screen and print files would agree, but it is slow on large pictures and on phones, with waits whenever an ink changes. It also slows the first release for something postponed. |
| C | Riso as a mode inside the Impact Frames editor. | Different audience, controls and outputs; dropped. |

W chose A on 2026-12-17.

## Design

### Where it lives

- `web/riso/index.html` plus an entry in `vite.config.ts` `build.rollupOptions.input`. The tool sits at `/riso/`.
- `web/src/tools/riso/`: `Riso.svelte` (page), `renderer.ts` (WebGL2 passes), `separate.frag`, `print.frag`, `project.ts` (settings, defaults, presets), `link.ts`, `history` reuse, tests next to each module.
- Shared pieces reused as they are: `core/still.ts` (input, sizing, decoding), `core/export/*` (MP4, GIF through `amoeba-export`, PNG, ZIP), `core/i18n`, `core/ghcWasm.ts`, `core/loop.ts`.
- The home page (`web/src/home/`) links to both tools. **(call)**

### Rendering (from the spike, which works)

1. **Separation pass**, run when the picture, the inks or the line plate change. Per pixel, a grid search with refinement finds the 1 to 3 ink coverages whose multiplied colour is closest to the source composited on white. Line-art pixels (dark and low in chroma) are first replaced by the colour of the surrounding fill, so fills continue under lines. Output: an RGBA8 texture of coverages, at most 1024 px on the long side. **(call: measure on a mid-range Android phone; lower the size if it stalls)**
2. **Print pass**, run per frame:
   - Each ink samples its coverage through its own drift, rotation and stretch.
   - Uneven ink, the chosen screen and the flaws are applied.
   - The line plate adds solid line art read from the full-resolution source.
   - Inks multiply over paper with fibre.
   - Page warp, wrinkles and fold shading are applied, then yellowing, foxing, faded ink and the binding shadow. Torn edges and the background come last.

   Grain, specks and edge noise use separate seeds per ink, so no two inks share a texture.
3. The working size follows `core/still.ts` (1920 px on the long side). Screen size and drift scale with the picture, so the look does not change with resolution.

The spike's shader code, written in one sitting, is the reference for the look, not code to paste. Port it into readable functions.

### What Haskell computes (contract change)

A new call next to `evaluate`. Exact field names are settled in the contract PR.

```
risoFrames(request) -> result
request: { version: 1, seed, wearSeed, frames (1 to 8), misregistration, folds, tears, inks (1 to 3), linePlate (-1 to 2) }
result:  { ok: true,
           plates: [ per frame: [ per ink: { offset: [x, y], rotation, stretch, grainSeed } ] ],
           creases: [ { point: [x, y], normal: [x, y], weight } ],   // up to 4, in fractions of the page
           tornCorner: { corner: 0..3, size } | null }
```

- Plate drift follows the research: one drift direction per print, each ink within about ±30° of it, the line plate at zero, and a small per-frame jitter for the boil.
- Crease weights grow with `folds` and appear in a fixed order: centre vertical, centre horizontal, then two diagonals placed by `wearSeed`.
- Golden files go in `contract/riso/`, with property tests: same request gives the same result; offsets stay within the misregistration; the line plate never moves; creases never shrink when `folds` goes up.
- The web side calls the TypeScript stand-in until the wasm export exists, exactly as the timeline did in milestone 1.

### Project, presets and links

- The project is a plain object: inks and densities, line plate, line texture, screen and size, solid coverage, the four flaws, paper, the six wear values, binding, background, boil (on, fps), `seed`, `wearSeed`. Undo and redo snapshot it as JSON, as in Impact (100 steps).
- "Print again" changes `seed`, and "Wear it again" changes `wearSeed`.
- **Manga** is a preset, not a separate mode: one black ink, dots, newsprint-grey paper, Light flaws. This covers the scope's black-and-white manga mode for the screen. **(call)**
- Links use the Impact format (`#p=`, deflate, base64url, 64 KiB cap) with a `tool: "riso"` field. Haskell validates the part it computes; the page validates the rest, and a bad field keeps its default.

### Screen

- The layout follows the spike: a large preview on the left, controls in a scrolling column on the right, and a bar under the preview (hold to see the original, zoom, open, export). On narrow screens the controls stack under the preview.
- The look follows the decisions of 2026-12-11: bordered buttons, hatched sliders with an ink fill, and `core/base.css`. No new fonts. **(call)**
- Control groups, in order: Inks, Screen, Print flaws, Paper, Page and wear, Boil. Copy is in sentence case and direct, per `CLAUDE.md`.

### Export

- **PNG:** the page as shown, background included; transparent stays transparent.
- **Boil loop:**
  - GIF: the loop's frames, looping forever. It starts at half size above 720p, as in Impact.
  - MP4: the loop repeated to 3 s. **(call)**
  - PNG frames in a ZIP.
- With boil off, only PNG is offered.

## Left to the builder

- Shader structure, uniform layout and how often the separation reruns while a slider is dragged.
- Exact preset values. Start from the spike: Light `mis 2, grain .3, uneven .25, coverage .9, line texture .1`; Zine `5, .55, .45, .88, .3`; Heavy `10, .8, .7, .82, .7`; and the wear table in the spike.
- The ink list and its approximate colours, starting from the spike's 16. Label them as approximate.
- Test split: unit tests for project, link and stand-in; golden tests for `risoFrames`; a smoke check that the page renders and makes no network request after load.

## Open questions for W

1. **Who writes `risoFrames` in Haskell?** `hs/` is H's (decision of 2026-12-03), and H is finishing Impact Frames. The web side does not wait either way, because it starts on the TypeScript stand-in.
2. **(call, unless W objects)** With two tools, an image shared from Android's Share menu opens a small chooser ("Impact Frames" or "Riso") showing the picture. Today it always opens Impact Frames. This touches #37 (home page).
