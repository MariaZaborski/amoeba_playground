// From a pointer's path to dabs.

export type Point = [number, number];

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
