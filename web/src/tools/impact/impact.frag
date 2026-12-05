#version 300 es
// Draws one frame of Impact Frames. Every per-frame number arrives as a uniform from the timeline;
// the only randomness here is hashing u_linesSeed into the shape of the focus lines.
precision highp float;
precision highp int;

uniform sampler2D u_image;   // the picture, already composited over white
uniform vec2 u_size;         // canvas size in pixels
uniform vec2 u_shake;        // offset, as a fraction of the picture
uniform float u_zoom;        // 1 = no zoom
uniform int u_flash;         // 0 none, 1 invert, 2 high contrast
uniform float u_linesAmount; // 0 = no lines
uniform vec2 u_linesCenter;  // 0..1, origin top-left
uniform float u_linesPhase;  // rotation in turns
uniform uint u_linesSeed;

in vec2 v_uv;                // 0..1, origin top-left
out vec4 outColor;

const float TAU = 6.28318530718;
const float WEDGES = 96.0;

uint hashU(uint x) {
  x ^= x >> 16; x *= 0x7feb352du;
  x ^= x >> 15; x *= 0x846ca68bu;
  x ^= x >> 16;
  return x;
}

float rand(uint wedge, uint channel) {
  return float(hashU(wedge * 3u + channel + hashU(u_linesSeed))) / 4294967296.0;
}

// 1 where a focus line covers this pixel, 0 elsewhere.
float focusLines(vec2 uv) {
  vec2 p = (uv - u_linesCenter) * vec2(u_size.x / u_size.y, 1.0);
  float r = length(p);
  float turns = fract(atan(p.y, p.x) / TAU + u_linesPhase);
  float a = turns * WEDGES;
  uint wedge = uint(floor(a));
  float local = fract(a) - 0.5;

  if (rand(wedge, 0u) < 0.3) return 0.0;                           // gaps between lines
  float inner = mix(0.85, 0.2, u_linesAmount) + 0.18 * rand(wedge, 1u);
  float width = (0.2 + 0.7 * rand(wedge, 2u)) * mix(0.35, 1.0, u_linesAmount);
  float taper = smoothstep(inner, inner + 0.35, r);                 // thin tip near the center
  float half_ = 0.5 * width * taper;
  float aa = WEDGES / (TAU * max(r, 1e-3) * u_size.y) + 1e-4;     // one pixel, in wedge units (no derivative seams)
  float coverage = 1.0 - smoothstep(half_ - aa, half_ + aa, abs(local));
  return coverage * smoothstep(inner, inner + 0.04, r);              // nothing inside the inner radius
}

void main() {
  vec2 src = (v_uv - 0.5) / u_zoom + 0.5 - u_shake;
  vec3 color = texture(u_image, src).rgb;

  if (u_linesAmount > 0.0) color = mix(color, vec3(0.0), focusLines(v_uv));

  if (u_flash == 1) {
    color = 1.0 - color;
  } else if (u_flash == 2) {
    float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = vec3(step(0.5, lum));
  }
  outColor = vec4(color, 1.0);
}
