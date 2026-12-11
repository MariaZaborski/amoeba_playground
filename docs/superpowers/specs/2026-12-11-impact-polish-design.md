# Impact Frames polish: design

Date: 2026-12-11. Asked for after the light and shadow frames shipped (MariaZaborski/amoeba_playground#42).
The undo/redo design was approved, with a request for the rest to be built without further questions, to be reviewed by both
afterwards. Calls marked **(call)** were made by Claude and are open to that review.

## Why

The tool works; these make it pleasant to use on real clips: undo, longer clips, a video-editor layout, holds,
adjustable shake, more export formats with control over them, and a manga look for the bars.

## Order (one commit series per item, same branch)

1 undo/redo → 3+6 layout and bars → 2 longer clips → 4+7 holds and shake → 5 export.

## 1. Undo / redo (approved)

- Undoable: adding, removing or moving an impact; preset, slider and look changes (one drag is one step); mask
  source and settings; each brush stroke.
- Not undoable: scrubbing, playing, showing the mask overlay, opening a file. Opening a file clears the history.
- The project (impacts, intense, mask settings) is small and is stored whole per step. A stroke stores the
  rectangle of the paint layer it changed, before and after.
- 100 steps. Ctrl+Z undoes, Ctrl+Shift+Z and Ctrl+Y redo; ignored while focus is in a text field. Buttons above
  the preview, disabled when there is nothing to undo or redo.

## 3 + 6. Video-editor layout, buttons, manga bars (call)

- Layout: a top bar (open another file, undo, redo), the preview large in the center, a transport bar right
  under it (play/pause, previous/next frame, frame counter and time), the timeline across the full width under
  that (ruler ticks, flash marks, impact pins, hold marks), the settings panel on the right. On narrow screens
  the panel goes under the timeline.
- Every action is a real button: a 1.5px black outline, flat white fill, black fill with white text when
  pressed or hovered. No action looks like a text link.
- Bars (sliders, timeline, progress): the track is a thin black outline with fine diagonal hatching; the filled
  part is solid black (pure CSS, the same in every browser); the thumb is a small black square with a white
  border. Empty panels keep their screentone dots. All CSS,
  no images, black and white only. Nothing animated.

## 2. Longer clips (call)

- Clips up to 60 s and up to 500 MB as a file; past 60 s the existing trim step picks the stretch. Still scaled
  to 1080p. This replaces the 2026-12-03 "10 s" decision (logged).
- The per-frame mask cache keeps the most recently used 240 frames.
- The PNG ZIP shows its estimated size before export and refuses past 2 GB, asking for a shorter export.

## 4 + 7. Holds and shake (contract change, both sides)

- A hold repeats one source frame for a while; the output video gets longer. Up to 3 holds per clip, each up to
  1 s; not for stills (a still's loop has nothing to hold). **(call)**
- During a hold the effects keep running on the frozen picture (shake, lines, smear move on), so impacts are
  evaluated on the output timeline. **(call)**
- Sound pauses during a hold and continues afterwards (asked for). The packets before a hold are copied untouched,
  silence of the hold's length is inserted in the same codec, and the packets after are copied shifted. If the
  browser cannot encode that codec, the audio after the first hold is shifted with a gap instead. **(call)**
- Shake per impact: strength 0..2 (1 = the preset), duration 0..1 (share of the impact's span), axis
  both / horizontal / vertical, and rate (a new position every 1..4 frames). Absent means the preset as is.
- Contract: request gains optional `holds: [{ "at": µs, "durationUs": µs }]` and per impact an optional `shake`
  object; each result frame gains `source` (index into `frameTimes`) and `timeUs` (output time). The Haskell
  timeline computes the output frame list; the TypeScript stand-in mirrors it; golden examples added.

## 5. Export (call)

- An Export dialog: format MP4, GIF, APNG or PNG frames (ZIP), and a hidden "Advanced" part holding today's
  defaults:
  - MP4: sound on/off (clips with sound), codec H.264 / VP9 / AV1 (only those the browser can encode), quality
    low / medium / high / very high.
  - GIF: colors 2..256 (default 256), dithering on/off, size 100 / 50 / 25 %.
  - APNG: lossless (default) or reduced to 2..256 colors, size 100 / 50 / 25 %.
  - Every format: an estimated file size, updated as options change (MP4 from bitrate and length plus the
    sound's real size; GIF, APNG and ZIP from encoding a few sample frames).
- GIF, APNG and color reduction are Haskell, in a separate wasm module (`amoeba-export`) loaded only when the
  user exports one of them. Deflate for APNG is written in Haskell (no new package). Frames come from the
  preview canvas as RGBA, like the MP4 and ZIP today.
- GIF and APNG default to 50 % size for clips over 720p, since both get large fast.

## Not doing

A free timeline, audio editing beyond the hold silence, PSD import, animated WebP (Tachie milestone).
