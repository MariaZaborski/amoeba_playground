#version 300 es
// Pass 1 of Impact Frames, in picture space: the picture itself, or the two-tone light / shadow frame lit from the
// impact point. Alpha carries "ink": the pixels pass 2 smears outward (the light tone in light frames, the dark
// tone in shadow frames).
//
// The light: a subject pixel near the outline is lit when that stretch of outline faces the impact point and no
// other part of the subject stands between it and the point. Shadow frames darken the rest of the outline.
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
uniform float u_rim;         // width of the lit edge, in picture heights
uniform float u_reach;       // in picture heights
uniform float u_glow;        // in picture heights
uniform int u_castShadows;
uniform float u_shade;       // how far shadow reaches in from the subject's edge, in picture heights; >= 1 fills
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

// Looks around `uv` at `radius`: x is 1 where background lies that close (an outline), yz points from the
// subject out to the background.
vec3 edgeAt(vec2 uv, float aspect, float radius) {
  float least = 1.0;
  vec2 out_ = vec2(0.0);
  for (int i = 0; i < 12; i++) {
    float a = TAU * float(i) / 12.0;
    vec2 d = vec2(cos(a), sin(a));
    vec2 off = vec2(d.x / aspect, d.y) * radius;
    float near_ = subjectAt(uv + 0.5 * off);
    float far_ = subjectAt(uv + off);
    least = min(least, min(near_, far_));
    out_ -= d * (near_ + far_);
  }
  float l = length(out_);
  return vec3(1.0 - smoothstep(0.35, 0.65, least), l > 1e-4 ? out_ / l : vec2(0.0));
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
  float subject = smoothstep(0.35, 0.65, subjectAt(v_uv));

  // Subject between this pixel and the point, in picture heights, not counting the stretch of subject the pixel
  // itself sits in: an arm pointing at the point does not shade itself. A per-pixel offset hides the step pattern.
  uvec2 px = uvec2(gl_FragCoord.xy);
  float jitter = float(hashU(px.x * 1973u + px.y * 9277u) & 1023u) / 1024.0;
  // The hit itself (the fist, the struck object) is where the light comes from, so subject within `source` of
  // the point does not block it.
  float source = 0.015 + 0.6 * u_glow;
  bool inOwn = subject > 0.5;
  float occluded = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float t = (float(i) + jitter) / float(STEPS);
    float s = subjectAt(mix(v_uv, u_center, t));
    if (inOwn && s < 0.5) inOwn = false;
    if (!inOwn && dist * (1.0 - t) > source) occluded += s;
  }
  occluded *= dist / float(STEPS);
  float open_ = 1.0 - smoothstep(0.006, 0.02, occluded);

  float inCone = u_cone == 1 ? smoothstep(u_halfSpreadCos - 0.04, u_halfSpreadCos + 0.04, dot(dir, u_direction)) : 1.0;
  float inReach = 1.0 - smoothstep(u_reach * 0.85, u_reach, dist);
  float reached = inCone * inReach;
  // Near the point everything is lit; further out, only outline that faces it.
  vec3 rim = edgeAt(v_uv, aspect, u_rim);
  float facing = smoothstep(-0.35, 0.15, dot(rim.yz, -dir));
  float atSource = 1.0 - smoothstep(source, source * 1.5, dist);
  float lit = max(rim.x * facing * open_, atSource) * reached;

  float lum = dot(src.rgb, vec3(0.2126, 0.7152, 0.0722));
  float line = u_lineDetail > 0.0 ? 1.0 - smoothstep(u_lineDetail - 0.04, u_lineDetail + 0.04, lum) : 0.0;

  // A white burst at the point, its edge jagged by angle.
  float turns = atan(dir.y, dir.x) / TAU + 0.5;
  float bin = floor(turns * 28.0);
  float jag = mix(rand(uint(bin), 1u), rand(uint(mod(bin + 1.0, 28.0)), 1u), fract(turns * 28.0));
  float glow = u_glow > 0.0 ? 1.0 - smoothstep(0.0, 0.004, dist - u_glow * (0.55 + 0.9 * jag)) : 0.0;

  float tone; // 1 is the light tone, 0 the dark tone
  if (u_style == 3) {
    // Light on black: lit outline only; line art cuts through the light.
    tone = max(subject * lit * (1.0 - line), glow);
  } else {
    // Shadow on white: outline that is not lit goes dark, as deep as u_shade (all of it when u_shade >= 1), and
    // so does background the subject hides from the point.
    float depth = u_shade >= 1.0 ? 1.0 : edgeAt(v_uv, aspect, u_shade).x;
    float castShadow = u_castShadows == 1 ? (1.0 - open_) * reached : 0.0;
    float dark = max(subject * (1.0 - lit) * depth, (1.0 - subject) * castShadow);
    dark = max(dark, line);
    tone = max(1.0 - dark, glow);
  }
  // Two tones only, with a one-pixel-wide edge.
  tone = smoothstep(0.42, 0.58, tone);
  float ink = u_style == 3 ? tone : 1.0 - tone;
  outColor = vec4(mix(u_dark, u_light, tone), ink);
}
