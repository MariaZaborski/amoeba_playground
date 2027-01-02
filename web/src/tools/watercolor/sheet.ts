// The sheets to paint on, and their sizes in pixels.
import { fullSize } from '../../core/still';
import type { Size } from './sim/simulation';

export type Shape = 'portrait' | 'landscape' | 'square';
export const SHAPES: Shape[] = ['portrait', 'landscape', 'square'];
const SIZES: Record<Shape, Size> = { portrait: { width: 3000, height: 4000 }, landscape: { width: 4000, height: 3000 }, square: { width: 3600, height: 3600 } };

/** A sheet's size: smaller only where the graphics card cannot draw it whole. */
export function sheetSize(shape: Shape, maxSide: number): Size {
  const { width, height } = fullSize(SIZES[shape], maxSide);
  return { width, height };
}
