// What the Impact Frames screen edits, and how it becomes a timeline request.
import type { FrameParams, TimelineRequest } from '../../core/contract';
import { DEFAULT_LOOK, type Look } from './look';
import { DEFAULT_MASK, type MaskSettings } from './mask';

export interface ImpactMarker {
  /** Microseconds from the start of the loop or clip. */
  at: number;
  preset: string;
  intensity: number;
  length: number;
  /** Where the hit lands: every effect of this impact starts here. 0..1, origin top-left. */
  center: [number, number];
  look: Look;
}

export interface Project {
  impacts: ImpactMarker[];
  /** Lifts the 3-flashes-per-second limit. Off unless the user turns it on. */
  intense: boolean;
  mask: MaskSettings;
}

/** The frames a request is evaluated on: a still's generated loop, or a clip's own frame times. */
export interface Timing {
  frameTimes: number[];
  durationUs: number;
  loops: boolean;
}

export const DEFAULT_PRESET = 'sakuga';

export const DEMO_SEED = 20261203;

export function newImpact(at: number, center: [number, number] = [0.5, 0.5], look: Look = DEFAULT_LOOK): ImpactMarker {
  return { at, preset: DEFAULT_PRESET, intensity: 0.8, length: 0.5, center: [center[0], center[1]], look: { ...look } };
}

/** A still opens with one impact at the start of its loop; a clip opens with none. */
export function newProject(impacts: ImpactMarker[] = [newImpact(0)]): Project {
  return { impacts, intense: false, mask: { ...DEFAULT_MASK } };
}

export function requestFor(project: Project, timing: Timing): TimelineRequest {
  return {
    version: 1,
    frameTimes: timing.frameTimes,
    duration: timing.durationUs,
    loops: timing.loops,
    seed: DEMO_SEED,
    intense: project.intense,
    impacts: project.impacts.map((imp) => ({
      at: imp.at,
      preset: imp.preset,
      sliders: { intensity: imp.intensity, length: imp.length },
      center: [imp.center[0], imp.center[1]],
    })),
  };
}

/**
 * The impact whose look a frame is drawn with: the owner of its flash when it has one, otherwise the latest impact
 * placed at or before the frame (the first one before any). Null with no impacts.
 */
export function impactFor(project: Project, frame: FrameParams, timeUs: number): ImpactMarker | null {
  if (frame.impact >= 0 && frame.impact < project.impacts.length) return project.impacts[frame.impact];
  let best: ImpactMarker | null = null;
  for (const imp of project.impacts) if (imp.at <= timeUs && (!best || imp.at >= best.at)) best = imp;
  return best ?? project.impacts[0] ?? null;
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
