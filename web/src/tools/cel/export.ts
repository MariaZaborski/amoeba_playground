// What Anime Cel exports, and which of the loop's frames each format takes.
import type { CelFrame } from '../../core/contract';
import type { ExportFormat } from '../../core/export/estimate';

export const FORMATS: ExportFormat[] = ['mp4', 'gif', 'webp', 'zip', 'frame'];

export interface Taken { frames: number[]; frameTimes: number[]; durationUs: number }

/**
 * Every frame for MP4 and the PNG frames. GIF and WebP grow with every frame, so they take one for each change of
 * drawing, or 12 a second when a single drawing is held.
 */
export function framesFor(format: ExportFormat, loop: { duration: number; frames: Pick<CelFrame, 'timeUs' | 'drawing'>[] }, hold: number): Taken {
  const single = loop.frames.every((f) => f.drawing === 0);
  const step = format === 'gif' || format === 'webp' ? (single ? 2 : hold) : 1;
  const frames = loop.frames.map((_, i) => i).filter((i) => i % step === 0);
  return { frames, frameTimes: frames.map((i) => loop.frames[i].timeUs), durationUs: loop.duration };
}

/** A GIF has no grain: it made one about 90 times larger in the research's test. */
export const hasGrain = (format: ExportFormat): boolean => format !== 'gif';
