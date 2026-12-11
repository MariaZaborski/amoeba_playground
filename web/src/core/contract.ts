// TypeScript side of the boundary described in contract/README.md (Contract v1).

export type FlashStyle = 'none' | 'invert' | 'highContrast' | 'light' | 'shadow';
export interface Curve { keys: [number, number][]; ease: 'linear' | 'outQuad' | 'outCubic' }
export interface Preset {
  id: string;
  spanUs: { min: number; max: number };
  flashes: { frame: number; style: Exclude<FlashStyle, 'none'> }[];
  lines: { kind: 'focus'; amount: Curve; spinTurns: number };
  shake: { amount: Curve; amplitude: number };
  zoom: { amount: Curve; max: number };
  smear?: { amount: Curve; max: number };
}
/** How one impact's shake differs from its preset's; absent means the preset's shake as it is. */
export interface ShakeSettings { strength: number; length: number; axis: 'both' | 'x' | 'y'; rate: number }
export interface Impact { at: number; preset: string; sliders: { intensity: number; length: number }; center: [number, number]; shake?: ShakeSettings }
/** One source frame shown for longer (clips only). */
export interface Hold { at: number; durationUs: number }
export interface TimelineRequest { version: 1; frameTimes: number[]; duration: number; loops: boolean; seed: number; intense: boolean; impacts: Impact[]; holds?: Hold[] }
export interface LinesParams { kind: 'none' | 'focus'; center: [number, number]; amount: number; phase: number; seed: number }
export interface SmearParams { center: [number, number]; amount: number }
/**
 * One output frame. `impact` is the index of the impact that owns the frame's flash, or -1 when the flash is none.
 * `source` is the index in the request's frameTimes of the picture to show; `timeUs` when the frame starts.
 */
export interface FrameParams { flash: FlashStyle; impact: number; lines: LinesParams; smear: SmearParams; shake: [number, number]; zoom: number; source: number; timeUs: number }
export type ErrorCode = 'badJson' | 'badVersion' | 'badValue' | 'unknownPreset';
export type TimelineResult =
  | { ok: true; version: 1; frames: FrameParams[]; limited: { impact: number; reason: 'flashLimit' }[] }
  | { ok: false; error: { code: ErrorCode; path: string; message: string } };
export interface TimelineClient { evaluate(request: TimelineRequest): Promise<TimelineResult> }
