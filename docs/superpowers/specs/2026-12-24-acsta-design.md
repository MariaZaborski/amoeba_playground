# Acsta studio, first release: design

Milestone 3, first step. Written 2026-12-24 after a design conversation with W and a throwaway test that drew the same standee in two ways side by side (a private page on W's claude.ai account, "Teste do acrílico"). Items marked **(call)** were decided by Claude while writing and are open to change.

## Why

Artists want to show a drawing as an acrylic piece, to post it or to open a pre-order, before spending money on production. The first release is judged on the look. Files for the print shop come later. W: "Visual primeiro".

W named two things that make a picture read as real acrylic and not as a PNG with a border: **the glow along the cut edges** and **the light passing through the acrylic** ("o brilho nas bordas e a luz atravessando o acrílico"). Effort goes there first; everything else may be simpler.

## Goals

- Open a still (PNG, WebP, JPEG; drop, paste, file picker, Android share). The finished piece appears at once, with no setup.
- Two pieces: a **standee** with its base, and a **keychain** with a hole and a ring.
- Cut line made from the drawing's alpha: smoothed, one single plate, with an adjustable clear margin.
- Edges that change as the piece turns and pick up the colour of the ink beside them. Light from the piece on the table.
- Drag to turn, a turning loop, and controls for light, thickness, white, margin, base, hole and background.
- Export: the 360° loop as MP4, GIF and PNG frames, and a still PNG. With a transparent background: APNG, frames and PNG.
- Preset links, undo and redo, English text with Japanese keys (still switched off), as in the other tools.

## Non-goals (this release)

- Print-shop files: SVG, PDF, 白版 shrink, one PNG per layer, CMYK, a brush to correct the white. Section 3 of `docs/mvp-scope.md` stays the long-term scope.
- Art printed on the base **(call)**. The base is clear.
- Holographic card, shaker, clips as input, price or ordering.
- Different art on the back **(call)**. The back shows the same drawing mirrored, as in double-sided printing with white between, so a turning piece never shows a blank side.

## Anti-goals

- Edges that look painted on: one flat colour, the same from every angle.
- Changing the artist's colours. At full white and default light, flat areas stay within 12/255 per channel of the source **(call)**.
- Dropping part of the drawing without saying so.
- A test drawing or any mark in an export.

## Constraints

From `CLAUDE.md` and `docs/decisions.md`:

- Client-side only, no AI, no new npm, Cabal or wasm package without asking. This design needs none.
- Geometry lives in Haskell; shaders only draw. `hs/` is H's: Claude writes this part in W's session and H reviews it in the PR, as with `risoFrames` (decision of 2026-12-17) **(call: same arrangement)**.
- Exports of the effect come from the canvas (call of 2026-12-03). The "Haskell, never a shader" rule covers print files, which this release does not make.
- Every sampling offset comes from a fixed sequence, so the same link on the same drawing gives the same frames on the same machine.
- Contract changes update both sides in one PR and are named in its description.

## Approaches considered

| | How | Trade-off |
|---|---|---|
| Three.js (the scope's plan) | Extruded mesh with the library's transmission material. | Turns quickly and takes any shape, which would help the shaker later. The material gives neither the edge glow nor light on the table: both had to be imitated, and the edge came out flat, as if painted. With little white the drawing looked washed out. A new package. |
| **Own renderer for flat plates (chosen by W)** | A WebGL2 shader follows each ray inside the plate, using only the contour. | Edge glow, bent background and light on the table come from one calculation; low white looks like stained glass; no new package. More work, very ragged contours may fail, and speed on phones is unknown. |
| Exact light only at export | Slow path tracing for the final file, a simple preview. | Dropped: the video would differ from what the person saw. |

W chose the own renderer on 2026-12-24 after seeing both. This replaces "Planned stack" in section 3 of the scope: no Three.js and no earcut.

## What we found

- xTool's [Standee and keychain Maker](https://www.atomm.com/creativetools/community/standee-and-keychain-maker) already advertises contour, white, slotted base, hole, 3D preview and SVG/DXF. It is aimed at people who cut at home, and its page mentions no video. The scope's "none makes a 3D acrylic preview or print-shop files" is no longer true; the look and the video are what set this tool apart.
- Print shops differ: one accepts a plain PNG, another asks for an Illustrator file in CMYK. The rules of 3 to 5 shops are still to be collected before the print-file release.

## Design

### Where it lives

- `web/acsta/index.html`, plus an entry in `vite.config.ts`. The tool sits at `/acsta/`.
- `web/src/tools/acsta/`: the page, `Controls.svelte`, `renderer.ts` with its shaders, `project.ts`, `link.ts`, `export.ts`, tests next to each.
- `hs/src/Amoeba/Plate.hs`: the geometry.
- Reused as they are: `core/still.ts`, `core/export/*` (its `formats` list picks what the dialog offers), `core/history.ts`, `core/link.ts`, `core/i18n`, `core/base.css`.
- `linkTool` learns `"acsta"`, and the three tools send each other's links to the right page. The home page and its share chooser list Acsta for stills.

### Geometry in Haskell (contract change)

A new call in `amoeba-core`, next to `risoFrames`. Exact names are settled in the contract PR. All lengths are millimetres, so the later print files use the same outline.

```
cutPlate(request, alpha bytes) -> result + distance field bytes
request: { version: 1, piece: "standee" | "keychain", width, height, mmPerCell, margin,
           hole: { at (0 to 1 along the outline), diameter } | null }
result:  { ok: true, grid, box, drawing, outline: [[x, y], ...], bridges, footWidth | null, hole: { center, diameter } | null }
```

- The page sends the drawing's alpha scaled to 440 cells on its longer side **(call)**. The bytes cross in wasm memory with an alloc/free pair, as `amoeba-export` does.
- Steps: threshold the alpha (10%, so soft shadows stay on the piece); grow by the margin; close narrow gaps; join loose parts; fill inner holes; add the foot or the hole's tab; smooth; signed distance field; outline by marching squares.
- **Loose parts are joined, never dropped (call).** Each part is linked to the nearest one by a clear bridge 5 mm wide. `bridges` says how many, and the page tells the user. The test page removed them, which would lose the artist's work.
- **Standee:** a flat foot under the drawing's lowest part, as wide as that part and never under 25 mm, so a character with legs apart stands on both. The base is centred on it and is wider than it.
- **Keychain:** a round tab outside the drawing with the hole in it. One slider moves it around the outline, so it can never cover the drawing **(call)**. Default: the top. Hole 3 mm, at least 2.5 mm of acrylic around it **(call)**.
- A picture with no transparency becomes a rounded rectangle, with a note that a transparent PNG follows the drawing's shape. A fully transparent picture is refused with a clear message.
- No TypeScript stand-in **(call)**: the wasm build works, and writing this geometry twice costs more than it saves. If the module is missing or fails, the page says so.

Property tests (QuickCheck): the outline is one closed loop that does not cross itself; every drawn cell is inside it; the clear margin is at least the requested one, less one and a half cells (about 0.35 mm at the default size); the hole keeps its minimum rim and never touches the drawing; the same request gives the same bytes. Golden files go in `contract/plate/`.

### Rendering

The test page works and is the reference for the look, not code to paste. For anyone without access to it:

1. The piece is a flat plate: a 2D outline, stored as a distance field, with a thickness. The base is a second plate with an analytic outline. The keychain's ring is a metal torus through the hole.
2. **View pass.** Each camera ray enters a plate through a face or a cut edge, bends (index 1.49), and is followed inside: it steps along the distance field to a cut edge or crosses to a face, reflects when the angle is too shallow, leaves otherwise. Up to 12 steps. Corners are rounded by 0.45 mm by tilting the normal.
3. **Ink** sits on the back face. White opacity decides how much light it stops, from 12% with no white to all of it. With little white and the lamp behind, the ink glows in its own colour.
4. **Edge scatter.** A cut edge returns 30% of the light as a soft glow, strongest on the side away from the lamp and tinted by the ink nearby. Set by eye: pure physics gave broken dashes in place of a line.
5. **Table light,** a 512² map. One pass casts straight shadows, tinted by the ink. A second sends about 78,000 light points at the cut edges, follows them through the plates and adds them where they land. At physical strength this light is almost invisible, so it is multiplied; the user has a control, and 10× is the default **(call: W has not picked a value yet)**.
6. The view adds samples while nothing moves, up to 48, and becomes clean. While turning it draws 2 samples per frame, and drops its resolution (never below half) when frames take longer than 33 ms **(call)**.
7. Colours pass through a neutral tone curve (Khronos PBR Neutral), which leaves the drawing's colours alone.

The page checks for WebGL2 and half-float render targets first, and explains when they are missing. It recovers from a lost GPU context as the riso page does.

### Scene

A cutting mat with a 1 cm grid, whose lines show the acrylic bending what is behind it. Backgrounds: the mat (default), a plain colour of the user's choice, or transparent. A plain colour keeps the shadow and the light; transparent has neither, and clear acrylic exports as partly transparent pixels **(call)**. The keychain hangs in the same scene from its ring, just above the table **(call)**.

### Controls

| Group | Controls | Default |
|---|---|---|
| Piece | Standee or keychain; size 50 to 150 mm (the drawing's longer side); thickness 2 to 10 mm; margin 1 to 6 mm | Standee, 100, 4, 2.8 |
| Base (standee) | Oval, rectangle, rounded rectangle; its size follows the piece | Oval |
| Hole (keychain) | Position around the outline; diameter 2 to 6 mm | Top, 3 |
| Print | White opacity | 100% |
| Light | Direction, strength, light on the table | Behind left, 100%, 10× |
| Background | Mat, colour, transparent | Mat |

The layout is the riso page's: a large preview, controls in a column on the right, a bar under the preview (turn, open, export), stacked on narrow screens. Buttons and sliders follow the decisions of 2026-12-11. Turning starts on, and off under `prefers-reduced-motion`.

### Export

- The loop is one full turn in 6 s, starting from the angle on screen, and closes exactly **(call)**. MP4 at 30 fps, GIF and APNG at 15 fps **(call)**.
- Frame shape: square, 4:5 or 9:16; square by default, 1080 px on the short side **(call)**. The preview shows the chosen shape.
- Every exported frame gets 24 samples and the still PNG 64 **(call)**, so exports are cleaner than the turning preview. Progress and cancel as in the other tools.
- Mat or colour: MP4, GIF, frames, PNG. Transparent: APNG, frames, PNG; MP4 has no transparency and GIF has no partial transparency.

### Project and links

The project is a plain object with the controls above plus the view angle, saved as JSON for undo (100 steps) and links (`tool: "acsta"`). The page validates it, and a bad field keeps its default. `cutPlate` validates its own request. The drawing is never in a link.

## Risks

| Risk | What we do |
|---|---|
| Too slow on phones. Not measured: the test ran only on a software renderer. | Measure on a real mid-range Android before building the controls. Target: 24 fps while turning, at reduced resolution. If it misses, cut ray steps and light points first, then show a still that turns only by drag. |
| Haskell geometry slow in wasm when a slider moves | Target 300 ms per change. The preview keeps the last piece until the new one arrives. If it misses, use a coarser grid while dragging. |
| Ragged contours (hair, thin lines) break rays | Margin and gap closing already round them. Try 5 real drawings, including thin hair, before the release. |

## Left to the builder

- Shader structure, uniforms, exact step counts and how the resolution adapts.
- Array representation in Haskell, with the packages already in `amoeba.cabal`.
- Scene details: ring size and metal, base proportions, camera, room lights. Start from the values above.
- Test split. At least: property and golden tests for `cutPlate`; unit tests for project, link and export timing; a smoke check that a piece renders, colours stay within the limit, the loop's exports have the right format, and nothing is sent after load.

## Done when

The build, typecheck, tests, wasm build and smoke check pass, and W has looked at the page with their own drawings on a computer and on a phone.
