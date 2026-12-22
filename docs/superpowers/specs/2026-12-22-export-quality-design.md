# Clearer MP4 quality and a lossless video export

Approved by A on 2026-12-22, in conversation. Impact Frames only; Manga / Riso shares the dialog and gets the
clearer wording, nothing else.

## Why

A 5 MB clip came out as a 12 MB MP4 at "Very high", and nothing said whether "Very high" is lossless. Artists who
take a clip back to their editor want no loss at all; artists who post want a file about as big as the one they had.

## What was measured (Chromium 159, Linux, 1080p24 test clips of 4 s)

- "Very high" is a fixed 12 Mbps for 1080p H.264, whatever goes in. On a grainy clip, going from High to Very high
  doubled the file (3.1 to 6.0 MB) for 1 dB of PSNR.
- WebCodecs has no encoder speed presets. `latencyMode: 'quality'` is already the default and changes nothing for
  H.264. Constant quality (`bitrateMode: 'quantizer'`) is refused for H.264, accepted for VP9 and AV1.
- With x264, slower presets shrink the file only at constant quality (CRF 20: 7.4 MB veryfast, 5.5 MB slower). At a
  fixed bitrate they do not.
- VP9 with quantizer 0 and 4:4:4 is still off by up to 2 levels per channel, so it is not lossless.
- H.264 is accepted at 100 Mbps and refused at 300 Mbps.

## What changes

1. **MP4 quality "Like the original"**: the clip's own video bitrate, corrected for codec and for scaling on import,
   at most 100 Mbps. It is the default for clips; stills and GIFs have no such bitrate and keep High.
2. **MP4 quality menu**: each choice shows its size ("up to about 6.0 MB": flat art often ends up smaller), and a
   line says that no MP4 setting is lossless.
3. **Lossless video (MOV)**: full size, every frame a PNG, the clip's sound copied untouched, holds included. The
   estimate shows before the download; past 2 GB it is refused, like the PNG frames.
4. **APNG**: when it is lossless but scaled down, the dialog says it is not an exact copy.

Not in scope: x264 or FFmpeg in WebAssembly, constant quality for VP9 and AV1, a MOV for Manga / Riso.

## Approaches for the lossless file

- **PNG frames in a MOV (chosen).** Exact in RGB, needs no WebCodecs, FFmpeg-based editors such as Kdenlive read it.
  Files are big (20 MB for 4 s of flat colour, 210 MB with grain).
- **VP9 at quantizer 0.** Half the size, but not exact.
- **Point people at the PNG ZIP and APNG.** No work, but neither carries sound.

The MOV is written by Mediabunny, which has no PNG codec: the frames go in as a ProRes track (whose description in
the file has no codec-specific part) and the four-letter codec name is then changed to `png `. A test reads the file's
index back, so a Mediabunny update that breaks this fails the tests.
