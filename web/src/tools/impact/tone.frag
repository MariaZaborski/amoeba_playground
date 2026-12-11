#version 300 es
// Pass 1 of Impact Frames, in picture space: the picture itself, or the two-tone light / shadow frame lit from the
// impact point. Alpha carries "ink": the pixels pass 2 smears outward (the light tone in light frames, the dark
// tone in shadow frames).
//
// The light: from each pixel, march toward the impact point and add up how much subject lies in between. Little
// subject in between means the pixel faces the point and is lit; a lot means it is turned away, in shadow.
precision highp float;
precision highp int;

uniform sampler2D u_image;   // the picture, composited over white
uniform sampler2D u_mask;    // r: automatic subject mask
uniform sampler2D u_paint;   // r: add to subject, g: remove from subject, b: protect
uniform vec2 u_size;         // picture size in pixels
uniform int u_style;         // 0 none, 1 invert, 2 high contrast, 3 light, 4 shadow
uniform vec2 u_center;       // impact point, 0..1, origin top-left
uniform uint u_seed;         // shapes the jagged edge of the glow
uniform int u_cone;          // 1: light only inside the cone
uniform vec2 u_direction;    // unit vector, screen space (y down)
uniform float u_halfSpreadCos;
uniform float u_rim;         // in picture heights
uniform float u_reach;       // in picture heights
uniform float u_glow;        // in picture heights
uniform int u_castShadows;
uniform float u_lineDetail;  // luminance below which line art is kept
uniform vec3 u_dark;
uniform vec3 u_light;

in vec2 v_uv;
out vec4 outColor;

const int STEPS = 40;
const float TAU = 6.28318530718;

uint hashU(uint x) {
  x ^= x >> 16; x *= 0x7feb352du;
  x ^= x >> 15; x *= 0x846ca68bu;
  x ^= x >> 16;
  return x;
}

float rand(uint a, uint b) {
  return float(hashU(a * 0x9e3779b1u + hashU(b + hashU(u_seed)))) / 4294967296.0;
}

float subjectAt(vec2 uv) {
  vec3 paint = texture(u_paint, uv).rgb;
  return clamp(texture(u_mask, uv).r + paint.r - paint.g, 0.0, 1.0);
}

void main() {
  vec4 src = texture(u_image, v_uv);
  if (u_style < 3 || texture(u_paint, v_uv).b > 0.5) {
    outColor = vec4(src.rgb, 0.0);
    return;
  }

  float aspect = u_size.x / u_size.y;
  vec2 p = v_uv * vec2(aspect, 1.0);
  vec2 c = u_center * vec2(aspect, 1.0);
  vec2 away = p - c;
  float dist = length(away);
  vec2 dir = dist > 1e-5 ? away / dist : vec2(0.0);

  // Subject between this pixel and the point, in picture heights. A per-pixel offset hides the step pattern.
  uvec2 px = uvec2(gl_FragCoord.xy);
  float jitter = float(hashU(px.x * 1973u + px.y * 9277u) & 1023u) / 1024.0;
  // The hit itself (the fist, the struck object) is where the light comes from, so subject within `source` of
  // the point does not block it.
  float source = 0.015 + 0.6 * u_glow;
  float occluded = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float t = (float(i) + jitter) / float(STEPS);
    if (dist * (1.0 - t) > source) occluded += subjectAt(mix(v_uv, u_center, t));
  }
  occluded *= dist / float(STEPS);

  float inCone = u_cone == 1 ? smoothstep(u_halfSpreadCos - 0.04, u_halfSpreadCos + 0.04, dot(dir, u_direction)) : 1.0;
  float inReach = 1.0 - smoothstep(u_reach * 0.85, u_reach, dist);
  float reached = inCone * inReach;
  float lit = (1.0 - smoothstep(u_rim * 0.8, u_rim * 1.2, occluded)) * reached;

  float subject = smoothstep(0.35, 0.65, subjectAt(v_uv));
  float lum = dot(src.rgb, vec3(0.2126, 0.7152, 0.0722));
  float line = u_lineDetail > 0.0 ? 1.0 - smoothstep(u_lineDetail - 0.04, u_lineDetail + 0.04, lum) : 0.0;

  // A white burst at the point, its edge jagged by angle.
  float turns = atan(dir.y, dir.x) / TAU + 0.5;
  float bin = floor(turns * 28.0);
  float jag = mix(rand(uint(bin), 1u), rand(uint(mod(bin + 1.0, 28.0)), 1u), fract(turns * 28.0));
  float glow = u_glow > 0.0 ? 1.0 - smoothstep(0.0, 0.004, dist - u_glow * (0.55 + 0.9 * jag)) : 0.0;

  float tone; // 1 is the light tone, 0 the dark tone
  if (u_style == 3) {
    // Light on black: only what faces the point lights up; line art cuts through the light.
    tone = max(subject * lit * (1.0 - line), glow);
  } else {
    // Shadow on white: what faces away from the point goes dark, and so does what it hides from the light.
    float castShadow = u_castShadows == 1 ? smoothstep(0.004, 0.02, occluded) * reached : 0.0;
    float dark = max(subject * (1.0 - lit), (1.0 - subject) * castShadow);
    dark = max(dark, line);
    tone = max(1.0 - dark, glow);
  }
  // Two tones only, with a one-pixel-wide edge.
  tone = smoothstep(0.42, 0.58, tone);
  float ink = u_style == 3 ? tone : 1.0 - tone;
  outColor = vec4(mix(u_dark, u_light, tone), ink);
}
