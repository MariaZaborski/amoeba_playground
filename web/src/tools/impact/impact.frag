#version 300 es
// Pass 2 of Impact Frames, in screen space: camera (zoom, shake), the smear pulled outward from the impact point,
// the lines, then the invert / high-contrast flashes. With u_linesOnly it draws only the lines, as they would look on
// this frame, on a transparent background. Every per-frame number arrives as a uniform from the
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
uniform uint u_linesSteadySeed; // the same through an impact: speed lines keep their shape while they travel
uniform float u_linesTravel;    // picture heights speed lines have moved since the impact began
uniform int u_linesShape;    // 0 none, 1 rays, 2 spikes, 3 speed
uniform float u_linesLength; // longest line, in picture heights
uniform float u_smearAmount; // 0..1 from the timeline
uniform vec2 u_smearCenter;
uniform float u_smearScale;  // longest streak, in picture heights
uniform int u_cone;
uniform vec2 u_direction;
uniform float u_halfSpreadCos;
uniform vec3 u_dark;
uniform vec3 u_light;
uniform int u_showMask;
uniform int u_linesOnly;     // 1: only the lines, alpha = how much of the pixel they cover
uniform sampler2D u_cutout;  // the picture as loaded: a = its own alpha
uniform int u_behind;        // 1: a background is set, and the lines pass behind the picture's opaque pixels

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

// For speed lines: one value per lane and streak, the same on every frame of the impact.
float steadyRand(uint lane, uint streak, uint channel) {
  return float(hashU(hashU(lane * 3u + channel + hashU(u_linesSteadySeed)) + streak)) / 4294967296.0;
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
  float root = 0.03 + 0.06 * rand(wedge, 1u);
  float len = (0.3 + 0.7 * rand(wedge, 2u)) * u_linesAmount * u_linesLength;
  float along = (r - root) / max(len, 1e-3);
  if (along < 0.0 || along > 1.0) return 0.0;
  float half_ = (0.05 + 0.16 * rand(wedge, 4u)) * pow(1.0 - along, 1.3) * mix(0.5, 1.0, u_linesAmount);
  float aa = WEDGES / (TAU * max(r, 1e-3) * u_size.y) + 1e-4;
  return 1.0 - smoothstep(half_ - aa, half_ + aa, abs(local));
}

// Speed lines: wavy streaks parallel to u_direction, behind the point (opposite the way it moves), drawn on the
// background only. Each lane holds a row of streaks that travels backward by u_linesTravel, so they fly past.
float speed(vec2 p, vec2 src) {
  const float LANE = 0.016;
  float behind = -dot(p, u_direction);
  float across = dot(p, vec2(-u_direction.y, u_direction.x));
  // How far behind the point streaks reach; they fade in just behind the point and out over the last part.
  float reach = 0.06 + u_linesAmount * (0.3 + 1.2 * u_linesLength);
  if (behind < 0.02 || behind > reach) return 0.0;
  float a = across / LANE + 4096.0;
  uint lane = uint(floor(a));
  // Position along the lane in the streaks' own frame, so the waves travel with them.
  float x = behind - u_linesTravel;
  float wave = 0.25 * sin(x * 30.0 + TAU * steadyRand(lane, 0u, 5u));
  lane = uint(floor(a + wave));
  float local = fract(a + wave) - 0.5;
  // Lanes thin out away from the point's own line.
  float side = abs(across) / (0.15 + 0.35 * u_linesLength);
  if (steadyRand(lane, 0u, 0u) < 0.45 + 0.55 * side) return 0.0;
  // One streak per cell along the lane, of random length and place, some cells empty.
  float cell = 0.12 + 0.5 * u_linesLength;
  float c = x / cell + 4096.0 + 8.0 * steadyRand(lane, 0u, 1u);
  uint streak = uint(floor(c));
  if (steadyRand(lane, streak, 6u) < 0.35) return 0.0;
  float len = 0.35 + 0.55 * steadyRand(lane, streak, 2u);
  float s = (fract(c) - (1.0 - len) * steadyRand(lane, streak, 7u)) / len;
  if (s < 0.0 || s > 1.0) return 0.0;
  float fade = smoothstep(0.02, 0.08, behind) * (1.0 - smoothstep(0.6 * reach, reach, behind));
  float half_ = (0.08 + 0.22 * steadyRand(lane, streak, 4u)) * pow(sin(3.14159265 * s), 0.6) * fade;
  float aa = 1.0 / (LANE * u_size.y) + 1e-4;
  vec3 paint = texture(u_paint, src).rgb;
  float subject = clamp(texture(u_mask, src).r + paint.r - paint.g, 0.0, 1.0);
  return (1.0 - smoothstep(half_ - aa, half_ + aa, abs(local))) * fade * (1.0 - step(0.5, subject));
}

vec3 flashed(vec3 c) {
  if (u_flash == 1) return 1.0 - c;
  if (u_flash == 2) return vec3(step(0.5, dot(c, vec3(0.2126, 0.7152, 0.0722))));
  return c;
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

  vec3 lineColor = mono ? ink : vec3(0.0);
  float cover = 0.0;
  if (u_linesAmount > 0.0 && u_linesShape > 0 && !protect) {
    vec2 p = (v_uv - u_linesCenter) * vec2(aspect, 1.0);
    float r = length(p);
    vec2 dir = r > 1e-5 ? p / r : vec2(0.0);
    float turns = fract(atan(p.y, p.x) / TAU + u_linesPhase);
    if (u_linesShape == 3) {
      cover = speed(p, src);
    } else if (u_linesShape == 2) {
      // A burst stands out against whatever is under it: light spikes on dark, dark spikes on light.
      vec3 span = u_light - u_dark;
      float toneHere = dot(span, span) > 1e-4 ? dot(color - u_dark, span) / dot(span, span) : 0.0;
      lineColor = mono ? (toneHere > 0.5 ? u_dark : u_light) : vec3(0.0);
      cover = spikes(p, r, turns) * coneAt(dir);
    } else {
      cover = rays(p, r, turns) * coneAt(dir);
    }
    // In front of the background, behind the character. The lines-only PNG keeps them whole, for layering elsewhere.
    float front = u_behind == 1 ? 1.0 - texture(u_cutout, src).a : 1.0;
    color = mix(color, lineColor, cover * front);
  }

  if (u_linesOnly == 1) {
    outColor = vec4(flashed(lineColor) * cover, cover); // the canvas takes premultiplied alpha
    return;
  }

  color = flashed(color);

  if (u_showMask == 1) {
    vec3 paint = texture(u_paint, src).rgb;
    float subject = clamp(texture(u_mask, src).r + paint.r - paint.g, 0.0, 1.0);
    color = mix(color, vec3(1.0, 0.18, 0.1), 0.45 * step(0.5, subject));
    color = mix(color, vec3(0.1, 0.55, 1.0), 0.5 * step(0.5, paint.b));
  }
  outColor = vec4(color, 1.0);
}
