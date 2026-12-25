// What a Living Tachie link and an undo step hold: how the portrait moves and what it is for. The drawings and the
// painted hair stay out, as they are the artist's own.
import type { TachieRequest } from '../../core/contract';

/** The file size to stay under: a free CCFOLIA room's, a CCFOLIA PRO room's, or none. */
export type Target = 'free' | 'pro' | 'any';

export interface TachieProject {
  /** The shoulder line, as a share of the figure's height from its top; null follows the drawing. */
  shoulders: number | null;
  /** 0 to 1. */
  breath: number;
  lean: number;
  /** How far painted hair and cloth sway, 0 to 1. */
  wave: number;
  blinks: boolean;
  /** Seconds. */
  length: number;
  seed: number;
  target: Target;
  /** Keep the canvas the artist drew on, so that other portraits of the character line up with this one. */
  wholeCanvas: boolean;
}

export const defaultProject = (): TachieProject => ({
  shoulders: null,
  breath: 0.5,
  lean: 0.3,
  wave: 0.5,
  blinks: true,
  length: 6,
  seed: 7,
  target: 'free',
  wholeCanvas: false,
});

/** Body poses a second, at most; `hold` leaves out the ones that hardly differ. */
export const POSES = 12;

/** What there is to move. */
export interface Has { closed: boolean; open: boolean; sway: boolean }

export function tachieRequest(p: TachieProject, talks: boolean, hold: number, has: Has): TachieRequest {
  return {
    version: 1,
    duration: Math.round(p.length * 1e6),
    poses: POSES,
    hold,
    seed: p.seed,
    breath: p.breath,
    lean: p.lean,
    wave: has.sway ? p.wave : 0,
    blinks: p.blinks && has.closed,
    talks: talks && has.open,
  };
}
