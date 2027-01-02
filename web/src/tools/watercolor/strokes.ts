// From a pointer's path to dabs, and from a pen's way of lying to the brush's shape.

export type Point = [number, number];
export type Tool = 'brush' | 'water' | 'towel';

/** A drag leaves a dab every quarter of its radius (contract/README.md, "Recordings"). */
export const SPACING = 0.25;

/** The dabs from `last`, where one already is, towards `to`. The rest of the way waits for the next move. */
export function dabsAlong(last: Point, to: Point, radius: number): Point[] {
  const [dx, dy] = [to[0] - last[0], to[1] - last[1]];
  const gap = SPACING * radius;
  const count = Math.floor(Math.hypot(dx, dy) / gap);
  const length = Math.hypot(dx, dy);
  return Array.from({ length: count }, (_, i) => [last[0] + (dx * gap * (i + 1)) / length, last[1] + (dy * gap * (i + 1)) / length]);
}

/** Where a click at `at` drops its ink: right there, or on a line, where nothing holds, in the nearest cell without a full wall, if one is within `reach` cells. */
export function besideLine(at: Point, walls: Uint8Array, [w, h]: [number, number], reach: number): Point {
  const wall = (x: number, y: number) => walls[y * w + x] === 255;
  const [cx, cy] = [Math.floor(at[0]), Math.floor(at[1])];
  if (cx < 0 || cy < 0 || cx >= w || cy >= h || !wall(cx, cy)) return at;
  let best = at;
  let nearest = reach;
  for (let y = Math.max(0, Math.floor(cy - reach)); y <= Math.min(h - 1, cy + reach); y++)
    for (let x = Math.max(0, Math.floor(cx - reach)); x <= Math.min(w - 1, cx + reach); x++) {
      const away = Math.hypot(x + 0.5 - at[0], y + 0.5 - at[1]);
      if (away > nearest || wall(x, y)) continue;
      nearest = away;
      best = [x + 0.5, y + 0.5];
    }
  return best;
}

/** What a pen says of itself: how much of the brush's size it presses down, and its lean and turn if it knows them. */
export interface Hand { size: number; lean?: number; turn?: number }

type PenEvent = Pick<PointerEvent, 'pointerType' | 'pressure' | 'tiltX' | 'tiltY'> & { altitudeAngle?: number; azimuthAngle?: number };

/** A pen lying this far from upright, in radians, leans the brush all the way. */
const LYING = Math.PI / 3;

export function handOf(e: PenEvent): Hand {
  if (e.pointerType !== 'pen') return { size: 1 };
  const size = e.pressure > 0 ? 0.25 + 0.75 * Math.min(1, 1.4 * e.pressure) : 1;
  const [x, y] = [e.tiltX, e.tiltY].map((t) => Math.tan((t * Math.PI) / 180));
  const upright = e.altitudeAngle ?? Math.atan2(1, Math.hypot(x, y));
  const away = Math.PI / 2 - upright;
  if (away < 0.02) return { size }; // upright, or a pen that does not know
  return { size, lean: Math.min(1, away / LYING), turn: ((e.azimuthAngle ?? Math.atan2(y, x)) + 2 * Math.PI) % Math.PI };
}
