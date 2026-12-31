// The pictures of a painting's timelapse: kept small while the artist paints, thinned out when they fill their budget,
// and spread over the length chosen at export.

export interface Frame { step: number; picture: Blob }

export interface Timelapse {
  /** Whether a picture is due at this step. */
  due(step: number): boolean;
  add(step: number, picture: Blob): void;
  /** Drops what came after a step that was undone. */
  backTo(step: number): void;
  clear(): void;
  readonly frames: readonly Frame[];
}

/** `every` is how many steps lie between two pictures, until the budget (in bytes) is full and every other one goes. */
export function createTimelapse(every: number, budget: number): Timelapse {
  let frames: Frame[] = [];
  let gap = every;
  let bytes = 0;
  let asked = -Infinity; // the last step a picture was due at; it arrives a little later
  const count = () => (bytes = frames.reduce((sum, f) => sum + f.picture.size, 0));
  return {
    due(step) {
      if (step - asked < gap) return false;
      asked = step;
      return true;
    },
    add(step, picture) {
      if (step > asked) return; // it was undone, or cleared, on its way
      frames.push({ step, picture });
      bytes += picture.size;
      if (bytes <= budget || frames.length < 3) return;
      frames = frames.filter((_, i) => i % 2 === 0);
      gap *= 2;
      count();
    },
    backTo(step) {
      frames = frames.filter((f) => f.step <= step);
      asked = frames.at(-1)?.step ?? -Infinity;
      count();
    },
    clear() {
      frames = [];
      gap = every;
      bytes = 0;
      asked = -Infinity;
    },
    get frames() {
      return frames;
    },
  };
}

export const SECONDS = [10, 120] as const;
const FPS = 30;
/** The finished painting stands still for this share of the video, but not longer than two seconds. */
const REST = 0.15;

/** Which of `count` pictures a video of this length shows, and when, in microseconds. The last one rests. */
export function spread(count: number, seconds: number): { frames: number[]; frameTimes: number[]; durationUs: number } {
  const moving = seconds - Math.min(2, REST * seconds);
  const shown = Math.max(1, Math.min(count, Math.floor(moving * FPS)));
  const at = (i: number) => (shown === 1 ? count - 1 : Math.round((i * (count - 1)) / (shown - 1)));
  return {
    frames: Array.from({ length: shown }, (_, i) => at(i)),
    frameTimes: Array.from({ length: shown }, (_, i) => (shown === 1 ? 0 : Math.round((i * moving * 1e6) / (shown - 1)))),
    durationUs: Math.round(seconds * 1e6),
  };
}

/** A picture's size in the timelapse: 540 px on the shorter side, at most 1280 on the longer, never enlarged, both even. */
export function frameSize({ width, height }: { width: number; height: number }): { width: number; height: number } {
  const scale = Math.min(1, 540 / Math.min(width, height), 1280 / Math.max(width, height));
  const even = (n: number) => Math.max(2, 2 * Math.round((n * scale) / 2));
  return { width: even(width), height: even(height) };
}
