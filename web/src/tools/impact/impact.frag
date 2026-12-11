#version 300 es
// Pass 2 of Impact Frames, in screen space: camera (zoom, shake), the smear pulled outward from the impact point,
// the lines, then the invert / high-contrast flashes. Every per-frame number arrives as a uniform from the
// timeline; the only randomness here is hashing u_linesSeed into the shapes of the lines and the smear.
precision highp float;
precision highp int;

uniform sampler2D u_tone;    // pass 1: rgb colour, a ink
uniform sampler2D u_paint;   // b: protect
uniform sampler2D u_mask;    // r: automatic subject mask, for the mask overlay
uniform vec2 u_size;         // canvas size in pixels
uniform vec2 u_shake;        // offset, as a fraction of the picture
uniform float u_zoom;        // 1 = no zoom
uniform int u_flash;         // 0 none, 1 invert, 2 high contrast, 3 light, 4 shadow
uniform float u_linesAmount; // 0 = no lines
uniform vec2 u_linesCenter;  // 0..1, origin top-left
uniform float u_linesPhase;  // rotation in turns
uniform uint u_linesSeed;
uniform int u_linesShape;    // 0 none, 1 rays, 2 spikes
uniform float u_smearAmount; // 0..1 from the timeline
uniform vec2 u_smearCenter;
uniform float u_smearScale;  // longest streak, in picture heights
uniform int u_cone;
uniform vec2 u_direction;
uniform float u_halfSpreadCos;
uniform vec3 u_dark;
uniform vec3 u_light;
uniform int u_showMask;

in vec2 v_uv;                // 0..1, origin top-left
out vec4 outColor;

const float TAU = 6.28318530718;
const int SMEAR_STEPS = 32;

uint hashU(uint x) {
  x ^= x >> 16; x *= 0x7feb352du;
  x ^= x >> 15; x *= 0x846ca68bu;
  x ^= x >> 16;
  return x;
}

float rand(uint bin, uint channel) {
  return float(hashU(bin * 3u + channel + hashU(u_linesSeed))) / 4294967296.0;
}

// The tone texture was drawn by pass 1 into a framebuffer, whose rows run bottom to top.
vec4 toneAt(vec2 uv) {
  return texture(u_tone, vec2(uv.x, 1.0 - uv.y));
}

float coneAt(vec2 dir) {
  return u_cone == 1 ? smoothstep(u_halfSpreadCos - 0.04, u_halfSpreadCos + 0.04, dot(dir, u_direction)) : 1.0;
}

// Thin focus lines (集中線), thickening away from the center.
float rays(vec2 p, float r, float turns) {
  const float WEDGES = 96.0;
  float a = turns * WEDGES;
  uint wedge = uint(floor(a));
  float local = fract(a) - 0.5;
  if (rand(wedge, 0u) < 0.3) return 0.0;
  float inner = mix(0.85, 0.2, u_linesAmount) + 0.18 * rand(wedge, 1u);
  float width = (0.2 + 0.7 * rand(wedge, 2u)) * mix(0.35, 1.0, u_linesAmount);
  float taper = smoothstep(inner, inner + 0.35, r);
  float half_ = 0.5 * width * taper;
  float aa = WEDGES / (TAU * max(r, 1e-3) * u_size.y) + 1e-4;
  return (1.0 - smoothstep(half_ - aa, half_ + aa, abs(local))) * smoothstep(inner, inner + 0.04, r);
}

// Burst spikes: thick at the root near the point, tapering to a sharp tip.
float spikes(vec2 p, float r, float turns) {
  const float WEDGES = 40.0;
  float a = turns * WEDGES;
  uint wedge = uint(floor(a));
  float local = fract(a) - 0.5 + 0.4 * (rand(wedge, 3u) - 0.5);
  if (rand(wedge, 0u) < 0.45) return 0.0;
  float root = 0.06 + 0.1 * rand(wedge, 1u);
  float len = (0.2 + 0.8 * rand(wedge, 2u)) * u_linesAmount;
  float along = (r - root) / max(len, 1e-3);
  if (along < 0.0 || along > 1.0) return 0.0;
  float half_ = (0.05 + 0.16 * rand(wedge, 4u)) * pow(1.0 - along, 1.3) * mix(0.5, 1.0, u_linesAmount);
  float aa = WEDGES / (TAU * max(r, 1e-3) * u_size.y) + 1e-4;
  return 1.0 - smoothstep(half_ - aa, half_ + aa, abs(local));
}

void main() {
  vec2 src = (v_uv - 0.5) / u_zoom + 0.5 - u_shake;
  vec4 base = toneAt(src);
  vec3 color = base.rgb;
  bool mono = u_flash >= 3;
  vec3 ink = u_flash == 3 ? u_light : u_dark;
  bool protect = texture(u_paint, src).b > 0.5;
  float aspect = u_size.x / u_size.y;

  if (u_smearAmount > 0.0 && !protect) {
    vec2 p = src * vec2(aspect, 1.0);
    vec2 away = p - u_smearCenter * vec2(aspect, 1.0);
    float r = length(away);
    vec2 dir = r > 1e-5 ? away / r : vec2(0.0);
    float turns = atan(dir.y, dir.x) / TAU + 0.5;
    float bin = floor(turns * 180.0);
    float len = u_smearAmount * u_smearScale * (0.3 + 0.7 * rand(uint(bin), 7u)) * coneAt(dir);
    if (mono) {
      // Ink is dragged outward along the line from the point: a streak tapers as it leaves its source.
      // A per-pixel offset turns the step pattern into grain, which the threshold below keeps crisp.
      uvec2 px = uvec2(gl_FragCoord.xy);
      float jitter = float(hashU(px.x * 7919u + px.y * 104729u) & 1023u) / 1024.0;
      float streak = 0.0;
      for (int j = 1; j <= SMEAR_STEPS; j++) {
        float f = (float(j) - jitter) / float(SMEAR_STEPS);
        vec2 q = (p - dir * len * f) / vec2(aspect, 1.0);
        streak = max(streak, toneAt(q).a * (1.0 - f));
      }
      color = mix(color, ink, smoothstep(0.42, 0.5, streak) * (1.0 - base.a));
    } else {
      // A zoom blur away from the point.
      vec3 sum = vec3(0.0);
      for (int j = 0; j < SMEAR_STEPS; j++) {
        float f = float(j) / float(SMEAR_STEPS);
        sum += toneAt((p - dir * len * f) / vec2(aspect, 1.0)).rgb;
      }
      color = sum / float(SMEAR_STEPS);
    }
  }

  if (u_linesAmount > 0.0 && u_linesShape > 0 && !protect) {
    vec2 p = (v_uv - u_linesCenter) * vec2(aspect, 1.0);
    float r = length(p);
    vec2 dir = r > 1e-5 ? p / r : vec2(0.0);
    float turns = fract(atan(p.y, p.x) / TAU + u_linesPhase);
    float cover = (u_linesShape == 1 ? rays(p, r, turns) : spikes(p, r, turns)) * coneAt(dir);
    color = mix(color, mono ? ink : vec3(0.0), cover);
  }

  if (u_flash == 1) {
    color = 1.0 - color;
  } else if (u_flash == 2) {
    float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = vec3(step(0.5, lum));
  }

  if (u_showMask == 1) {
    vec3 paint = texture(u_paint, src).rgb;
    float subject = clamp(texture(u_mask, src).r + paint.r - paint.g, 0.0, 1.0);
    color = mix(color, vec3(1.0, 0.18, 0.1), 0.45 * step(0.5, subject));
    color = mix(color, vec3(0.1, 0.55, 1.0), 0.5 * step(0.5, paint.b));
  }
  outColor = vec4(color, 1.0);
}
