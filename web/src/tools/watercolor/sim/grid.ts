// How many cells a painting gets: more where the graphics card keeps up.
import { PARAMETERS, REFERENCE_CELLS, scaled } from './parameters';
import type { Simulation, Size } from './simulation';

export const FINE_CELLS = 1024;
/** The most a frame's steps may take on the fine grid, in ms: half a frame at 60 per second. */
const MOST_PER_FRAME = 8;
/** The contract's limit on a grid's side. A very long picture gets fewer cells on its shorter side. */
const MOST_CELLS = 2048;

/** The grid for a picture, with `shorter` cells on its shorter side, and its scale. */
export function gridFor({ width, height }: Size, shorter: number): { cells: [number, number]; scale: number } {
  const perPixel = Math.min(shorter / Math.min(width, height), MOST_CELLS / Math.max(width, height));
  const cells = [width, height].map((n) => Math.max(1, Math.round(n * perPixel))) as [number, number];
  return { cells, scale: Math.min(4, Math.max(0.25, (perPixel * Math.min(width, height)) / REFERENCE_CELLS)) };
}

/** Times some steps on an empty fine grid, and gives the cells the shorter side should have. */
export function timeGrid(sim: Simulation, now: () => number = () => performance.now()): { shorter: number; msPerStep: number } {
  const steps = 12;
  sim.start([FINE_CELLS, FINE_CELLS], FINE_CELLS / REFERENCE_CELLS);
  sim.setPaper('medium', 0, new Uint8Array(FINE_CELLS * FINE_CELLS));
  const flat = { tilt: [0, 0], drying: false } as const;
  for (let i = 0; i < 2; i++) sim.step(flat, []);
  sim.wet(); // waits for the card, which compiles the shaders now
  const start = now();
  for (let i = 0; i < steps; i++) sim.step(flat, []);
  sim.wet();
  const msPerStep = (now() - start) / steps;
  const perFrame = scaled(PARAMETERS, FINE_CELLS / REFERENCE_CELLS).stepsPerSecond / 60;
  return { shorter: msPerStep * perFrame <= MOST_PER_FRAME ? FINE_CELLS : REFERENCE_CELLS, msPerStep };
}
