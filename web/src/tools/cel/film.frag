// What the film and the transfer do to the photographed picture, new in every frame.
uniform sampler2D u_photo;
uniform sampler2D u_glow;
uniform vec2 u_size;
uniform vec2 u_weave; // pixels, y-up
uniform float u_margin; // pixels the frame is cropped by, so the weave never shows an edge
uniform float u_halation;
uniform float u_film;
uniform float u_fade;
uniform float u_grain; // standard deviation, 0 to 1
uniform float u_grainSize; // pixels
uniform uint u_grainSeed;
out vec4 color;

/** Soft grain with a standard deviation of 1: clumps of two sizes. The dye layers share some of it. */
vec3 grainAt(vec2 p) {
  vec2 q = p / u_grainSize;
  mat2 turn = mat2(0.8, 0.6, -0.6, 0.8); // so the two grids never line up
  vec3 n = 0.6 * (noise3(q, u_grainSeed) - 0.5) + 0.6 * (noise3(turn * q * 0.46 + 9.7, u_grainSeed + 1u) - 0.5);
  return (0.3 * (n.x + n.y + n.z) + 0.65 * n) * 5.4;
}

void main() {
  vec2 middle = 0.5 * u_size;
  vec2 at = (middle + (gl_FragCoord.xy - middle) * (1.0 - 2.0 * u_margin / u_size.x) - u_weave) / u_size;
  vec3 photo = texture(u_photo, at).rgb;

  if (u_halation > 0.0) {
    // Light that bounced off the film's back, red first, into what is darker beside it.
    vec3 own = max(toLight(photo) - 0.45, 0.0) / 0.55;
    vec3 spill = max(toLight(texture(u_glow, at).rgb) - own, 0.0);
    photo = fromLight(toLight(photo) + u_halation * luma(spill) * vec3(0.9, 0.34, 0.2));
  }

  // A soft shoulder and toe: neither pure white nor pure black, whites a little warm.
  vec3 s = photo + 0.3 * photo * (1.0 - photo) * (2.0 * photo - 1.0);
  s = mix(vec3(luma(s)), s, 1.06);
  s = vec3(0.036, 0.033, 0.045) + s * (vec3(0.962, 0.948, 0.915) - vec3(0.036, 0.033, 0.045));
  vec3 c = mix(photo, s, u_film);

  if (u_grain > 0.0) {
    float y = clamp(luma(c), 0.0, 1.0);
    float middleTones = 0.45 + 2.2 * y * (1.0 - y);
    c += grainAt(gl_FragCoord.xy) * vec3(1.0, 1.0, 2.0) * u_grain * middleTones;
  }

  // An old transfer: blacks lifted and reddish, whites dull, less color.
  vec3 old = mix(vec3(luma(c)), c, 0.66);
  old = vec3(0.21, 0.128, 0.118) + old * (vec3(0.93, 0.9, 0.83) - vec3(0.21, 0.128, 0.118));
  color = vec4(clamp(mix(c, old, u_fade), 0.0, 1.0), 1.0);
}
