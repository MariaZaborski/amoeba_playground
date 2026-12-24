// The mean of the samples, on the screen's scale.
precision highp float;
precision highp sampler2D;
uniform sampler2D u_sum;
uniform float u_samples;
out vec4 o_color;

// Khronos PBR Neutral with a later shoulder and without its dark offset, so ink keeps its colour: only light above
// 0.9 is compressed, towards white.
vec3 toScreen(vec3 c) {
  const float START = 0.9;
  float peak = max(c.r, max(c.g, c.b));
  if (peak > START) {
    float room = 1.0 - START, squeezed = 1.0 - room * room / (peak + room - START);
    c = mix(c * squeezed / peak, vec3(squeezed), 1.0 - 1.0 / (0.15 * (peak - squeezed) + 1.0));
  }
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec4 mean = texelFetch(u_sum, ivec2(gl_FragCoord.xy), 0) / u_samples;
  o_color = mean.a <= 0.0 ? vec4(0.0) : vec4(toScreen(mean.rgb / mean.a) * mean.a, mean.a);
}
