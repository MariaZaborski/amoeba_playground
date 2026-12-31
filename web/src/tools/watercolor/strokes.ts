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
