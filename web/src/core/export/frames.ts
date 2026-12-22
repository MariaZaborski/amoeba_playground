// Every frame as its own PNG, in one ZIP, for animators who bring frames back into their own software.
// Uses no WebCodecs, so it also works where MP4 export does not.
import type { ExportOptions, ExportResult } from './mp4';
import { zipStore } from './zip';

/** The largest ZIP of frames, or lossless MOV, made in the browser's memory. */
export const MAX_ZIP_BYTES = 2 * 1024 ** 3;

/** The ZIP's size guessed from its first frame's PNG, a little over to be safe. */
export function estimateZipBytes(firstPngBytes: number, frameCount: number): number {
  return Math.round(firstPngBytes * frameCount * 1.1) + 22 + frameCount * 100;
}

export function frameFileName(index: number, total: number): string {
  const digits = Math.max(4, String(total).length);
  return `frame-${String(index + 1).padStart(digits, '0')}.png`;
}

/** One frame on its own: the frame as shown, or only its lines on a transparent background. */
export function singleFrameName(kind: 'frame' | 'lines', index: number, total: number): string {
  return `impact-${kind}-${frameFileName(index, total).slice('frame-'.length)}`;
}

/** impact-frames-24fps.zip for a still's loop; impact-frames.zip for a clip, whose frame rate may vary. */
export function framesZipName(fps?: number): string {
  return fps ? `impact-frames-${fps}fps.zip` : 'impact-frames.zip';
}

export function canvasToPng(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Blob> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type: 'image/png' });
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('canvas gave no PNG'))), 'image/png'));
}

export async function exportFrames(
  options: Pick<ExportOptions, 'canvas' | 'frameCount' | 'draw' | 'onProgress' | 'signal'>,
): Promise<ExportResult> {
  const { canvas, frameCount, draw, onProgress, signal } = options;
  try {
    const entries: { name: string; data: Blob }[] = [];
    for (let i = 0; i < frameCount; i++) {
      if (signal?.aborted) return { ok: false, reason: 'cancelled' };
      await draw(i);
      const png = await canvasToPng(canvas);
      if (i === 0 && estimateZipBytes(png.size, frameCount) > MAX_ZIP_BYTES) return { ok: false, reason: 'tooLarge' };
      entries.push({ name: frameFileName(i, frameCount), data: png });
      onProgress?.(i + 1, frameCount);
    }
    if (signal?.aborted) return { ok: false, reason: 'cancelled' };
    return { ok: true, blob: await zipStore(entries) };
  } catch (e) {
    return { ok: false, reason: 'failed', detail: e instanceof Error ? e.message : String(e) };
  }
}
