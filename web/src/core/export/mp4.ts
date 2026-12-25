// MP4 export of a rendered frame sequence, through WebCodecs (via Mediabunny, loaded on first use). A clip's own
// sound can be carried over untouched: its packets are copied, never decoded or re-encoded.
import type { AudioCodec, EncodedPacket } from 'mediabunny';
import type { AudioGap } from './audioGaps';
import { copySound } from './sound';

export type ExportResult =
  | { ok: true; blob: Blob; audioDropped?: boolean }
  | { ok: false; reason: 'unsupported' | 'failed' | 'cancelled' | 'tooLarge'; detail?: string };

/** Encoded sound to copy into the file, with timestamps already relative to the first frame. */
export interface AudioCopy {
  codec: AudioCodec;
  decoderConfig: AudioDecoderConfig;
  packets: () => AsyncIterable<EncodedPacket>;
}

export type VideoCodecChoice = 'avc' | 'vp9' | 'av1';
/** 'source' is "like the original": about the bitrate the clip came with. */
export type Mp4Quality = 'source' | 'low' | 'medium' | 'high' | 'very-high';

/** The picture part of the clip an export is made from: its codec, average bits per second and own size. */
export interface SourceVideo {
  codec: string;
  bitrate: number;
  width: number;
  height: number;
}

export const VIDEO_CODECS: VideoCodecChoice[] = ['avc', 'vp9', 'av1'];
export const MP4_QUALITIES: Mp4Quality[] = ['low', 'medium', 'high', 'very-high'];

/** H.264 encoders refuse a few hundred Mbps at 1080p; 100 Mbps is far past any visible gain. */
const MAX_BITRATE = 100_000_000;

/** Bits each codec needs for the same picture, next to H.264 (Mediabunny's figures). */
const EFFICIENCY: Record<string, number> = { avc: 1, hevc: 0.6, vp9: 0.6, av1: 0.4, vp8: 1.2 };

/**
 * Video bitrate in bits per second: Mediabunny's own formula (3 Mbps for 1080p H.264, scaled by pixel count and
 * codec efficiency) with the factors its quality constants used. An explicit bitrate keeps the size estimate honest.
 * 'source' starts from the clip's own bitrate instead, scaled the same way; without a clip it is High.
 */
export function videoBitrate(codec: VideoCodecChoice, width: number, height: number, quality: Mp4Quality, source?: SourceVideo | null): number {
  if (quality === 'source' && source) {
    const scale = Math.pow((width * height) / (source.width * source.height), 0.95);
    return Math.min(MAX_BITRATE, Math.ceil((source.bitrate * scale * EFFICIENCY[codec]) / (EFFICIENCY[source.codec] ?? 1) / 1000) * 1000);
  }
  const factor = { source: 2, low: 0.6, medium: 1, high: 2, 'very-high': 4 }[quality];
  const base = 3_000_000 * Math.pow((width * height) / (1920 * 1080), 0.95);
  return Math.ceil((base * EFFICIENCY[codec] * factor) / 1000) * 1000;
}

/** The codecs this browser can encode at this size, in the order offered. */
export async function encodableCodecs(width: number, height: number): Promise<VideoCodecChoice[]> {
  if (typeof VideoEncoder === 'undefined') return [];
  try {
    const mb = await import('mediabunny');
    const ok = await Promise.all(VIDEO_CODECS.map((codec) => mb.canEncodeVideo(codec, { width, height }).catch(() => false)));
    return VIDEO_CODECS.filter((_, i) => ok[i]);
  } catch {
    return [];
  }
}

export interface ExportOptions {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  frameCount: number;
  frameTimes: number[]; // microseconds
  durationUs: number;
  /** Draws frame `index` onto the canvas. */
  draw: (index: number) => void | Promise<void>;
  audio?: AudioCopy | null;
  codec?: VideoCodecChoice;
  quality?: Mp4Quality;
  /** The clip the export is made from, for the 'source' quality. */
  source?: SourceVideo | null;
  /** Where the sound stops for a held frame, in clip time. */
  audioGaps?: AudioGap[];
  onProgress?: (done: number, total: number, bytes?: number) => void;
  signal?: AbortSignal;
}

/** How long each frame is shown: until the next frame, the last one until the end of the loop. */
export function frameDurationsUs(frameTimes: number[], durationUs: number): number[] {
  return frameTimes.map((t, i) => (i + 1 < frameTimes.length ? frameTimes[i + 1] : durationUs) - t);
}

export async function exportMp4(options: ExportOptions): Promise<ExportResult> {
  const { canvas, frameCount, frameTimes, durationUs, draw, audio, audioGaps = [], codec = 'avc', quality = 'high', source: original, onProgress, signal } = options;
  if (typeof VideoEncoder === 'undefined') return { ok: false, reason: 'unsupported' };
  if (signal?.aborted) return { ok: false, reason: 'cancelled' };

  try {
    const mb = await import('mediabunny');
    if (!(await mb.canEncodeVideo(codec, { width: canvas.width, height: canvas.height }))) return { ok: false, reason: 'unsupported' };

    const output = new mb.Output({ format: new mb.Mp4OutputFormat(), target: new mb.BufferTarget() });
    const source = new mb.CanvasSource(canvas, {
      codec,
      bitrate: videoBitrate(codec, canvas.width, canvas.height, quality, original),
      // The encoder needs the frame rate to share out its bits. It must not go on the track: Mediabunny rounds
      // every frame time to a track's frame rate, which moves the frames of 23.976 fps and variable-rate clips.
      onEncoderConfig: (config) => (config.framerate = frameCount / (durationUs / 1_000_000)),
    });
    output.addVideoTrack(source);
    const sound = copySound(mb, output, audio, audioGaps);
    await output.start();

    const durations = frameDurationsUs(frameTimes, durationUs);
    for (let i = 0; i < frameCount; i++) {
      if (signal?.aborted) {
        await output.cancel();
        return { ok: false, reason: 'cancelled' };
      }
      await draw(i);
      await sound.until((frameTimes[i] + durations[i]) / 1_000_000);
      await source.add(frameTimes[i] / 1_000_000, durations[i] / 1_000_000);
      onProgress?.(i + 1, frameCount);
    }
    await sound.until(durationUs / 1_000_000);
    await output.finalize();
    return { ok: true, blob: new Blob([output.target.buffer!], { type: 'video/mp4' }), audioDropped: sound.dropped };
  } catch (e) {
    return { ok: false, reason: 'failed', detail: e instanceof Error ? e.message : String(e) };
  }
}
