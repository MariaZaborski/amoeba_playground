// Shared by every stage. Pictures are y-up in textures and in gl_FragCoord. u_scale is pixels in a reference pixel.
precision highp float;
precision highp int;
precision highp sampler2D;

// Light adds up in linear values; a square is close enough to the sRGB curve here, and exact both ways.
vec3 toLight(vec3 c) { return c * c; }
vec3 fromLight(vec3 c) { return sqrt(max(c, 0.0)); }
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

uvec3 pcg3(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 random3(ivec2 cell, uint seed) { return vec3(pcg3(uvec3(uvec2(cell + 32768), seed))) / 4294967295.0; }

/** Three smooth noises at once, 0 to 1, one new value for each unit of p. */
vec3 noise3(vec2 p, uint seed) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  ivec2 c = ivec2(i);
  return mix(
    mix(random3(c, seed), random3(c + ivec2(1, 0), seed), f.x),
    mix(random3(c + ivec2(0, 1), seed), random3(c + ivec2(1, 1), seed), f.x),
    f.y);
}
