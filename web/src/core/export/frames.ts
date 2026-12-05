// Every frame as its own PNG, in one ZIP, for animators who bring frames back into their own software.
// Uses no WebCodecs, so it also works where MP4 export does not.
import type { ExportOptions, ExportResult } from './mp4';
import { zipStore } from './zip';

export function frameFileName(index: number, total: number): string {
  const digits = Math.max(4, String(total).length);
  return `frame-${String(index + 1).padStart(digits, '0')}.png`;
}

export function framesZipName(fps: number): string {
  return `impact-frames-${fps}fps.zip`;
}

function canvasToPng(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Blob> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type: 'image/png' });
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('canvas gave no PNG'))), 'image/png'));
}

export async function exportFrames(
  options: Pick<ExportOptions, 'canvas' | 'frames' | 'draw' | 'onProgress' | 'signal'>,
): Promise<ExportResult> {
  const { canvas, frames, draw, onProgress, signal } = options;
  try {
    const entries: { name: string; data: Blob }[] = [];
    for (let i = 0; i < frames.length; i++) {
      if (signal?.aborted) return { ok: false, reason: 'cancelled' };
      draw(frames[i]);
      entries.push({ name: frameFileName(i, frames.length), data: await canvasToPng(canvas) });
      onProgress?.(i + 1, frames.length);
    }
    if (signal?.aborted) return { ok: false, reason: 'cancelled' };
    return { ok: true, blob: await zipStore(entries) };
  } catch (e) {
    return { ok: false, reason: 'failed', detail: e instanceof Error ? e.message : String(e) };
  }
}
