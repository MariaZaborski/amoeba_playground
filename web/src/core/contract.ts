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
export interface PlateRequest { version: 1; piece: 'standee' | 'keychain'; width: number; height: number; mmPerCell: number; margin: number; hole: { at: number; diameter: number } | null; tab?: number; base?: { width: number; depth: number } }
/** Lower left corner and size, in millimetres, y up. */
export type Box = [x: number, y: number, width: number, height: number];
/** `box` is where the distance field lies, `drawing` where the alpha grid does; `outline` is counterclockwise and leaves out the hole. */
export type PlateResult =
  | { ok: true; version: 1; grid: [number, number]; box: Box; drawing: Box; outline: [number, number][]; bridges: number; footWidth: number | null; hole: { center: [number, number]; diameter: number } | null; stand: Stand | null }
  | { ok: false; error: { code: ErrorCode; path: string; message: string } };
/** The tab under a standee's foot and the base it stands in, in millimetres. */
export interface Stand { tab: number; base: { width: number; depth: number; corner: number } }
/** `field`: distance to the cut in millimetres, negative inside, bottom row first; null on an error. */
export interface PlateClient { cutPlate(request: PlateRequest, alpha: Uint8Array): Promise<{ result: PlateResult; field: Float32Array | null }> }

/** What to make for a print shop: see "Print kits" in contract/README.md. Lengths are millimetres. */
export type PrintJob = AcstaJob | RisoJob;
export type KitLanguage = 'en' | 'ja' | 'pt';
export interface PictureSize { width: number; height: number }
export type AcstaFile = 'art' | 'white' | 'cutline' | 'svg' | 'dxf' | 'psd' | 'pdf' | 'pages' | 'preview' | 'info';
export interface AcstaJob {
  version: 1;
  tool: 'acsta';
  name: string;
  plate: PlateRequest;
  thickness: number;
  white: number;
  base: 'oval' | 'rectangle' | 'rounded';
  art: PictureSize;
  /** The drawing on the back, as it is seen from behind. */
  back: PictureSize | null;
  /** The drawing on a standee's base, as it is seen from above. */
  baseArt: PictureSize | null;
  /** The picture of where white may go, one byte per pixel, laid over the drawing. */
  whiteMask: PictureSize | null;
  options: {
    inks: 'cmyk' | 'rgb';
    /** What the CMYK is for: coated paper by the European or by the American standard. */
    press: 'fogra39' | 'gracol';
    blackOnly: boolean;
    dpi: number;
    whiteShades: boolean;
    whiteShrink: number;
    spots: boolean;
    redCut: boolean;
    cutWidth: number;
    joined: boolean;
    mirrored: boolean;
    baseApart: boolean;
    play: number;
    inches: boolean;
    language: KitLanguage;
    notes: boolean;
    files: AcstaFile[];
  };
}
export type RisoFile = 'pdf' | 'psd' | 'png' | 'together' | 'proof' | 'steps' | 'info';
export interface RisoJob {
  version: 1;
  tool: 'riso';
  name: string;
  /** The pages on this side of the sheet, from left to right; null is a blank one. */
  pages: ((PictureSize & { small: PictureSize }) | null)[];
  book: RisoBook | null;
  inks: { file: string; name: string; rgb: [number, number, number]; density: number }[];
  linePlate: number;
  /** The last ink prints nothing but line art. */
  linesOnly: boolean;
  paper: [number, number, number];
  options: {
    sheet: { width: number; height: number };
    printable: { width: number; height: number };
    trim: { width: number; height: number };
    fill: boolean;
    bleed: number;
    page: 'sheet' | 'printable' | 'bleed';
    marks: 'none' | 'crop' | 'registration';
    dpi: number;
    solidLimit: number;
    dots: boolean;
    lpi: number;
    /** How much darker than 50% the machine prints a 50% tone; the files make up for it. */
    gain: number;
    listed: boolean;
    language: KitLanguage;
    files: RisoFile[];
  };
}
/** A print of more than one page. `side` is the side a job is about, from 0. */
export interface RisoBook { kind: 'sides' | 'booklet'; pages: number; rightToLeft: boolean; side: number }
/** The pages on each side of a book's sheets, from left to right. */
export type BookSides = { ok: true; sides: (number | null)[][] } | { ok: false; error: { code: ErrorCode; path: string; message: string } };
export interface KitCheck { code: string; value: number; ink: string | null }
/** The files a job makes, and what to look at before sending them. */
export type KitPlan =
  | { ok: true; version: 1; files: string[]; checks: KitCheck[] }
  | { ok: false; error: { code: ErrorCode; path: string; message: string } };

/** A request for Living Tachie's motion: see "Tachie" in contract/README.md. `duration` in microseconds, at most `poses` a second, the three amounts 0..1. */
export interface TachieRequest { version: 1; duration: number; poses: number; hold: number; seed: number; breath: number; lean: number; wave: number; blinks: boolean; talks: boolean }
/** Which drawing shows: the base, one half way, or the variant (eyes closed, mouth open). */
export type Lid = 'rest' | 'half' | 'full';
export interface TachieFrame { timeUs: number; breath: number; head: number; lean: number; wave: number; eyes: Lid; mouth: Lid }
export type TachieResult =
  | { ok: true; version: 1; frames: TachieFrame[] }
  | { ok: false; error: { code: ErrorCode; path: string; message: string } };
export interface PortraitSize { version: 1; width: number; height: number }
/** A connected piece of what a variant changes, in pixels, and the row its lids or lips close on. */
export interface TachiePart { box: Box; line: number }
export type DiffResult =
  | { ok: true; version: 1; changed: number; parts: TachiePart[] }
  | { ok: false; error: { code: ErrorCode; path: string; message: string } };
export interface TachieClient {
  tachieMotion(request: TachieRequest): Promise<TachieResult>;
  /** Straight RGBA, top row first. `mask`: one byte per pixel, how much of the variant shows; null on an error. */
  diffMask(size: PortraitSize, base: Uint8ClampedArray, variant: Uint8ClampedArray): Promise<{ result: DiffResult; mask: Uint8Array | null }>;
  /** One byte per pixel: what is painted (128 and more) and the drawing's alpha in, how freely each pixel sways out. */
  swayWeights(size: PortraitSize, painted: Uint8Array, alpha: Uint8Array): Promise<Uint8Array>;
}

/** A request for Anime Cel's loop: see "Cel" in contract/README.md. `weave` and `shift` are reference pixels (long side 1440); the last three are 0..1. */
export interface CelRequest { version: 1; seed: number; drawings: number; hold: number; length: number; weave: number; shift: number; celDust: number; backgroundDust: number; filmDirt: number;
  /** The share of the picture that transmitted light covers in each drawing; empty or missing is no light. */
  lit?: number[] }
/** Dirt: `at` in fractions of the picture, y-down; `size` in reference pixels, a speck's width or the length of the others; `angle` in radians, clockwise. */
export interface CelMark { kind: 'speck' | 'hair' | 'scratch'; at: [number, number]; size: number; angle: number; bend: number; light: boolean; strength: number; seed: number }
/** A line down the whole film. */
export interface FilmScratch { x: number; light: boolean; strength: number }
export interface CelFrame { timeUs: number; drawing: number; weave: [number, number]; grainSeed: number; marks: CelMark[]; scratches: FilmScratch[] }
export type CelResult =
  | { ok: true; version: 1; duration: number; background: CelMark[]; cels: { offset: [number, number]; rotation: number; marks: CelMark[] }[]; frames: CelFrame[];
      /** The most flashes of the light in any second, and whether that is few enough to show it. */
      light: { flashes: number; allowed: boolean } }
  | { ok: false; error: { code: ErrorCode; path: string; message: string } };
export interface CelClient { celFrames(request: CelRequest): Promise<CelResult> }

/** Watercolor's pigments, in the order of contract/watercolor/pigments.json: see "Watercolor" in contract/README.md. */
export type PigmentKey =
  | 'hansaYellow' | 'yellowOchre' | 'cadmiumRed' | 'quinacridoneRose' | 'dioxazineViolet' | 'ultramarine'
  | 'ceruleanBlue' | 'phthaloBlue' | 'phthaloGreen' | 'burntSienna' | 'burntUmber' | 'paynesGray';
/** Kubelka-Munk `absorption` and `scattering` of a layer of amount 1, for linear red, green and blue. `granulation` is 0..1. */
export interface Pigment { key: PigmentKey; name: { en: string; ja: string }; absorption: [number, number, number]; scattering: [number, number, number]; granulation: number }
export type WaterPaper = 'smooth' | 'medium' | 'rough';
/** What the shaders and the Haskell model both step with (contract/watercolor/parameters.json). Rates are per step and lengths in cells, on a grid of scale 1. */
export interface WaterParameters {
  version: 2;
  stepsPerSecond: number;
  flow: { cell: number; pressure: number; tension: number; viscosity: number; drag: number; level: number; film: number; gravity: number; drip: number };
  edge: { hold: number; tip: number; notch: number };
  water: { evaporation: number; edgeEvaporation: number; edgeReach: number; dryer: number };
  capillary: { absorption: number; swell: number; spread: number; minimum: number; threshold: number };
  /** `staining` and `spread` are straight lines over a paint's grain: its value at 0, and how much it changes up to 1. */
  pigment: { settle: number; lift: number; slope: number; mixing: number; rim: number; staining: [number, number]; spread: [number, number] };
  brush: {
    depth: [number, number, number]; fill: number; feed: number; most: number; leave: number; dry: [number, number, number];
    wets: number; lift: [number, number]; ink: [number, number]; lean: [number, number]; towel: number;
  };
  runs: {
    most: number; gentlest: number; full: number; apart: number; chance: number;
    volume: [number, number]; end: number; round: number; widest: number; speed: number; fastest: number; film: number; leaves: number;
    feed: [number, number]; draw: number; yield: number; shallow: number; farthest: number; fullest: number;
  };
  papers: Record<WaterPaper, { grain: number; depth: number; fibre: number; relief: number; capacityMin: number; capacityMax: number }>;
}
/** The walls to make from a lineart of `width` by `height` pixels, on a grid of `cells`. `leak`: 0 is a full barrier, 1 is realistic. */
export interface BarrierRequest { version: 1; width: number; height: number; cells: [number, number]; leak: number; reading: 'alpha' | 'luminance' }
/** `walls`: how many cells stop water completely. */
export type BarrierResult =
  | { ok: true; version: 1; walls: number }
  | { ok: false; error: { code: ErrorCode; path: string; message: string } };
export interface WatercolorClient {
  /** Straight RGBA, top row first. `mask`: one byte per cell, 0 lets water through and 255 stops it; null on an error. */
  waterBarrier(request: BarrierRequest, lineart: Uint8ClampedArray): Promise<{ result: BarrierResult; mask: Uint8Array | null }>;
}
/** Parts of each pigment in a paint, 1 to 8 together. */
export type WaterMix = Partial<Record<PigmentKey, number>>;
/** K for red, green and blue, S for the same, and the grain, of paint in water one deep. */
export type WaterInk = [number, number, number, number, number, number, number];
/** An oval touch of a tool: `at` and `radius` are in cells, y-down; `lean` is 0..1, and `turn` how far its long side is turned from the right towards down, in radians. */
export interface WaterTouch { at: [number, number]; radius: number; lean: number; turn: number }
export type WaterDab = WaterTouch & ({ kind: 'brush'; water: number; pigment: number; mix: WaterMix } | { kind: 'water'; water: number } | { kind: 'towel' });
/** `tilt`: how far the board is tilted to the right and down, in degrees, at most 80 in all. A `run` starts at `at`, from water `depth` deep. */
export type WaterBoardEvent = { kind: 'tilt'; tilt: [number, number] } | { kind: 'dryer'; on: boolean } | { kind: 'run'; at: [number, number]; depth: number; ink: WaterInk; seed: number };
/** What happens before step `step` runs. */
export type WaterEvent = { step: number } & (WaterDab | WaterBoardEvent);
/** A painting as what was done to it. `scale` is how many cells a parameter's cell is here; `walls` are boxes of full walls, in cells. */
export interface WaterRecording { version: 2; cells: [number, number]; scale: number; seed: number; paper: WaterPaper; walls: Box[]; steps: number; events: WaterEvent[] }
/** `brush`: the brush's radius as a share of the picture's shorter side. */
export interface WatercolorProject {
  /** What is in the brush, and the mixes kept for later. */
  mix: WaterMix;
  wells: (WaterMix | null)[];
  /** The brush: its radius as a share of the sheet's shorter side, its water and pigment, and its shape, as in WaterTouch. */
  brush: number;
  water: number;
  pigment: number;
  lean: number;
  turn: number;
  /** The board's tilt in degrees, to the right and towards the artist. */
  tilt: [number, number];
  paper: WaterPaper;
  leak: number;
  seed: number;
}
