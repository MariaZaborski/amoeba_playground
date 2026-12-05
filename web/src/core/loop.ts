// Timing of the loop made from a still image. Times are integer microseconds, as in the contract.

export const LOOP_FPS = 24;
export const LOOP_DURATION_US = 2_000_000;

export function loopFrameTimes(fps = LOOP_FPS, durationUs = LOOP_DURATION_US): number[] {
  const times: number[] = [];
  for (let i = 0; ; i++) {
    const t = Math.round((i * 1_000_000) / fps);
    if (t >= durationUs) return times;
    times.push(t);
  }
}

/** Index of the last frame whose time is at or before tUs. */
export function frameIndexAt(frameTimes: number[], tUs: number): number {
  let lo = 0;
  let hi = frameTimes.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frameTimes[mid] <= tUs) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
