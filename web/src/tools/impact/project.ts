// What the Impact Frames screen edits, and how it becomes a timeline request.
import type { FrameParams, Hold, ShakeSettings, TimelineRequest } from '../../core/contract';
import { DEFAULT_BACKGROUND, type BackgroundSettings } from './background';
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
  /** The camera shake, relative to the preset's. */
  shake: ShakeSettings;
}

/** The preset's own shake. */
export const DEFAULT_SHAKE: ShakeSettings = { strength: 1, length: 1, axis: 'both', rate: 1 };
export const MAX_HOLDS = 3;

export interface Project {
  impacts: ImpactMarker[];
  /** Lifts the 3-flashes-per-second limit. Off unless the user turns it on. */
  intense: boolean;
  mask: MaskSettings;
  /** Frames of a clip shown for longer; sound pauses meanwhile. Empty for stills. */
  holds: Hold[];
  /** Behind a transparent still. Its image, if any, is kept outside the project, like the picture itself. */
  background: BackgroundSettings;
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
  return { at, preset: DEFAULT_PRESET, intensity: 0.8, length: 0.5, center: [center[0], center[1]], look: { ...look }, shake: { ...DEFAULT_SHAKE } };
}

/** A still opens with one impact at the start of its loop; a clip opens with none. */
export function newProject(impacts: ImpactMarker[] = [newImpact(0)]): Project {
  return { impacts, intense: false, mask: { ...DEFAULT_MASK }, holds: [], background: { ...DEFAULT_BACKGROUND } };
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
      ...(sameShake(imp.shake, DEFAULT_SHAKE) ? {} : { shake: { ...imp.shake } }),
    })),
    ...(project.holds.length > 0 && !timing.loops ? { holds: [...project.holds].sort((a, b) => a.at - b.at).map((h) => ({ ...h })) } : {}),
  };
}

const sameShake = (a: ShakeSettings | undefined, b: ShakeSettings) =>
  !a || (a.strength === b.strength && a.length === b.length && a.axis === b.axis && a.rate === b.rate);

/** The output's length: the source duration plus what holds added (the last frame's shift and repeats). */
export function outputDurationUs(frames: FrameParams[] | null, timing: Timing): number {
  const last = frames?.[frames.length - 1];
  return last ? timing.durationUs + (last.timeUs - timing.frameTimes[last.source]) : timing.durationUs;
}

/** The first output frame showing the source frame at or after `at` (source microseconds). */
export function outputIndexAt(frames: FrameParams[], timing: Timing, at: number): number {
  const i = frames.findIndex((f) => timing.frameTimes[f.source] >= at);
  return i < 0 ? frames.length - 1 : i;
}

/** Where the sound stops for held frames: after the held frame's own length, for as long as its repeats last. */
export function audioGapsFor(frames: FrameParams[], timing: Timing): { atUs: number; lengthUs: number }[] {
  const gaps: { atUs: number; lengthUs: number }[] = [];
  const end = outputDurationUs(frames, timing);
  for (let i = 1; i < frames.length; i++) {
    if (frames[i].source !== frames[i - 1].source) continue;
    const s = frames[i].source;
    const atUs = s + 1 < timing.frameTimes.length ? timing.frameTimes[s + 1] : timing.durationUs;
    const lengthUs = (i + 1 < frames.length ? frames[i + 1].timeUs : end) - frames[i].timeUs;
    const last = gaps[gaps.length - 1];
    if (last && last.atUs === atUs) last.lengthUs += lengthUs;
    else gaps.push({ atUs, lengthUs });
  }
  return gaps;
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

/** Pointer position on the ruler to the frame whose cell it is over, clamped to the first and last frame. */
export function frameFromPointer(x: number, rect: { left: number; width: number }, count: number): number {
  return Math.min(count - 1, Math.max(0, Math.floor(((x - rect.left) / rect.width) * count)));
}
