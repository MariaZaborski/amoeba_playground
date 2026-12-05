// Silent MP4 export of a rendered frame sequence, through WebCodecs (via Mediabunny, loaded on first use).
import type { FrameParams } from '../contract';

export type ExportResult =
  | { ok: true; blob: Blob }
  | { ok: false; reason: 'unsupported' | 'failed' | 'cancelled'; detail?: string };

export interface ExportOptions {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  frames: FrameParams[];
  frameTimes: number[]; // microseconds
  durationUs: number;
  draw: (frame: FrameParams) => void;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

/** How long each frame is shown: until the next frame, the last one until the end of the loop. */
export function frameDurationsUs(frameTimes: number[], durationUs: number): number[] {
  return frameTimes.map((t, i) => (i + 1 < frameTimes.length ? frameTimes[i + 1] : durationUs) - t);
}

export async function exportMp4(options: ExportOptions): Promise<ExportResult> {
  const { canvas, frames, frameTimes, durationUs, draw, onProgress, signal } = options;
  if (typeof VideoEncoder === 'undefined') return { ok: false, reason: 'unsupported' };
  if (signal?.aborted) return { ok: false, reason: 'cancelled' };

  try {
    const mb = await import('mediabunny');
    if (!(await mb.canEncodeVideo('avc', { width: canvas.width, height: canvas.height }))) return { ok: false, reason: 'unsupported' };

    const output = new mb.Output({ format: new mb.Mp4OutputFormat(), target: new mb.BufferTarget() });
    const source = new mb.CanvasSource(canvas, { codec: 'avc', bitrate: mb.QUALITY_HIGH });
    output.addVideoTrack(source, { frameRate: Math.round(frames.length / (durationUs / 1_000_000)) });
    await output.start();

    const durations = frameDurationsUs(frameTimes, durationUs);
    for (let i = 0; i < frames.length; i++) {
      if (signal?.aborted) {
        await output.cancel();
        return { ok: false, reason: 'cancelled' };
      }
      draw(frames[i]);
      await source.add(frameTimes[i] / 1_000_000, durations[i] / 1_000_000);
      onProgress?.(i + 1, frames.length);
    }
    await output.finalize();
    return { ok: true, blob: new Blob([output.target.buffer!], { type: 'video/mp4' }) };
  } catch (e) {
    return { ok: false, reason: 'failed', detail: e instanceof Error ? e.message : String(e) };
  }
}
