# Living Tachie, first release: design

Milestone 4, first step. Written 2026-12-24 after a design conversation with H and research on CCFOLIA and similar tools. Scope: section 4 of `docs/mvp-scope.md`. Items marked **(call)** were decided by Claude while writing and are open to change.

## Why

TRPG players on CCFOLIA use a standing portrait (立ち絵) for their character. A portrait that breathes, blinks and moves its mouth looks alive on the board. Making one by hand takes an animation tool and many tries at fitting the CCFOLIA file limit. The tool we found closest, うごく立ち絵メーカー (¥500, booth 9099140, November 2026), moves one image (breathing, sway, tremble and so on) but does not blink or talk. Blinking and talking from the artist's own 差分, inside the size limit, is what this release adds.

## What we found

- **CCFOLIA limits.** Free plan: 1 MB per image, 1280×720. PRO: 5 MB, 2560×1440. A file over the limit is recompressed by the server, and an APNG loses its animation. An APNG under the limit is kept as uploaded.
- **Animated WebP** animates in CCFOLIA according to two user write-ups, while one cut-in guide says WebP is refused. Not settled.
- **差分 in CCFOLIA** are added under 立ち絵・差分, each with a label. A chat message that ends with the label switches to it (`@label` hides the text). CCFOLIA has no automatic "talking" state and no blinking of its own.
- **Cut-in.** Started by its title at the end of a chat message. It stays until its sound ends, or until someone clicks outside when it has no sound. Its size and position on screen are not documented. Sold cut-ins are often 500×500.
- **Sizes.** A board square is 24 px; sides in multiples of 12 or 24 px avoid blur. CCFOLIA's help warns that a portrait much taller than wide gets its top cut off in the message window.
- **Blink timing** (animators' notes): open, closed, half, open, at about 10 fps, with the eyes open 2 to 3.5 s between blinks and an occasional quick double blink.
- **Our APNG encoder** already stores only the rectangle that changed since the previous frame (`hs/src/Amoeba/Export/Encoder.hs`). Blinks and mouth flaps are small rectangles. Breathing moves most of the body, so it decides the file size.

## Goals

- Open a transparent PNG (also JPEG and WebP; drop, paste, file picker, Android share) as the **base portrait**.
- Add the artist's **差分**: eyes closed (needed to blink) and mouth open (needed to talk). Eyes half closed and mouth half open are optional; with them, blinks and speech are smoother. Every 差分 has the base's size, or the page says so.
- **Find the eyes and mouth automatically** by comparing each 差分 with the base. The artist sees the result and fixes it with a brush when the 差分 has other changes.
- **Breathing:** the body below a shoulder line stretches slightly up and down on a sine; the head above it rides along without deforming. The page guesses the line; the artist can drag it. One intensity control.
- **Blinking:** irregular, seeded from the preset, closing the loop without a jump.
- **Talking:** mouth shapes change every 0.1 to 0.15 s in a seeded order that never shows the same shape twice in a row.
- **Export a set of 差分**, named to become CCFOLIA labels: `通常.png` (breathes and blinks) and `発言.png` (breathes, blinks and talks), both APNG.
- **Fit the limit automatically.** The artist picks free (1 MB, at most 720 px tall) or "I have CCFOLIA PRO" (5 MB, 1440 px). The tool lowers colours first, then fps, then size until the file fits, says what it gave up ("128 colours, 10 fps"), and lets the artist change it by hand. Sides are rounded to multiples of 12 px.
- **Cut-in, last step of the plan:** a highlight band with action lines and the character sliding in, about 2 s, played once. It comes with a silent WAV of the same length, so it leaves the screen on its own; the artist can swap in a sound effect of their own.
- Preset links, undo and redo, English text with Japanese keys, as in the other tools.

## Non-goals (this release)

- Animated WebP. It needs libwebp in wasm, a new dependency. Added later if APNG does not fit 1 MB well.
- Body motions other than breathing (sway, tremble, float).
- State variants (angry, sad); 立ち絵よろず変換 already does them.
- A mouth driven by live audio.
- Separate part files (eyes and mouth as their own PNGs) and layered PSD.
- MP4 for promotion. Comes after the CCFOLIA outputs work.

## Anti-goals

- A file that CCFOLIA recompresses: losing the animation is the worst outcome, worse than fewer colours.
- A face that stretches when the character breathes.
- A blink on a fixed beat, or a loop whose seam you can see.
- Any name or look taken from Persona.

## Constraints

- Client-side only. The portrait never leaves the machine.
- Same preset and seed, same frames and same files.
- Timeline math in Haskell: the blink, mouth and breathing values for each frame come from Haskell; shaders only draw them.
- No flashes in the tachie loops. The cut-in follows the 3 flashes per second rule.
- Not yet tested in a real CCFOLIA room: we have no account. A free account is needed before the release (see Risks).

## Approaches considered

**How to find the eyes and mouth.** (a) Compare each 差分 with the base and keep what changed, with a brush to fix it. (b) The artist paints masks, as `docs/mvp-scope.md` first said. (c) The artist uploads eyes and mouth as separate parts. Chosen: **(a)**. Artists already draw full-image 差分 for CCFOLIA, so the tool asks for nothing new; the brush covers 差分 that also redraw a strand of hair.

**What to export.** (a) A set of 差分 files to switch by label. (b) One file with everything, where the mouth moves even when the character is quiet. Chosen: **(a)**, because it matches how CCFOLIA switches portraits.

**Fitting the limit.** (a) Automatic, in a fixed order, with a note and manual override. (b) Manual controls with a live size estimate, as Impact Frames' export. (c) Automatic only. Chosen: **(a)**: the artist gets a file that works without knowing what fps or a palette is, and still has a way out.

## Design

### Where it lives

- `web/src/tools/tachie/`: page, controls, brush, breathing shader, export. Reuses the frame source, recorder, export dialog pieces, `zip.ts` and Impact Frames' brush (`web/src/tools/impact/mask.ts`, `paint.ts`).
- `hs/src/Amoeba/Tachie/`: 差分 comparison, schedules, fit search.
- `contract/tachie/`: request and result types with golden examples, as `contract/riso/`.

### What Haskell computes (contract change)

1. **`diffMask`**: base and one 差分 as RGBA bytes in; a mask and its bounding box out. A pixel counts as changed when its colour or alpha differs by more than a small threshold **(call: about 8 of 255 per channel)**. Isolated specks (compression noise) are dropped, and the edge is softened by 1 to 2 px so the 差分 blends in. Property: every pixel that differs by more than the threshold, outside dropped specks, is inside the mask.
2. **`tachieTimeline`**: loop length, fps, seed, breathing intensity and shoulder line, and which drawings exist; one entry per frame out, with the breathing phase (a stretch amount), which eye drawing (open, half, closed) and which mouth drawing (closed, half, open; 発言 only). Properties:
   - The loop closes: frame after the last equals the first.
   - Gaps between blinks stay within bounds (**call:** 2 to 5 s, with a double blink at most once per loop).
   - The mouth never shows the same drawing on two shape changes in a row.
   - The same request gives the same frames.
3. **Fit to limit**: given the frames' size and the limit, the export tries settings in the fixed order (colours, then fps, then scale) with the existing encoder, and stops at the first file that fits. Property: the chosen file is never over the limit. Where the search runs (one call in the export module, or a loop on the page calling the encoder) is left to the builder.

Changing the contract touches both sides in the same PR, as usual.

### Rendering

The page draws each frame on the GPU from the base, the 差分 cut by their masks, and the timeline entry: the 差分 for the current eye and mouth drawings over the base, then the breathing stretch below the shoulder line, anchored at the feet. The downloaded APNG is encoded in Haskell from these frames, as Impact Frames' exports are.

### Export

- A ZIP with `通常.png` and `発言.png`, or each file alone. A short note says how to add them in CCFOLIA (立ち絵・差分, with these labels).
- Cut-in: `カットイン.png` plus `カットイン.wav` (silence, 8 kHz mono, written by the page without a library).
- The result line shows size and what was given up, for example "980 KB · 128 colours · 10 fps".

### Project and links

The project holds the controls (shoulder line, intensity, loop length, seed, limit) and the brush fixes, saved as JSON for undo and links (`tool: "tachie"`). Images are never in a link.

## Risks

| Risk | What we do |
|---|---|
| Breathing makes the file too big for 1 MB. Rough guess: 400×720 at 12 fps over 6 s is 72 frames; at 20 to 40 KB per frame of body it does not fit. | **First step of the plan:** encode test APNGs from real portraits and measure. Then set the default fps and loop length, and decide whether breathing uses fewer distinct poses repeated through the loop. |
| CCFOLIA treats a file differently from what we read (size, animation, cut-in placement) | Make a free CCFOLIA account and test the outputs in a room before the release. The cut-in canvas size is decided after that test. |
| 差分 with many small changes give a messy mask | Try 5 real 差分 sets; the brush fix is part of the first release, not an extra. |

## Left to the builder

- Shader structure and uniforms.
- Exact thresholds, speck size and edge softening for `diffMask`, within the properties above.
- Default loop length and fps, after the measurement.
- Test split. At least: property and golden tests for `diffMask` and `tachieTimeline`; a test that fit-to-limit never returns a file over the limit; unit tests for project and links; a smoke check that the two files download with the right names and nothing is sent after load.

## Work split

- **H (hs/):** `diffMask`, `tachieTimeline`, the fit search and any encoder change it needs.
- **W (web/):** page, 差分 upload, shoulder line, brush fix, breathing shader, export screen, cut-in drawing.

## Done when

The build, typecheck, tests, wasm build and smoke check pass, both files load and animate in a real CCFOLIA room on the free plan, and W has tried the page with their own portraits.
