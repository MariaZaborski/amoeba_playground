// A painting in progress: the simulation's clock, the recording of everything done to it, and undo, which takes the
// timelapse along.
import type { WaterBoardEvent, WaterDab, WaterEvent, WaterPaper, WaterRecording } from '../../core/contract';
import { PARAMETERS, scaled } from './sim/parameters';
import { chooseRun, slopeOf, type Trace } from './sim/runs';
import { snapshotBytes, type Planes, type Simulation, type Snapshot } from './sim/simulation';
import { FLAT, createStage, isDab, replay, type Board } from './sim/stage';
import { besideLine, type Point } from './strokes';
import type { Frame, Timelapse } from './timelapse';
import { createUndo, strokesWithin } from './undo';

/** The contract's limits on a recording. Past them the painting goes on, but it can no longer be saved as one. */
const MOST_EVENTS = 100_000;
const MOST_STEPS = 1_000_000;
/** A brush held still gives a dab every so many steps. */
const HELD = 8;
/** On a flat board the page looks at the water only in two of this many frames, to see whether it is gone. */
const LOOK_EVERY = 16;
/** The most time one frame makes up for, in ms, so that a slow phone paints slower instead of freezing. */
const MOST_CATCH_UP = 34;

/** A painting off the graphics card: what is on the sheet, and the board as it was. */
export interface PaintState { planes: Planes; step: number; board: Board; wet: boolean }
/** What undo steps for settings hold; the painting itself only needs the paper. */
export interface Sheet { paper: WaterPaper; seed: number }

interface Kept { snapshot: Snapshot; step: number; events: WaterEvent[]; origin: PaintState | null; painted: boolean; board: Board; wet: boolean; frames: Frame[] }

export interface Painting<S extends Sheet> {
  readonly cells: [number, number];
  readonly step: number;
  readonly wet: boolean;
  /** Whether anything has been painted. */
  readonly begun: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** How many strokes undo can take back on this device. */
  readonly strokes: number;
  /** The runs of the last step, whose heads are drawn. */
  readonly traces: readonly Trace[];
  setWalls(walls: Uint8Array): void;
  /** Shows a sheet, without an undo step. */
  show(sheet: S): void;
  /** One undo step for settings. */
  settle(before: S, after: S): void;
  /** Opens an undo step for what follows; true when an older stroke had to go to make room. */
  begin(): boolean;
  dab(dabs: WaterDab[]): void;
  /** What is held still on the sheet, which goes on working as time passes; null when it is lifted. */
  hold(dab: WaterDab | null): void;
  tilt(tilt: [number, number]): void;
  dry(on: boolean): void;
  /** Where a tap leaves its paint: see besideLine. */
  beside(at: Point, reach: number): Point;
  /** Takes the last stroke back as if it had not been made. */
  cancel(): void;
  /** Lets `ms` pass; true when the picture changed. */
  advance(ms: number): boolean;
  /** Dry, clean paper again, as an undo step. */
  wash(): void;
  /** Takes back a step; gives the sheet it leaves. */
  undo(): S;
  redo(): S;
  /** The recording; null when it grew past the contract's limits, or the painting was opened from a file. */
  recording(): WaterRecording | null;
  /** The painting as it stands, off the graphics card, which `repaint` then starts from; null when the card was reset. */
  state(): Promise<PaintState | null>;
  /** Paints again what the graphics card lost. `pause` lets the page breathe. */
  repaint(pause: (done: number, total: number) => Promise<void>): Promise<void>;
  free(): void;
}

export function createPainting<S extends Sheet>(sim: Simulation, grid: { cells: [number, number]; scale: number }, first: S, budget: number, lapse: Timelapse, from: PaintState | null = null): Painting<S> {
  const { cells, scale } = grid;
  const rate = scaled(PARAMETERS, scale).stepsPerSecond;
  const strokes = strokesWithin(budget, snapshotBytes(cells));
  const undo = createUndo<S, Kept>(strokes, (k) => sim.release(k.snapshot));
  const stage = createStage(sim, grid);
  let sheet = first;
  let walls = new Uint8Array(cells[0] * cells[1]);
  let origin = from; // where `events` begin, or null for a clean sheet
  let events: WaterEvent[] = [];
  let latest: { state: PaintState; count: number } | null = null; // the last state taken, and the events before it
  let undone = 0; // counts the times that what came before changed
  let painted = from !== null;
  let step = 0;
  let wet = false;
  let owed = 0; // steps, a fraction of one included
  let held: WaterDab | null = null;
  let dabbed = 0; // the step of the last dab
  let frames = 0;
  let looks = 0; // at the water, since something last changed it

  const paper = () => sim.setPaper(sheet.paper, sheet.seed, walls);

  function put(state: PaintState) {
    const snapshot = sim.unpack(state.planes);
    sim.restore(snapshot);
    sim.release(snapshot);
    stage.board = state.board;
  }

  function take(now: readonly (WaterDab | WaterBoardEvent)[]) {
    const stamped = now.map((e) => ({ step, ...e }) as WaterEvent);
    stage.take(stamped);
    for (const e of stamped) events.push(e);
    looks = 0;
    if (!stamped.some(isDab)) return;
    painted = true;
    wet = true;
    dabbed = step;
  }

  /** A change of the board. A second one before the next step takes the place of the first. */
  function change(e: WaterBoardEvent) {
    const last = events.at(-1);
    if (last?.step === step && last.kind === e.kind && latest?.count !== events.length) events.pop();
    take([e]);
  }
  function tilt(to: [number, number]) {
    const [x, y] = stage.board.tilt;
    if (x !== to[0] || y !== to[1]) change({ kind: 'tilt', tilt: to });
  }
  function dry(on: boolean) {
    if (stage.board.drying !== on) change({ kind: 'dryer', on });
  }

  const keep = (): Kept => ({ snapshot: sim.snapshot(), step, events: events.slice(), origin, painted, board: stage.board, wet, frames: lapse.frames.slice() });
  function restore(k: Kept) {
    const now = stage.board.tilt;
    sim.restore(k.snapshot);
    sim.release(k.snapshot);
    ({ step, events, origin, painted, wet } = k);
    stage.board = k.board;
    lapse.show(k.frames);
    [latest, held, looks] = [null, null, 0];
    undone++;
    // The runs come back, but the board stays as the artist has it now.
    tilt(now);
    dry(false);
  }
  function show(next: S) {
    const papered = next.paper !== sheet.paper || next.seed !== sheet.seed;
    sheet = next;
    if (papered) paper();
  }
  function travel(to: 'undo' | 'redo') {
    const entry = undo[to](keep);
    if (entry?.kind === 'stroke') restore(entry.kept);
    else if (entry) show(to === 'undo' ? entry.before : entry.after);
    return sheet;
  }

  /** Looks at the water as it was a moment ago: a full lower edge lets a run go, and a dry sheet stops the clock. */
  function look() {
    const { tilt: board, runs } = stage.board;
    const steep = slopeOf(board).sine >= PARAMETERS.runs.gentlest;
    if (!steep && frames % LOOK_EVERY > 1) return;
    const water = sim.look();
    if (!water) return;
    const start = chooseRun(PARAMETERS.runs, PARAMETERS.flow.cell, scale, water, board, [...runs], sheet.seed, step);
    if (start) take([start]);
    // The first answer after a change may have been asked for before it.
    else if (++looks > 1 && !runs.length && !held && !water.level.some((v, i) => i % 4 === 1 && v > 0)) wet = false;
  }

  sim.start(cells, scale);
  paper();
  if (from) {
    put(from);
    ({ step, wet } = from);
    dry(false);
  }

  return {
    cells,
    strokes,
    get step() { return step; },
    get wet() { return wet; },
    get begun() { return painted; },
    get canUndo() { return undo.canUndo; },
    get canRedo() { return undo.canRedo; },
    get traces() { return wet ? stage.traces : []; },

    setWalls(next) {
      walls = new Uint8Array(next);
      stage.setWalls(walls);
      paper();
    },
    show,
    settle: (before, after) => void undo.push({ kind: 'settings', before, after }),
    begin: () => undo.push({ kind: 'stroke', kept: keep() }),
    dab: take,
    hold: (dab) => void (held = dab),
    tilt,
    dry,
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
      if (owed < 1) return false;
      for (; owed >= 1; owed--) {
        if (held && step - dabbed >= HELD) take([held]);
        stage.step();
        step++;
      }
      frames++;
      look();
      return true;
    },

    wash() {
      const now = stage.board.tilt;
      undo.push({ kind: 'stroke', kept: keep() });
      sim.clear();
      lapse.show([]);
      [events, origin, latest, held, painted, wet, step] = [[], null, null, null, false, false, 0];
      undone++;
      stage.board = FLAT;
      tilt(now);
    },

    undo: () => travel('undo'),
    redo: () => travel('redo'),

    recording() {
      if (origin || events.length > MOST_EVENTS || step >= MOST_STEPS) return null;
      return { version: 2, cells, scale, seed: sheet.seed, paper: sheet.paper, walls: [], steps: Math.max(1, step, (events.at(-1)?.step ?? 0) + 1), events };
    },

    async state() {
      const [now, count] = [undone, events.length];
      const at = { step, board: stage.board, wet };
      const snapshot = sim.snapshot();
      const planes = await sim.pack(snapshot);
      if (!planes) return null;
      sim.release(snapshot);
      const state = { planes, ...at };
      if (now !== undone) return state; // what came before it was undone meanwhile
      latest = { state, count };
      if (count > MOST_EVENTS) {
        events = events.slice(count);
        origin = state;
        latest = null;
      }
      return state;
    },

    async repaint(pause) {
      undo.forget(); // the snapshots went with the graphics card
      sim.start(cells, scale);
      paper();
      const { state, count } = latest ?? { state: origin, count: 0 };
      if (state) put(state);
      else stage.board = FLAT;
      const begin = state?.step ?? 0;
      for (const at of replay(stage, events.slice(count), begin, step)) {
        if ((at - begin) % 30) continue;
        sim.wet(); // waits for the card
        await pause(at - begin, step - begin);
      }
    },

    free: () => undo.clear(),
  };
}
