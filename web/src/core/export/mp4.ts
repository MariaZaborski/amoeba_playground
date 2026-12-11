// MP4 export of a rendered frame sequence, through WebCodecs (via Mediabunny, loaded on first use). A clip's own
// sound can be carried over untouched: its packets are copied, never decoded or re-encoded.
import type { AudioCodec, EncodedPacket } from 'mediabunny';
import { encodedSilence, withGaps, type AudioGap } from './audioGaps';

export type ExportResult =
  | { ok: true; blob: Blob; audioDropped?: boolean }
  | { ok: false; reason: 'unsupported' | 'failed' | 'cancelled' | 'tooLarge'; detail?: string };

/** Encoded sound to copy into the file, with timestamps already relative to the first frame. */
export interface AudioCopy {
  codec: AudioCodec;
  decoderConfig: AudioDecoderConfig;
  packets: () => AsyncIterable<EncodedPacket>;
}

export interface ExportOptions {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  frameCount: number;
  frameTimes: number[]; // microseconds
  durationUs: number;
  /** Draws frame `index` onto the canvas. */
  draw: (index: number) => void | Promise<void>;
  audio?: AudioCopy | null;
  /** Where the sound stops for a held frame, in clip time. */
  audioGaps?: AudioGap[];
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

/** How long each frame is shown: until the next frame, the last one until the end of the loop. */
export function frameDurationsUs(frameTimes: number[], durationUs: number): number[] {
  return frameTimes.map((t, i) => (i + 1 < frameTimes.length ? frameTimes[i + 1] : durationUs) - t);
}

export async function exportMp4(options: ExportOptions): Promise<ExportResult> {
  const { canvas, frameCount, frameTimes, durationUs, draw, audio, audioGaps = [], onProgress, signal } = options;
  if (typeof VideoEncoder === 'undefined') return { ok: false, reason: 'unsupported' };
  if (signal?.aborted) return { ok: false, reason: 'cancelled' };

  try {
    const mb = await import('mediabunny');
    if (!(await mb.canEncodeVideo('avc', { width: canvas.width, height: canvas.height }))) return { ok: false, reason: 'unsupported' };

    const format = new mb.Mp4OutputFormat();
    const output = new mb.Output({ format, target: new mb.BufferTarget() });
    const source = new mb.CanvasSource(canvas, { codec: 'avc', bitrate: mb.QUALITY_HIGH });
    output.addVideoTrack(source, { frameRate: Math.round(frameCount / (durationUs / 1_000_000)) });
    const copyAudio = audio && format.getSupportedAudioCodecs().includes(audio.codec) ? audio : null;
    const audioSource = copyAudio ? new mb.EncodedAudioPacketSource(copyAudio.codec) : null;
    if (audioSource) output.addAudioTrack(audioSource);
    await output.start();

    // Sound is added just ahead of the pictures, so the file is written in time order.
    const copied = copyAudio && (audioGaps.length ? withGaps(copyAudio.packets(), audioGaps, encodedSilence(copyAudio.decoderConfig)) : copyAudio.packets());
    const packets = copied?.[Symbol.asyncIterator]();
    let pending: EncodedPacket | null = null;
    let first = true;
    const addAudioUntil = async (seconds: number) => {
      if (!packets || !audioSource) return;
      for (;;) {
        if (!pending) {
          const next = await packets.next();
          if (next.done) return;
          pending = next.value;
        }
        if (pending.timestamp >= seconds) return;
        await audioSource.add(pending, first ? { decoderConfig: copyAudio!.decoderConfig } : undefined);
        first = false;
        pending = null;
      }
    };

    const durations = frameDurationsUs(frameTimes, durationUs);
    for (let i = 0; i < frameCount; i++) {
      if (signal?.aborted) {
        await output.cancel();
        return { ok: false, reason: 'cancelled' };
      }
      await draw(i);
      await addAudioUntil((frameTimes[i] + durations[i]) / 1_000_000);
      await source.add(frameTimes[i] / 1_000_000, durations[i] / 1_000_000);
      onProgress?.(i + 1, frameCount);
    }
    await addAudioUntil(durationUs / 1_000_000);
    await output.finalize();
    return { ok: true, blob: new Blob([output.target.buffer!], { type: 'video/mp4' }), audioDropped: !!audio && !copyAudio };
  } catch (e) {
    return { ok: false, reason: 'failed', detail: e instanceof Error ? e.message : String(e) };
  }
}
