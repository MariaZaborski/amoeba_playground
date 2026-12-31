// The export dialog's settings and its size estimate.
import { videoBitrate, type Mp4Quality, type SourceVideo, type VideoCodecChoice } from './mp4';

/**
 * frame and lines are single PNGs of the frame on screen: as shown, or only its lines on a transparent background.
 * picture and layer are Watercolor's single PNGs: the finished picture, or its paint without the lineart.
 */
export type ExportFormat = 'mp4' | 'mov' | 'gif' | 'apng' | 'webp' | 'zip' | 'frame' | 'lines' | 'picture' | 'layer';

export interface ExportSettings {
  format: ExportFormat;
  mp4: { sound: boolean; codec: VideoCodecChoice; quality: Mp4Quality };
  mov: { sound: boolean };
  gif: { colors: number; dither: boolean; scale: number };
  apng: { lossless: boolean; colors: number; dither: boolean; scale: number };
  /** Quality from 0 to 1. */
  webp: { quality: number; scale: number };
}

export const SCALES = [1, 0.5, 0.25];

/** A clip's MP4 starts out about as big as the clip was; anything else starts at High. GIF, APNG and WebP start at half size past 720p, since they grow fast. */
export function defaultSettings(width: number, height: number, source?: SourceVideo | null): ExportSettings {
  const scale = Math.min(width, height) > 720 ? 0.5 : 1;
  return {
    format: 'mp4',
    mp4: { sound: true, codec: 'avc', quality: source ? 'source' : 'high' },
    mov: { sound: true },
    gif: { colors: 256, dither: true, scale },
    apng: { lossless: true, colors: 256, dither: true, scale },
    webp: { quality: 0.8, scale },
  };
}

/** MP4: the video bitrate over the length, the sound's own bytes, and about 1 % of container. */
export function mp4Bytes(o: { codec: VideoCodecChoice; quality: Mp4Quality; width: number; height: number; durationUs: number; soundBytes: number; source?: SourceVideo | null }): number {
  const video = (videoBitrate(o.codec, o.width, o.height, o.quality, o.source) * o.durationUs) / 1e6 / 8;
  return Math.round((video + o.soundBytes) * 1.01);
}

/**
 * GIF or APNG from samples: each sample is a frame written whole and the next frame written as a change from it.
 * The first frame costs a whole one; every other frame, the average change.
 */
export function animatedBytes(samples: { whole: number; change: number }[], frameCount: number): number {
  if (samples.length === 0) return 0;
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.round(avg(samples.map((s) => s.whole)) + avg(samples.map((s) => s.change)) * Math.max(0, frameCount - 1));
}

/** "4.2 MB", "860 KB": decimal units, as file managers show them. */
export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}
