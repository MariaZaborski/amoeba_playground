// What Acsta exports, and the timing of each animated format: one full turn, starting from the angle on screen.
import type { ExportFormat } from '../../core/export/estimate';
import { loopFrameTimes } from '../../core/loop';
import type { AcstaProject } from './project';

const TURN_US = 6_000_000;

/** MP4 has no transparency and GIF only on or off, so a transparent background leaves both out. */
export function exportFormats(p: AcstaProject): ExportFormat[] {
  return p.background === 'transparent' ? ['apng', 'zip', 'frame'] : ['mp4', 'gif', 'zip', 'frame'];
}

/** Frame times (microseconds) and length of an export, and the piece's turn in each frame. The last frame is one step before the first. */
export function exportTiming(p: AcstaProject, format: ExportFormat): { frameTimes: number[]; durationUs: number; turnAt: (i: number) => number } {
  const frameTimes = loopFrameTimes(format === 'mp4' ? 30 : 15, TURN_US);
  return { frameTimes, durationUs: TURN_US, turnAt: (i) => p.turn + (2 * Math.PI * i) / frameTimes.length };
}
