// What the riso tool exports, and the timing of each animated format. The boil loop has 4 frames.
import type { ExportFormat } from '../../core/export/estimate';
import { loopFrameTimes } from '../../core/loop';
import type { RisoProject } from './project';

const BOIL_FRAMES = 4;
const MP4_DURATION_US = 3_000_000;

/** A still print is one PNG; a boiling one is also a video, a GIF and its frames. */
export function exportFormats(p: RisoProject): ExportFormat[] {
  return p.boil ? ['mp4', 'gif', 'zip', 'frame'] : ['frame'];
}

/**
 * Frame times (microseconds) and length of an export, and which boil frame each exported frame shows. MP4 repeats
 * the loop to 3 seconds, since short videos post badly; GIF and the frames ZIP hold the loop once.
 */
export function exportTiming(p: RisoProject, format: ExportFormat): { frameTimes: number[]; durationUs: number; boilFrame: (i: number) => number } {
  const boilFrame = (i: number) => i % BOIL_FRAMES;
  if (format === 'mp4') return { frameTimes: loopFrameTimes(p.fps, MP4_DURATION_US), durationUs: MP4_DURATION_US, boilFrame };
  const durationUs = Math.round((BOIL_FRAMES * 1_000_000) / p.fps);
  return { frameTimes: loopFrameTimes(p.fps, durationUs), durationUs, boilFrame };
}
