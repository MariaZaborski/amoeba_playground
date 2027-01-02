// The board a painting lies on: it takes the events of a recording and runs the steps between them. Painting live and
// painting again from a recording both go through here, so they cannot drift apart.
import type { WaterDab, WaterEvent } from '../../../core/contract';
import { PARAMETERS } from './parameters';
import { moveRuns, startRun, type Run, type Trace } from './runs';
import type { Simulation } from './simulation';

/** What the board holds beside the sheet. */
export interface Board { tilt: [number, number]; drying: boolean; runs: readonly Run[] }
export const FLAT: Board = { tilt: [0, 0], drying: false, runs: [] };

export interface Stage {
  board: Board;
  /** The last step's runs, for drawing their heads. */
  readonly traces: readonly Trace[];
  /** The walls, one byte a cell. */
  setWalls(walls: Uint8Array): void;
  /** Takes events that come before the next step. */
  take(events: readonly WaterEvent[]): void;
  step(): void;
}

/** Whether an event puts something on the sheet. */
export const isDab = (e: WaterEvent): e is WaterEvent & WaterDab => e.kind === 'brush' || e.kind === 'water' || e.kind === 'towel';

export function createStage(sim: Simulation, { cells, scale }: { cells: [number, number]; scale: number }): Stage {
  let board = FLAT;
  let traces: Trace[] = [];
  let walls = new Uint8Array(cells[0] * cells[1]);
  const wallAt = (x: number, y: number) => (x < 0 || y < 0 || x >= cells[0] || y >= cells[1] ? 0 : walls[y * cells[0] + x] / 255);
  return {
    get board() { return board; },
    set board(next) {
      board = next;
      traces = [];
    },
    get traces() { return traces; },
    setWalls: (next) => void (walls = new Uint8Array(next)),
    take(events) {
      const dabs = events.filter(isDab); // nothing else touches the sheet before the step, so their order among the rest is free
      if (dabs.length) sim.dab(dabs);
      for (const e of events) {
        if (e.kind === 'tilt') board = { ...board, tilt: e.tilt };
        else if (e.kind === 'dryer') board = { ...board, drying: e.on };
        else if (e.kind === 'run') board = { ...board, runs: [...board.runs, startRun(PARAMETERS.runs, scale, e)] };
      }
    },
    step() {
      const moved = moveRuns(PARAMETERS.runs, scale, board.tilt, wallAt, cells, [...board.runs]);
      board = { ...board, runs: moved.runs };
      traces = moved.traces;
      sim.step(board, traces);
    },
  };
}

/** Runs the steps from one to another with the events between them, and then takes what came after the last. Yields after every step. */
export function* replay(stage: Stage, events: readonly WaterEvent[], from: number, to: number): Generator<number> {
  let next = 0;
  for (let step = from; step < to; step++) {
    const first = next;
    while (next < events.length && events[next].step === step) next++;
    stage.take(events.slice(first, next));
    stage.step();
    yield step + 1;
  }
  stage.take(events.slice(next));
}
