// What the demo screen edits, and how it becomes a timeline request.
import type { TimelineRequest } from '../../core/contract';
import { LOOP_DURATION_US, loopFrameTimes } from '../../core/loop';

export interface DemoProject {
  intensity: number;
  length: number;
  center: [number, number];
}

export const DEFAULT_PROJECT: DemoProject = { intensity: 0.8, length: 0.5, center: [0.5, 0.5] };

export const DEMO_SEED = 20261203;

export function requestFor(project: DemoProject): TimelineRequest {
  return {
    version: 1,
    frameTimes: loopFrameTimes(),
    duration: LOOP_DURATION_US,
    loops: true,
    seed: DEMO_SEED,
    intense: false,
    impacts: [
      {
        at: 0,
        preset: 'punch',
        sliders: { intensity: project.intensity, length: project.length },
        center: [project.center[0], project.center[1]],
      },
    ],
  };
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Pointer position to a 0..1 point on the picture, origin top-left. */
export function centerFromPointer(
  x: number,
  y: number,
  rect: { left: number; top: number; width: number; height: number },
): [number, number] {
  return [clamp01((x - rect.left) / rect.width), clamp01((y - rect.top) / rect.height)];
}
