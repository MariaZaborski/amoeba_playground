// A painting in progress: the simulation's clock, the recording of every dab, and undo, which takes the timelapse along.
import type { StrokeEvent, StrokeRecording, WatercolorProject } from '../../core/contract';
import { PARAMETERS, scaled } from './sim/parameters';
import { snapshotBytes, type Simulation, type Snapshot } from './sim/simulation';
import { besideLine, type Point } from './strokes';
import type { Frame, Timelapse } from './timelapse';
import { createUndo, strokesWithin } from './undo';

/** The contract's limits on a recording. Past them the painting goes on, but its strokes are no longer kept. */
const MOST_EVENTS = 100_000;
const MOST_STEPS = 1_000_000;
/** Frames that ran steps since the last look at whether the paper is dry; looking waits for the graphics card. */
const LOOK_EVERY = 45;
/** The most time one frame makes up for, in ms, so that a slow phone paints slower instead of freezing. */
const MOST_CATCH_UP = 34;

interface Kept { snapshot: Snapshot; step: number; events: StrokeEvent[]; wet: boolean; frames: Frame[] }
type Dab = StrokeEvent extends infer E ? (E extends StrokeEvent ? Omit<E, 'step'> : never) : never;

export interface Painting {
  readonly cells: [number, number];
  readonly step: number;
  readonly wet: boolean;
  /** Whether anything has been painted, and the palette's slots that have been. */
  readonly begun: boolean;
  readonly used: boolean[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** How many strokes undo can take back on this device. */
  readonly strokes: number;
  setWalls(walls: Uint8Array): void;
  /** Shows a project, without an undo step. */
  show(project: WatercolorProject): void;
  /** One undo step for settings. */
  settle(before: WatercolorProject, after: WatercolorProject): void;
  /** Opens an undo step for what follows; true when an older stroke had to go to make room. */
  begin(): boolean;
  dab(dabs: Dab[]): void;
  /** Where a click drops its ink: see besideLine. */
  beside(at: Point, reach: number): Point;
  /** Takes the last stroke back as if it had not been made. */
  cancel(): void;
  /** Lets `ms` pass; true when the picture changed. */
  advance(ms: number): boolean;
  /** Dry white paper again, as an undo step. */
  wash(): void;
  /** Takes back a step; gives the project it leaves. */
  undo(): WatercolorProject;
  redo(): WatercolorProject;
  /** The recording, or null when it grew past the contract's limits. */
  recording(): StrokeRecording | null;
  /** Paints everything again on a new grid, after the graphics card lost it. `pause` lets the page breathe. */
  repaint(pause: (done: number, total: number) => Promise<void>): Promise<void>;
  free(): void;
}

export function createPainting(sim: Simulation, { cells, scale }: { cells: [number, number]; scale: number }, first: WatercolorProject, budget: number, lapse: Timelapse): Painting {
  const rate = scaled(PARAMETERS, scale).stepsPerSecond;
  const strokes = strokesWithin(budget, snapshotBytes(cells));
  const undo = createUndo<WatercolorProject, Kept>(strokes, (k) => sim.release(k.snapshot));
  let project = first;
  let walls = new Uint8Array(cells[0] * cells[1]);
  let events: StrokeEvent[] = [];
  let whole = true; // whether `events` still holds every dab
  let step = 0;
  let wet = false;
  let owed = 0; // steps, a fraction of one included
  let ran = 0; // frames since the last look

  sim.start(cells, scale);
  sim.setPalette(project.palette);

  const paper = () => sim.setPaper(project.paper, project.seed, walls);
  const keep = (): Kept => ({ snapshot: sim.snapshot(), step, events: events.slice(), wet, frames: lapse.frames.slice() });
  const restore = (k: Kept) => {
    sim.restore(k.snapshot);
    ({ step, events, wet } = k);
    lapse.show(k.frames);
    sim.release(k.snapshot);
    ran = 0;
  };
  const show = (next: WatercolorProject) => {
    const papered = next.paper !== project.paper || next.seed !== project.seed;
    project = next;
    sim.setPalette(next.palette);
    if (papered) paper();
  };
  const travel = (to: 'undo' | 'redo') => {
    const entry = undo[to](keep);
    if (entry?.kind === 'stroke') restore(entry.kept);
    else if (entry) show(to === 'undo' ? entry.before : entry.after);
    return project;
  };

  return {
    cells,
    strokes,
    get step() { return step; },
    get wet() { return wet; },
    get begun() { return events.length > 0; },
    get used() { return project.palette.map((_, slot) => !whole || events.some((e) => e.slot === slot)); },
    get canUndo() { return undo.canUndo; },
    get canRedo() { return undo.canRedo; },

    setWalls(next) {
      walls = new Uint8Array(next);
      paper();
    },
    show,
    settle: (before, after) => void undo.push({ kind: 'settings', before, after }),
    begin: () => undo.push({ kind: 'stroke', kept: keep() }),

    dab(dabs) {
      const now = dabs.map((d) => ({ step, ...d }) as StrokeEvent);
      sim.dab(now);
      if (events.length + now.length > MOST_EVENTS || step >= MOST_STEPS) whole = false;
      else events.push(...now);
      wet = true;
      ran = 0;
    },

    beside: (at, reach) => besideLine(at, walls, cells, reach),

    cancel() {
      const entry = undo.undo(keep);
      if (entry?.kind !== 'stroke') return;
      restore(entry.kept);
      undo.dropRedo();
    },

    advance(ms) {
      if (!wet) return false;
      owed += (Math.min(ms, MOST_CATCH_UP) * rate) / 1000;
      const count = Math.floor(owed);
      if (!count) return false;
      owed -= count;
      sim.step(count);
      step += count;
      if (++ran >= LOOK_EVERY) {
        ran = 0;
        wet = sim.wet();
      }
      return true;
    },

    wash() {
      undo.push({ kind: 'stroke', kept: keep() });
      sim.clear();
      lapse.show([]);
      events = [];
      whole = true;
      step = 0;
      wet = false;
    },

    undo: () => travel('undo'),
    redo: () => travel('redo'),

    recording() {
      if (!whole) return null;
      const { palette, paper: sheet, seed } = project;
      return { version: 1, cells, scale, seed, paper: sheet, palette, walls: [], steps: Math.max(1, step, (events.at(-1)?.step ?? 0) + 1), events };
    },

    async repaint(pause) {
      undo.forget(); // the snapshots went with the graphics card
      sim.start(cells, scale);
      sim.setPalette(project.palette);
      paper();
      const CHUNK = 30;
      let next = 0;
      for (let at = 0; at < step; at += CHUNK) {
        for (let s = at; s < Math.min(step, at + CHUNK); s++) {
          const from = next;
          while (next < events.length && events[next].step === s) next++;
          if (next > from) sim.dab(events.slice(from, next));
          sim.step(1);
        }
        sim.wet();
        await pause(Math.min(step, at + CHUNK), step);
      }
      sim.dab(events.slice(next));
    },

    free: () => undo.clear(),
  };
}
