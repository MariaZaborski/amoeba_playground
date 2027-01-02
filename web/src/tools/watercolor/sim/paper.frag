// The paper: height, the water it holds, and the lineart's walls (0 to 1).
uniform sampler2D u_walls;
uniform uint u_seed;
uniform float u_grain;
uniform float u_depth;
uniform vec2 u_capacity;
out vec4 o_paper;

uint mixIn(uint h, uint x) {
  h = (h ^ x) * 0x9E3779B1u;
  return h ^ (h >> 15);
}
float corner(uint o, uint m, uint n) {
  uint h = mixIn(mixIn(mixIn(mixIn(0x811C9DC5u, u_seed), o), m), n);
  h = (h ^ (h >> 16)) * 0x85EBCA6Bu;
  h = (h ^ (h >> 13)) * 0xC2B2AE35u;
  h = h ^ (h >> 16);
  return float(h >> 8) / 16777216.0; // unit(h), as far as a float holds it
}
float noise(uint o, vec2 at) {
  vec2 q = at / (u_grain / float(1u << o));
  vec2 base = floor(q);
  vec2 f = q - base;
  f = f * f * (3.0 - 2.0 * f);
  uint m = uint(base.x), n = uint(base.y);
  return mix(mix(corner(o, m, n), corner(o, m + 1u, n), f.x), mix(corner(o, m, n + 1u), corner(o, m + 1u, n + 1u), f.x), f.y);
}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec2 at = vec2(c);
  float h = 0.5 + u_depth * ((4.0 * noise(0u, at) + 2.0 * noise(1u, at) + noise(2u, at)) / 7.0 - 0.5);
  o_paper = vec4(h, mix(u_capacity.x, u_capacity.y, h), texelFetch(u_walls, c, 0).r, 1.0);
}
