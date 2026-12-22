# Export quality Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** MP4 exports about as big as the clip that went in, and a lossless MOV with sound.

**Architecture:** The clip reports its own video bitrate; `videoBitrate` turns it into a target for the chosen codec. A new `mov.ts` writes PNG frames through Mediabunny's MOV writer into Blobs and renames the codec. Sound copying moves out of `mp4.ts` so both use it.

**Tech Stack:** TypeScript, Svelte 5, Mediabunny 1.66.5 (already installed), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-22-export-quality-design.md`

## Global Constraints

- No new dependency. No network use. English and Japanese catalogs keep the same keys.
- "Like the original" is capped at 100 Mbps; the MOV at `MAX_ZIP_BYTES` (2 GB).
- Do not edit `web/src/tools/riso/` (open PR #55 changes it).

## Review Focus

- A clip trimmed from a longer file: only the kept stretch counts for the bitrate.
- An HEVC, VP9 or AV1 clip exported as H.264: the target rises, or the picture gets visibly worse.
- A 23.976 fps clip: MOV frame times are not rounded to 24 fps.
- A second file opened after a clip: a still must not keep "Like the original".
- Frames that grow past 2 GB after a small first frame: refused, not a crashed tab.

### Task 1: Bitrate like the original

**Files:** `web/src/core/export/mp4.ts`, `estimate.ts`, `web/src/core/clip.ts` and their tests.

**Produces:** `SourceVideo { codec: string; bitrate: number; width: number; height: number }`; `Mp4Quality` gains `'source'`; `videoBitrate(codec, width, height, quality, source?: SourceVideo | null)`; `keptBitrate(packets: { timestamp: number; byteLength: number }[], first: number, durationUs: number): number`; `Clip.sourceVideo: SourceVideo | null`; `defaultSettings(width, height, source?)`; `mp4Bytes({ …, source? })`.

- [ ] Tests: same codec and size gives the same bitrate; HEVC to H.264 divides by 0.6; 4K to 1080p scales down; capped at 100 Mbps; `'source'` without a source equals `'high'`; `keptBitrate` counts only the kept stretch; defaults pick `'source'` only with a source.
- [ ] Run, see them fail; implement; run, see them pass; commit.

### Task 2: Lossless MOV

**Files:** create `web/src/core/export/mov.ts`, `sound.ts`, `mov.test.ts`; modify `mp4.ts`, `frames.ts` (export `canvasToPng`).

**Produces:** `copySound(mb, output, audio, gaps): { until(seconds: number): Promise<void>; dropped: boolean }`; `exportMov(options: Omit<ExportOptions, 'codec' | 'quality' | 'source'>): Promise<ExportResult>`; `renameCodec(file: Blob, from: string, to: string): Promise<Blob>`.

- [ ] Tests: the file holds a `png ` sample entry and every PNG byte for byte; 23.976 fps frame times survive within 0.1 ms; aborted gives `cancelled`; a first frame or a running total past the limit gives `tooLarge`; no `VideoEncoder` needed.
- [ ] Run, see them fail; implement; run, see them pass; commit.

### Task 3: The dialog

**Files:** `ExportDialog.svelte`, `estimate.ts`, `Impact.svelte`, `en.json`, `ja.json`, `web/scripts/smoke.mjs`, `docs/mvp-scope.md`, `docs/decisions.md`.

- [ ] Smoke check first: the MOV downloads and starts with `ftypqt`. Then the format, the sizes beside each quality, the notes and the wiring.
- [ ] `pnpm -C web check`, `test`, `build`, `smoke`; decode an exported MOV and MP4 with ffmpeg; look at the dialog; commit and push.
