# Living Tachie, first release: design

Milestone 4, first step. Written 2026-12-24 after a design conversation with H and research on CCFOLIA and similar tools. Scope: section 4 of `docs/mvp-scope.md`. Items marked **(call)** were decided by Claude while writing and are open to change.

**Revised 2026-12-25**, after a second round of research (`docs/research/2026-12-25-tachie-tools.md`) and with the tool built: this text now describes what is there. What changed since the first version: several expressions, swaying hair, a slight lean, halves made by the tool and animated WebP came in; cut-ins moved to a later release; and the facts about CCFOLIA's limits are corrected. The changes are **(call)**s.

## Why

TRPG players on CCFOLIA use a standing portrait (立ち絵) for their character. A portrait that breathes, blinks and moves its mouth looks alive on the board. Making one by hand takes an animation tool and many tries at fitting the file limit.

When this was first written, no tool we knew blinked and talked. Since 2026-12-20 one does (動く立ち絵メーカー, ¥500), and another sways hair (立ち絵ゆらゆらメーカー, ¥980 for the full version). So this release has to be better at what they leave open:

- **The face never stretches.** The head moves as a whole.
- **The portrait stays 720 px tall** in a free room's 1 MB, where a rival's own figures end at 431 px. Measured on our flat-colored demo; painted art will need more.
- **Two drawings are enough** for a soft blink or speech: the tool makes the half closed eyes and the half open mouth from them.
- **It talks in phrases,** with pauses, not for the whole loop.
- **All expressions at once,** sorted by their file names, with one motion and one frame size, so nothing jumps when the label changes.
- **It says what is wrong** with a 差分 (another size, nothing changed, too much changed) and offers a brush to limit it.
- **Free, in the browser,** and the drawings stay on the machine.

## What we found

The full list with sources is in `docs/research/2026-12-25-tachie-tools.md`. What shapes the design:

- **Limits.** Free room: 1 MB, 1280×720. PRO: 5 MB, 2560×1440. Since v1.33.5 CCFOLIA makes a larger file smaller and keeps its frames; a file under the limit is kept as it is. So going over costs sharpness, and by one report patches of the picture, not the animation.
- **Animated WebP** moves in CCFOLIA in two users' tests, though its help does not list it.
- **Labels.** A message that ends with a label switches the portrait, the longest label wins, and the text from `@` on is hidden. The portrait goes on talking until another label is sent.
- **Sizes.** A board square is 24 px; sides in multiples of 12 px avoid blur.
- **An APNG's size** is decided by how many poses it holds. Showing an earlier pose again costs as much as a new one; waiting costs almost nothing.

## Goals

- Open one or more transparent PNGs (also WebP and JPEG; drop, paste, file picker, Android share). The file names say which is the base and which the 差分: 目閉じ, 半目, 口開け, closed, open and the like. Anything can be moved by hand.
- **差分:** eyes closed (needed to blink), mouth open (needed to talk), and halves of both, which are optional. Any number of **expressions**, each with its own drawings.
- **Find the eyes and the mouth** by comparing each 差分 with its base. The artist sees how much changes and can erase what should not.
- **Breathing:** the chest rises and widens a little, the head rides on it a moment later, and the legs stay still. The page guesses the shoulder line; the artist can move it.
- **Lean and sway:** a slight lean from side to side, and hair, ribbons and hems that the artist paints over sway from their roots.
- **Blinking:** irregular, from the seed, sometimes double, closing the loop without a jump.
- **Talking:** phrases of uneven shapes with pauses.
- **Export:** one file per expression at rest and one talking, named as their labels, in a ZIP with a text that says how to add them. APNG, or WebP where the browser can write it.
- **Fit the limit** of a free room, of PRO, or none, and say what was given up.
- Preset links, undo and redo, English and Japanese, as in the other tools. A demo character is open from the start.

## Non-goals (this release)

- Cut-ins. A crowded field, and their size and restart have to be tried in a room. When they come: a loop of about 2 s that starts and ends clear, with a sound as long, not a file that plays once.
- A room ZIP with the character already filled in. It would save registering each 差分, but CCFOLIA does not document the format.
- Other body motions (hop, tremble, float), state variants, a mouth driven by live audio, layered PSD, MP4.

## Anti-goals

- A file that CCFOLIA makes smaller and blurrier.
- A face that stretches when the character breathes.
- A blink on a fixed beat, or a loop whose seam you can see.
- Any name or look taken from Persona.

## Constraints

- Client-side only. The portrait never leaves the machine.
- Same preset and seed, same frames and same files.
- Timeline math in Haskell: the blink, mouth and body values for each frame come from Haskell; shaders only draw them.
- No flashes.
- No new packages.
- Not yet tested in a real CCFOLIA room: we have no account. A free account is needed before the release (see Risks).

## Approaches considered

**How to find the eyes and mouth.** (a) Compare each 差分 with the base and keep what changed, with a brush to fix it. (b) The artist paints masks, as `docs/mvp-scope.md` first said. (c) The artist uploads eyes and mouth as separate parts. Chosen: **(a)**. Artists already draw full-image 差分 for CCFOLIA, so the tool asks for nothing new; the brush covers 差分 that also redraw a strand of hair.

**What to export.** (a) A set of 差分 files to switch by label. (b) One file with everything, where the mouth moves even when the character is quiet. Chosen: **(a)**, because it matches how CCFOLIA switches portraits.

**How to move the body.** (a) Stretch the whole picture. (b) Move the chest and carry the head along, with painted places that sway. (c) A mesh with bones, as Live2D. Chosen: **(b)** **(call)**: (a) is what makes rivals' faces stretch, and (c) asks the artist to rig.

**Fitting the limit.** (a) Automatic, in a fixed order, with a note and manual override. (b) Manual controls with a live size estimate, as Impact Frames' export. (c) Automatic only. Chosen: **(a)**: the artist gets a file that works without knowing what fps or a palette is, and still has a way out.

## Design

### Where it lives

- `web/src/tools/tachie/`: page, drawings, controls, brush, shaders, fit and export. The brush, the encoders and `zip.ts` are shared with the other tools.
- `hs/src/Amoeba/Tachie/`: `Motion.hs`, `Diff.hs`, `Sway.hs`.
- `contract/tachie/`: golden examples. The three calls are described under "Tachie" in `contract/README.md`.

### What Haskell computes

1. **`tachieMotion`**: the frames of a loop: how full the chest is, where the head is, the lean, the sway's place in its cycle, and which eye and mouth drawing shows. Properties: the loop closes; blinks are 2 to 5.2 s apart, also across the seam; a mouth shape never follows itself; the same request gives the same frames.
2. **`diffMask`**: where a 差分 differs, as a mask and as parts with the line each closes on. Specks are dropped. Property: every changed pixel of a part that is kept shows in full.
3. **`swayWeights`**: how freely each painted pixel sways: not at all at its root and beside anything unpainted, most at its tip.

### Drawing

`compose.frag` puts the 差分 over the base through their masks. A half closed eye is the open one pressed towards the lid's line over the closed one, and a half open mouth likewise; fading between two drawings would show both. `warp.frag` then moves the result, from the full drawing to the output in one step so that lines stay sharp. Drawings are read at 1920 px at most, which every WebGL2 GPU takes.

### Fit

The page draws a few frames at each setting and measures them, then writes whole files at the first setting that should fit, and goes on if one turns out too large. Order: fewer in-between poses and fewer colors in turn, and the picture's size last, since a small portrait looks blurred on the board. The limits leave some room: 950 kB and 4.75 MB. All files of a set share the settings.

### Export

- `living-tachie.zip`, for example with `通常.png`, `発言.png`, `笑顔.png`, `笑顔_発言.png` and a text with the labels (`@通常` and so on), or the one file alone.
- Files are written in workers, up to three at a time, with a progress bar and a way to stop.
- WebP is written with the browser's encoder and our own container (`web/src/core/export/webp.ts`). Safari cannot encode it and offers APNG only.

### Project and links

The project holds the controls, for undo and links (`tool: "tachie"`). Drawings and painted places are never in a link.

## Risks

| Risk | What we do |
|---|---|
| CCFOLIA treats a file differently from what we read | Make a free account and try the files in a room before the release: size, 差分 in the message window, labels, WebP |
| Painted portraits with soft shading are heavier than our demo | The fit gives up size when it must. Try 5 real portraits; WebP may be the better default for them |
| 差分 with many small changes give a messy mask | The page warns, and the brush limits them. Try 5 real 差分 sets |
| The motion looks wrong to someone who draws. Its amounts are guesses | Someone who draws watches it and tunes `RISE`, `WIDEN`, `TILT` and `SWAY` in `motion.ts` (and `travel` in `Motion.hs`) |
| Hair over an eye, glasses, or eyes closed as ＞＜ make a poor half | The artist can add a half drawing of their own |

## Done when

The build, typecheck, tests, wasm build and smoke check pass (done), the files load and move in a real CCFOLIA room on the free plan (open), and W has tried the page with their own portraits (open).
