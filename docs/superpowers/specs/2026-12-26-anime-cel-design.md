# Anime Cel, first release: design

Milestone 5. Written 2026-12-26 by Claude, asked to go from the research straight to an implementation. So every choice below is a **call by Claude**, open to change. Scope: section 5 of `docs/mvp-scope.md`. Research: `docs/research/2026-12-25-anime-cel.md`, quoted as "R" with its section number.

## Why

Artists like the look of anime made on cels, and filters for it get the time wrong: they shake everything and flicker dust on every frame. The research found that the look is a stack of stages, each with its own marks and its own time. No tool found keeps cel, background and film apart (R 8.3). That is what this one does.

## Goals

- Open a character as one transparent PNG, or several drawings of the same size, sorted by name, which play held for 2 or 3 frames.
- A background: a painted sky, a flat color, or the artist's own picture.
- Three layers of time (R 9.1):
  - **the whole cut:** the background and its dirt;
  - **each drawing:** the cel's shadow, dust, scratches and small shift. A drawing that comes back in the loop brings the same ones;
  - **each frame:** grain, dirt on the film, weave.
- Presets named by medium: TV on 16 mm, Film on 35 mm, Old broadcast, Remaster. A fifth, Exaggerated, goes past the real amounts on purpose.
- Sliders in the units of the research, with a note where the real amount is small.
- MP4, GIF, animated WebP, PNG frames and a PNG of one frame. Preset links, undo and redo, English and Japanese.

## Non-goals (this release)

- VHS and analog TV: color fringes, scan lines, tape smear. The page points to ntsc-rs.
- Transmitted light (透過光) on a chosen part. Added on 2026-12-27; see the end.
- Several cel layers, clips, PSD.
- Snapping colors to the Taiyo paints, and shadow steps by the paint table. They change the artist's colors, and the table needs a credit (R 9.5).
- Brightness flicker (セルパカ). Leaving it out keeps the tool clear of the flash limit.

## Anti-goals

- Dust that flickers every frame, a picture that shakes, a held cel that drifts, color that is always faded, sharp lines under strong grain (R 1).

## Approaches considered

| | How | Trade-off |
|---|---|---|
| **A (chosen)** | Haskell says what happens in every frame (drawing, shift, weave, marks, seeds). The page draws in stages: background, stand, softening, film. | The three layers of time are separate all the way, and the slow stages are drawn only when a drawing changes. |
| B | One shader that does everything from a few seeds | Shorter, but dirt cannot belong to a layer without timeline math in the shader, which rule 4 forbids. |
| C | Compute the pixels in Haskell too | Exact, but too slow for a preview; nothing here is a print file. |

There is no TypeScript stand-in, as with `cutPlate` and Living Tachie. Without the wasm module the page says so.

## Design

### Haskell: `celFrames`

`hs/src/Amoeba/Cel.hs`, described under "Cel" in `contract/README.md`. In: seed, number of drawings, hold, least length, and an amount for each kind of mark. Out: each drawing's shift and marks, the background's marks, and for each frame at 24 fps its drawing, weave, grain seed and film dirt.

Properties: the loop holds whole rounds of the drawings; weave has exactly the asked RMS, no net drift, and closes; one drawing alone never shifts; raising an amount never takes a mark away; the same request gives the same frames.

### Drawing (`web/src/tools/cel/`)

Lengths are reference pixels, for a picture 1440 px on its longer side.

1. **Backdrop**, once per change: the painted sky, the color or the picture, then its dirt.
2. **Stand**, once per drawing: the shadow, from a lamp on each side, on the backdrop; the cel over it; dust and scratches over the whole sheet, since the sheet is larger than the figure.
3. **Softening**, once per drawing: a blur, and a wide blur of the bright parts for halation.
4. **Film**, every frame: weave, film curve, grain, faded transfer color. Then the film's own dirt, which does not weave.

With every amount at 0 the picture comes out as it went in.

### Frame

The picture's shape is the drawing's own, 4:3, 16:9 or square. In the last three the artist can size the cel and drag it. The longer side is 1440 px for 4:3 (the size of the measurements), 1920 for 16:9, 1080 for a square, and for the drawing's own shape its own size within 1080 to 1920.

### Export

MP4 first. A GIF leaves the grain out, since grain made one about 90 times larger (R 5.4), and it takes one frame per drawing change, or 12 per second for a single drawing. WebP uses the same frames, with grain. All come from the preview canvas.

### Project and links

Drawings and an own background stay on the page. Links hold settings only, with `tool: "cel"`.

## Risks

| Risk | What we do |
|---|---|
| The real amounts are hardly visible on a phone | The Exaggerated preset, and sliders well past the real amount |
| The generated sky looks computed | It is a start; the artist's own background is one click away. Someone who paints should judge it |
| Values come from American films of the 1940s (R 10) | They are defaults, not claims. The page names a medium, never a show |

## Done when

The build, typecheck, tests, wasm build and smoke test pass, and W has judged the look with their own drawings (open).

## Added 2026-12-27: transmitted light

A part of the drawing shines, as it did when crews masked everything in black, lit a hole from below and exposed the same film again (R 4.5). Every choice here is again a call by Claude.

- **Which part.** A color, picked with a press on the drawing. It counts in all the drawings, so a movement needs one press. Where the same color must also stay dark, the artist paints that drawing by hand, starting from what the color gave. The other way considered, a second set of files as masks, asks for work outside the page. Per-drawing painting alone would mean painting up to 24 times.
- **The light.** The part is black in the first exposure, and the light is added to the film as light, with a response that levels off. So the middle goes pale without turning flat white, and keeps its grain; the glow keeps the gel's color. It has a narrow and a wide glow, both under the film's curve and grain. One light, one gel color.
- **Flashes.** A light that comes and goes with the drawings can flash. The page gives `celFrames` the lit share of the picture in each drawing, and it counts the flashes in the busiest second. Above 3 (WCAG 2.3.1) the light stays off, in the preview and in every file, and the page says how to fix it. There is no way around it. A change under 1% of the picture is a glint and does not count; WCAG's own area is about 2.8% of a screen, and the glow reaches past the part.
- **Not in it:** several lights, light that travels along a path, flares, light from outside the picture (入射光).

Paint, like the drawings, is never in a link and is not part of undo. The amounts are by eye, for someone who paints to judge.
