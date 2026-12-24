// An Acsta project: every setting of the page, as plain data. Undo snapshots it and links carry it.
import type { PlateRequest } from '../../core/contract';

export interface AcstaProject {
  piece: 'standee' | 'keychain';
  /** The drawing's longer side, in millimetres. */
  size: number;
  /** Millimetres. */
  thickness: number;
  /** Clear acrylic between the drawing and the cut, in millimetres. */
  margin: number;
  base: 'oval' | 'rectangle' | 'rounded';
  /** The base's size in millimetres; 0 lets it follow the piece. */
  baseWidth: number;
  baseDepth: number;
  /** How wide the tab under the foot is, in millimetres; 0 lets it follow the drawing's size. */
  tab: number;
  /** Where along the outline the hole is, 0 to 1 clockwise from the top. */
  holeAt: number;
  holeDiameter: number;
  /** Opacity of the white behind the ink, 0 to 1. */
  white: number;
  /** What is behind the white: the front's drawing again, nothing, or a picture of its own, which links leave out. */
  back: 'same' | 'white' | 'own';
  /** Where the light comes from, in degrees: 0 is straight behind the piece, negative is left. */
  lightTurn: number;
  lightStrength: number;
  /** How much brighter than in real life the light bent onto the table is. */
  tableLight: number;
  background: 'mat' | 'color' | 'transparent';
  /** #rrggbb */
  backgroundColor: string;
  frame: 'square' | '4:5' | '9:16';
  /** The piece's turn on the table, in radians. */
  turn: number;
  /** How far the camera looks down, in degrees. */
  pitch: number;
  spinning: boolean;
}

export function defaultProject(reducedMotion: boolean): AcstaProject {
  return {
    piece: 'standee',
    size: 100,
    thickness: 3,
    margin: 2.8,
    base: 'oval',
    baseWidth: 0,
    baseDepth: 0,
    tab: 0,
    holeAt: 0,
    holeDiameter: 3,
    white: 1,
    back: 'same',
    lightTurn: -38,
    lightStrength: 1,
    tableLight: 10,
    background: 'mat',
    backgroundColor: '#e8e2da',
    frame: 'square',
    turn: 0.5,
    pitch: 13,
    spinning: !reducedMotion,
  };
}

/** What the Haskell core needs to cut this project's plate from a drawing on the given grid. */
export function plateRequest(p: AcstaProject, d: { gridWidth: number; gridHeight: number }): PlateRequest {
  return {
    version: 1,
    piece: p.piece,
    width: d.gridWidth,
    height: d.gridHeight,
    mmPerCell: p.size / Math.max(d.gridWidth, d.gridHeight),
    margin: p.margin,
    hole: p.piece === 'keychain' ? { at: p.holeAt, diameter: p.holeDiameter } : null,
    ...(p.piece === 'standee' && p.tab > 0 ? { tab: p.tab } : {}),
    ...(p.piece === 'standee' && p.baseWidth > 0 && p.baseDepth > 0 ? { base: { width: p.baseWidth, depth: p.baseDepth } } : {}),
  };
}

/** The size of exports, in pixels. */
export function frameSize(frame: AcstaProject['frame']): { width: number; height: number } {
  return { width: 1080, height: { square: 1080, '4:5': 1350, '9:16': 1920 }[frame] };
}

/**
 * The project after an undo or redo of the step between `to` and `from`. The piece may have turned by itself since,
 * so it stays at the angle of `now` unless the step is what turned it.
 */
export function stepTo(to: AcstaProject, from: AcstaProject, now: AcstaProject): AcstaProject {
  return to.turn === from.turn && to.pitch === from.pitch ? { ...to, turn: now.turn, pitch: now.pitch } : to;
}
