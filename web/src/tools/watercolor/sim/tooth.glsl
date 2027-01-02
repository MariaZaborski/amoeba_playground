// The sheet's tooth, from the seed alone. `p` is in cells of a grid of scale 1, so the simulation (per cell) and the
// picture (per pixel) read the same sheet. "Paper" in contract/README.md.
uniform uint u_seed;
uniform float u_grain;
uniform float u_depth;
uniform float u_fibre;

uint mixIn(uint h, uint x) {
  h = (h ^ x) * 0x9E3779B1u;
  return h ^ (h >> 15);
}
float corner(uint o, int m, int n) {
  uint h = mixIn(mixIn(mixIn(mixIn(0x811C9DC5u, u_seed), o), uint(m)), uint(n));
  h = (h ^ (h >> 16)) * 0x85EBCA6Bu;
  h = (h ^ (h >> 13)) * 0xC2B2AE35u;
  h = h ^ (h >> 16);
  return float(h >> 8) / 16777216.0; // unit(h), as far as a float holds it
}
float noise(uint o, vec2 q) {
  vec2 base = floor(q);
  vec2 f = q - base;
  f = f * f * (3.0 - 2.0 * f);
  int m = int(base.x), n = int(base.y);
  return mix(mix(corner(o, m, n), corner(o, m + 1, n), f.x), mix(corner(o, m, n + 1), corner(o, m + 1, n + 1), f.x), f.y);
}
/** 0 to 1, the hollows low. */
float toothAt(vec2 p) {
  vec2 q = p / u_grain;
  q += 0.55 * (vec2(noise(3u, 0.9 * q), noise(4u, 0.9 * q)) - 0.5);
  float bumps = 0.46 * noise(0u, q) + 0.34 * noise(1u, 1.9 * vec2(0.8 * q.x - 0.6 * q.y, 0.6 * q.x + 0.8 * q.y)) + 0.2 * noise(2u, 4.1 * q);
  float fibre = noise(5u, vec2(0.18 * p.x + 3.0 * noise(6u, 0.1 * p), p.y));
  return clamp(0.5 + 1.7 * u_depth * (bumps - 0.5) + u_fibre * (fibre - 0.5), 0.0, 1.0);
}
/** 0 to 1: where the sheet takes water more and less readily, over wide patches. */
float broadAt(vec2 p) { return 0.65 * noise(7u, p / 48.0) + 0.35 * noise(8u, p / 19.0); }
