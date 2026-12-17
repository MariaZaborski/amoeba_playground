// Shared by separate.frag and print.frag; the renderer puts it after the #version line.
precision highp float;
precision highp int;

const float PI = 3.14159265;

vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }
vec3 toSrgb(vec3 c) { return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); }

uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}

/** White noise per integer cell, in [0, 1]. */
float cellNoise(vec2 p, uint seed) {
  uvec2 q = uvec2(ivec2(floor(p)) + ivec2(1 << 20));
  return float(pcg(q.x ^ pcg(q.y ^ pcg(seed)))) / 4294967295.0;
}

float valueNoise(vec2 p, uint seed) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cellNoise(i, seed), cellNoise(i + vec2(1, 0), seed), f.x),
             mix(cellNoise(i + vec2(0, 1), seed), cellNoise(i + vec2(1, 1), seed), f.x), f.y);
}

float fbm(vec2 p, uint seed) {
  return 0.5 * valueNoise(p, seed) + 0.3 * valueNoise(p * 2.03, seed + 7u) + 0.2 * valueNoise(p * 4.1, seed + 13u);
}

mat2 rotation(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, s, -s, c);
}

/** How much a colour (sRGB, on white) reads as line art: dark and nearly grey. */
float lineMask(vec3 g) {
  float luma = dot(g, vec3(0.3, 0.59, 0.11));
  float chroma = max(g.r, max(g.g, g.b)) - min(g.r, min(g.g, g.b));
  return smoothstep(0.45, 0.2, luma) * smoothstep(0.24, 0.08, chroma);
}

/** A picture pixel composited on white, so transparent pixels read as bare paper. */
vec3 onWhite(vec4 s) { return s.rgb + (1.0 - s.a); } // s is premultiplied

out vec4 outColor;
