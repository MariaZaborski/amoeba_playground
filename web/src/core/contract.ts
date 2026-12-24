// TypeScript side of the boundary described in contract/README.md (Contract v1).

export type FlashStyle = 'none' | 'invert' | 'highContrast' | 'light' | 'shadow';
export interface Curve { keys: [number, number][]; ease: 'linear' | 'outQuad' | 'outCubic' }
export interface Preset {
  id: string;
  spanUs: { min: number; max: number };
  flashes: { frame: number; style: Exclude<FlashStyle, 'none'> }[];
  /** travel: picture heights speed lines move over the impact's span, 0..4; absent means 0. */
  lines: { kind: 'focus'; amount: Curve; spinTurns: number; travel?: number };
  shake: { amount: Curve; amplitude: number };
  zoom: { amount: Curve; max: number };
  smear?: { amount: Curve; max: number };
}
/** How one impact's shake differs from its preset's; absent means the preset's shake as it is. */
export interface ShakeSettings { strength: number; length: number; axis: 'both' | 'x' | 'y'; rate: number }
/** A later position of an impact's point, `afterUs` microseconds after the impact's `at`. */
export interface PathKey { afterUs: number; center: [number, number] }
/**
 * `center` is the point on the impact's own frame; `path` (absent: none) moves it later, in straight lines or, with
 * `smooth`, along a curve through every key.
 */
export interface Impact {
  at: number;
  preset: string;
  sliders: { intensity: number; length: number };
  center: [number, number];
  shake?: ShakeSettings;
  path?: PathKey[];
  smooth?: boolean;
}
/** One source frame shown for longer (clips only). */
export interface Hold { at: number; durationUs: number }
export interface TimelineRequest { version: 1; frameTimes: number[]; duration: number; loops: boolean; seed: number; intense: boolean; impacts: Impact[]; holds?: Hold[] }
/**
 * `seed` changes every 2 frames (lines redrawn on twos); `steadySeed` stays the same through an impact, for lines that
 * keep their shape while they move. `travel`: picture heights those lines have moved since the impact began.
 */
export interface LinesParams { kind: 'none' | 'focus'; center: [number, number]; amount: number; phase: number; seed: number; travel: number; steadySeed: number }
export interface SmearParams { center: [number, number]; amount: number }
/**
 * One output frame. `impact` is the index of the impact that owns the frame's flash, or -1 when the flash is none.
 * `point` is where light and shadow frames are lit from. `source` is the index in the request's frameTimes of the
 * picture to show; `timeUs` when the frame starts.
 */
export interface FrameParams {
  flash: FlashStyle;
  impact: number;
  lines: LinesParams;
  smear: SmearParams;
  shake: [number, number];
  zoom: number;
  point: [number, number];
  source: number;
  timeUs: number;
}
export type ErrorCode = 'badJson' | 'badVersion' | 'badValue' | 'unknownPreset' | 'emptyDrawing';
export type TimelineResult =
  | { ok: true; version: 1; frames: FrameParams[]; limited: { impact: number; reason: 'flashLimit' }[] }
  | { ok: false; error: { code: ErrorCode; path: string; message: string } };
/** The frames a preset link is read for: those of the picture or clip open now. */
export interface LinkTiming { frameTimes: number[]; duration: number; loops: boolean }
/**
 * A preset link's timeline part fitted to a timing. `keptImpacts[j]` is the link index of `impacts[j]`; impacts after the
 * last frame are dropped. `droppedHolds` are link indices. Every kept impact has `shake`, `path` and `smooth`.
 */
export type LinkResult =
  | {
      ok: true;
      version: 1;
      intense: boolean;
      impacts: (Impact & { shake: ShakeSettings; path: PathKey[]; smooth: boolean })[];
      keptImpacts: number[];
      holds: Hold[];
      droppedHolds: number[];
    }
  | { ok: false; error: { code: ErrorCode; path: string; message: string } };
export interface TimelineClient {
  evaluate(request: TimelineRequest): Promise<TimelineResult>;
  /** `linkJson` is the link's text as it came out of the URL. */
  readLink(linkJson: string, timing: LinkTiming): Promise<LinkResult>;
}

/** A request for the riso frames: see "Riso frames" in contract/README.md. Distances are reference pixels (long side 1200). */
export interface RisoRequest { version: 1; seed: number; wearSeed: number; frames: number; misregistration: number; folds: number; tears: number; inks: number; linePlate: number }
/** One ink in one frame: drift (y-down reference pixels), rotation (radians, clockwise on the page) and stretch (above 1 is larger) about the page centre, and its grain seed. */
export interface PlateParams { offset: [number, number]; rotation: number; stretch: number; grainSeed: number }
/** A fold line through `point` (page fractions, y-down), across `normal`, with `weight` 0..1. */
export interface Crease { point: [number, number]; normal: [number, number]; weight: number }
export type RisoResult =
  | { ok: true; version: 1; frames: { plates: PlateParams[] }[]; creases: Crease[]; tornCorner: { corner: number; size: number } | null }
  | { ok: false; error: { code: ErrorCode; path: string; message: string } };
export interface RisoClient { risoFrames(request: RisoRequest): Promise<RisoResult> }

/** A request for an acrylic plate: see "Plate" in contract/README.md. Lengths are millimetres. */
export interface PlateRequest { version: 1; piece: 'standee' | 'keychain'; width: number; height: number; mmPerCell: number; margin: number; hole: { at: number; diameter: number } | null }
/** Lower left corner and size, in millimetres, y up. */
export type Box = [x: number, y: number, width: number, height: number];
/** `box` is where the distance field lies, `drawing` where the alpha grid does; `outline` is counterclockwise and leaves out the hole. */
export type PlateResult =
  | { ok: true; version: 1; grid: [number, number]; box: Box; drawing: Box; outline: [number, number][]; bridges: number; footWidth: number | null; hole: { center: [number, number]; diameter: number } | null }
  | { ok: false; error: { code: ErrorCode; path: string; message: string } };
/** `field`: distance to the cut in millimetres, negative inside, bottom row first; null on an error. */
export interface PlateClient { cutPlate(request: PlateRequest, alpha: Uint8Array): Promise<{ result: PlateResult; field: Float32Array | null }> }
