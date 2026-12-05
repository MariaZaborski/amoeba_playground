// Stateless 32-bit hash shared with the Haskell core. See "hash32" in contract/README.md.
// All arithmetic is on unsigned 32-bit integers and wraps.

function mix(h: number, x: number): number {
  h = Math.imul((h ^ x) >>> 0, 0x9e3779b1) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

export function hash32(seed: number, a: number, b: number, c: number): number {
  let h = 0x811c9dc5;
  h = mix(h, seed >>> 0);
  h = mix(h, a >>> 0);
  h = mix(h, b >>> 0);
  h = mix(h, c >>> 0);
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Maps a hash to [0, 1). */
export function unit(h: number): number {
  return h / 4294967296;
}

/** Maps a hash to [-1, 1). */
export function signed(h: number): number {
  return unit(h) * 2 - 1;
}
