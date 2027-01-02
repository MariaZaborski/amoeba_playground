// Print pass: one frame of the riso print. Every plate offset, crease and the torn corner arrive as uniforms
// from risoFrames; this pass only draws them. Positions are canvas pixels, y-up, with the page at (0,0)..u_page.
uniform sampler2D u_coverage;
uniform sampler2D u_picture;
uniform vec2 u_page;          // page size in canvas pixels
uniform float u_pad;          // margin around the page
uniform vec2 u_scale;         // drawing-buffer pixels per canvas pixel: 1 in the preview, more in a full-size still
uniform int u_view;           // 0 print, 1 the original over paper
uniform int u_inks;
uniform vec3 u_ink[4];        // linear RGB
uniform float u_density[4];   // per plate
uniform int u_linePlate;      // -1 for none
uniform vec3 u_paper;
uniform vec4 u_background;    // linear RGB and alpha; alpha 0 leaves it transparent
uniform int u_binding;        // 0 none, 1 left, 2 right

uniform mat3x2 u_plate[4];    // page point to the plate point drawn there, canvas pixels, y-up (renderer.ts plateSampling)
uniform uint u_grainSeed[4];

uniform int u_creases;
uniform vec2 u_creasePoint[4];
uniform vec2 u_creaseNormal[4];
uniform float u_creaseWeight[4];
uniform vec2 u_cornerPoint;
uniform float u_cornerSize;   // canvas pixels; negative when no corner is torn

uniform int u_screen;         // 0 grain, 1 dots
uniform float u_screenAngle[4];
uniform float u_cell;         // grain or dot size, canvas pixels
uniform float u_coverageScale;
uniform float u_lineTexture;
uniform float u_grain;
uniform float u_uneven;
uniform float u_fibre;
uniform float u_machine;      // how much the machine marks the print
uniform int u_lastInk;        // printed last, so nothing rolls over it
uniform float u_warp;
uniform float u_wrinkles;
uniform float u_yellowing;
uniform float u_tears;
uniform float u_fade;
uniform uint u_seed;
uniform uint u_wearSeed;

float shortSide() { return min(u_page.x, u_page.y); }

// Behind the page: the background with the page's soft shadow, as linear RGB and alpha.
vec4 background(vec2 p) {
  float m = shortSide();
  p -= vec2(0.006, -0.008) * m;
  vec2 d = max(max(-p, p - u_page), 0.0);
  float shadow = u_pad > 0.0 ? exp(-length(d) / (0.012 * m)) : 0.0;
  return vec4(u_background.rgb * (1.0 - 0.45 * shadow), max(u_background.a, 0.4 * shadow));
}

vec4 premultiplied(vec4 c) { return vec4(toSrgb(c.rgb) * c.a, c.a); }

float ridged(vec2 p, uint seed) { return 1.0 - abs(2.0 * fbm(p, seed) - 1.0); }
float wrinkleHeight(vec2 p) { return ridged(p * 0.007, u_wearSeed + 300u) * 0.6 + ridged(p * 0.019, u_wearSeed + 310u) * 0.4; }

struct Page {
  vec2 q;       // where the point lands on the flat page
  float shade;  // light on the bent paper
  float crack;  // ink rubbed off along folds and wrinkles
};

// Warp, wrinkles and creases.
Page pageShape(vec2 p) {
  float m = shortSide();
  Page g;
  g.q = p + (vec2(fbm(p * 0.0018, u_wearSeed + 50u), fbm(p * 0.0018, u_wearSeed + 60u)) - 0.5) * u_warp * 0.035 * m;
  g.shade = 1.0 + (fbm(p * 0.0012, u_wearSeed + 70u) - 0.5) * u_warp * 0.22;
  g.crack = 0.0;
  if (u_wrinkles > 0.0) {
    float h = wrinkleHeight(g.q);
    vec2 slope = vec2(wrinkleHeight(g.q + vec2(2, 0)) - h, wrinkleHeight(g.q + vec2(0, 2)) - h) / 2.0;
    g.shade += clamp(dot(slope, vec2(-0.7, 0.7)) * u_wrinkles * 9.0, -0.35, 0.35);
    g.q += slope * u_wrinkles * 30.0;
    g.crack = max(g.crack, smoothstep(0.93, 0.985, h) * u_wrinkles * 0.8 * step(0.35, cellNoise(g.q * 0.7, u_wearSeed + 330u)));
  }
  for (int k = 0; k < 4; k++) {
    if (k >= u_creases) break;
    float w = u_creaseWeight[k];
    float d = dot(g.q - u_creasePoint[k], u_creaseNormal[k]);
    float ad = abs(d);
    g.shade += sign(d) * 0.07 * w * exp(-ad / (0.18 * m)) - 0.16 * w * exp(-ad / 1.6) + 0.06 * w * exp(-abs(d + 2.5) / 1.5);
    g.q += u_creaseNormal[k] * sign(d) * w * 1.2;
    g.crack = max(g.crack, w * (1.0 - smoothstep(0.6, 2.4, ad)) * step(0.3, fbm(g.q * 0.25, u_wearSeed + uint(k) * 17u)));
  }
  return g;
}

struct Edge {
  float inside;    // distance inside the rough edge; negative off the page
  float rim;       // the torn paper's white fibre rim
  float distance;  // distance to the straight edge
};

// Rough edges, small tears and the torn corner.
Edge edges(vec2 q) {
  float m = shortSide();
  Edge e;
  e.distance = min(min(q.x, u_page.x - q.x), min(q.y, u_page.y - q.y));
  float side = q.x < min(u_page.x - q.x, min(q.y, u_page.y - q.y)) ? 0.0
             : (u_page.x - q.x < min(q.y, u_page.y - q.y) ? 1.0 : (q.y < u_page.y - q.y ? 2.0 : 3.0));
  float along = side < 2.0 ? q.y : q.x;
  float cut = fbm(vec2(along * 0.06, side * 11.0), u_wearSeed + 80u) * (0.6 + u_tears * 3.0)
            + smoothstep(0.6, 0.86, valueNoise(vec2(along * 0.009, side * 7.0), u_wearSeed + 90u)) * u_tears * 0.07 * m
              * (0.4 + 0.9 * fbm(vec2(along * 0.05, side), u_wearSeed + 95u));
  vec2 dc = abs(q - u_cornerPoint);
  float corner = (dc.x + dc.y) - u_cornerSize + fbm(q * 0.08, u_wearSeed + 97u) * 4.0;
  e.inside = min(e.distance - cut, corner);
  e.rim = (1.0 - smoothstep(0.0, 1.5 + u_tears * 3.0, e.inside)) * step(1.2, cut + max(0.0, u_cornerSize - (dc.x + dc.y) + 4.0));
  return e;
}

// The shadow of a binding gutter, as a factor on the light.
float binding(vec2 q) {
  if (u_binding == 0) return 1.0;
  float x = u_binding == 1 ? q.x : u_page.x - q.x;
  return 1.0 - 0.62 * exp(-x / (0.09 * u_page.x)) + 0.06 * exp(-abs(x - 0.2 * u_page.x) / (0.06 * u_page.x));
}

// A page point as the machine feeds it, in millimetres of a print 297 mm long: across from the middle, and along.
vec2 fed(vec2 q) {
  vec2 p = u_page.y >= u_page.x ? vec2(q.x - 0.5 * u_page.x, q.y) : vec2(q.y - 0.5 * u_page.y, q.x);
  return p * 297.0 / max(u_page.x, u_page.y);
}

// What the machine makes of a tone: pale ones are lost, and solids are a little darker in front of the three nozzles.
float machineTone(float cov, vec2 q) {
  float across = fed(q).x * max(u_page.x, u_page.y) / (297.0 * shortSide());
  float between = 0.5 - 0.5 * cos(6.0 * PI * across);
  return cov * mix(1.0, smoothstep(0.01, 0.06, cov), u_machine) * (1.0 - 0.14 * u_machine * between * smoothstep(0.5, 0.85, cov));
}

// What is left of plate i's ink: pinholes and tide marks in solids, and the tread of the roller, 25 mm wide, that
// runs over the wet ink when the next one prints.
float machineLeaves(int i, float cov, vec2 q, uint plateSeed) {
  vec2 mm = fed(q);
  float solid = smoothstep(0.7, 0.9, cov) * u_machine;
  float left = 1.0 - step(1.0 - 0.012 * solid, cellNoise(mm / 0.3, plateSeed + 31u));
  float tide = abs(fract(3.0 * fbm(mm * 0.03, plateSeed + 33u)) - 0.5);
  left *= 1.0 - 0.22 * solid * (1.0 - smoothstep(0.0, 0.035, tide)) * smoothstep(0.4, 0.7, valueNoise(mm * 0.05, plateSeed + 35u));
  if (i != u_lastInk) {
    float strip = 1.0 - smoothstep(11.5, 12.8, abs(mm.x));
    float tread = smoothstep(0.35, 0.65, 0.5 + 0.5 * sin(mm.y * 2.6 + abs(mm.x) * 1.5)) * smoothstep(0.25, 0.7, valueNoise(vec2(mm.x * 0.5, mm.y * 0.06), plateSeed + 37u));
    left *= 1.0 - 0.4 * u_machine * strip * tread * smoothstep(0.35, 0.8, cov);
  }
  return left;
}

// How much ink plate i lays at q, 0..1: coverage, uneven inking, the screen, flaws and solid line art.
float plateInk(int i, vec2 q) {
  uint plateSeed = u_seed * 31u + uint(i) * 977u;  // the same in every frame
  uint frameSeed = u_grainSeed[i];                  // new in every frame of the boil
  vec2 r = u_plate[i] * vec3(q, 1.0);
  vec2 uv = r / u_page;
  if (any(lessThan(uv, vec2(0))) || any(greaterThan(uv, vec2(1)))) return 0.0;

  float cov = texture(u_coverage, uv)[i] * u_coverageScale * u_density[i];
  cov *= clamp(mix(1.0, 0.35 + 1.25 * fbm(r * 0.0035, plateSeed + 3u), u_uneven), 0.0, 1.25);
  cov = clamp(cov, 0.0, 1.0);
  if (u_machine > 0.0) cov = machineTone(cov, q);

  float ink;
  float grainValue = 0.0;
  if (u_screen == 1) {
    vec2 cell = rotation(u_screenAngle[i]) * r / u_cell;
    float d = length(fract(cell) - 0.5) * 1.41421;
    d += (valueNoise(r * 0.7, frameSeed + 1u) - 0.5) * 0.35 * u_grain;
    float radius = sqrt(cov);
    float aa = fwidth(d) * 0.9;
    ink = cov < 0.004 ? 0.0 : 1.0 - smoothstep(radius - aa, radius + aa, d);
  } else {
    float size = max(u_cell * 0.4, 0.75);
    grainValue = 0.65 * cellNoise(r / size, frameSeed + 2u) + 0.35 * valueNoise(r / (size * 1.7), frameSeed + 4u);
    ink = step(grainValue, cov * 1.02);
  }

  float flaw = (1.0 - smoothstep(0.78, 0.86, valueNoise(r * 0.22, frameSeed + 9u)) * u_grain * 0.9)
             * (1.0 - step(1.0 - u_grain * 0.07, cellNoise(r * 0.8, frameSeed + 11u)))
             * mix(1.0, 0.82 + 0.36 * fbm(r * 0.05, plateSeed + 21u), u_grain);
  ink *= flaw;
  if (u_machine > 0.0) ink *= machineLeaves(i, cov, q, plateSeed);

  if (i == u_linePlate) {
    float line = lineMask(onWhite(texture(u_picture, uv)));
    float aa = fwidth(line) * 0.75 + 0.03;
    float solid = smoothstep(0.5 - aa, 0.5 + aa, line) * min(u_density[i], 1.0);
    solid *= mix(1.0, flaw * step(grainValue, 0.88), u_lineTexture);
    ink = max(ink, solid);
  }
  return clamp(ink, 0.0, 1.0);
}

// Yellowing toward the edges, foxing spots, and the torn rim.
vec3 age(vec3 col, vec2 q, float edgeRub, float rim) {
  float yellow = u_yellowing * (0.5 + 0.5 * edgeRub + 0.25 * (fbm(q * 0.004, u_wearSeed + 140u) - 0.5));
  col *= mix(vec3(1), vec3(1.0, 0.9, 0.68), clamp(yellow, 0.0, 1.0));
  if (u_yellowing > 0.35) {
    float fox = smoothstep(0.83, 0.9, valueNoise(q * 0.045, u_wearSeed + 150u)) * (u_yellowing - 0.35) * 1.4;
    col *= mix(vec3(1), vec3(0.86, 0.74, 0.58), clamp(fox, 0.0, 1.0));
  }
  return mix(col, u_paper * mix(vec3(1), vec3(1.0, 0.95, 0.86), u_yellowing) * 1.04, rim * 0.85);
}

void main() {
  vec2 p = gl_FragCoord.xy / u_scale - u_pad;
  bool onPage = all(greaterThanEqual(p, vec2(0))) && all(lessThanEqual(p, u_page));

  if (u_view == 1) {
    if (!onPage) { outColor = premultiplied(background(p)); return; }
    vec4 s = texture(u_picture, p / u_page);
    outColor = vec4(toSrgb(mix(u_paper, toLinear(s.a > 0.0 ? s.rgb / s.a : vec3(0.0)), s.a)), 1.0); // s is premultiplied
    return;
  }

  Page g = pageShape(p);
  Edge e = edges(g.q);
  if (e.inside < 0.0) { outColor = premultiplied(background(g.q)); return; }

  float shade = g.shade * binding(g.q);
  float fibre = fbm(vec2(g.q.x * 0.06, g.q.y * 0.6) * rotation(0.4), u_seed + 91u) * 0.7 + cellNoise(g.q, u_seed + 5u) * 0.3;
  vec3 col = u_paper * (1.0 - u_fibre * 0.14 * fibre);
  float edgeRub = 1.0 - smoothstep(0.0, 0.08 * shortSide(), e.distance);
  float fade = 1.0 - u_fade * (0.35 + 0.35 * fbm(g.q * 0.003, u_wearSeed + 120u) + 0.3 * edgeRub);
  for (int i = 0; i < 4; i++) {
    if (i >= u_inks) break;
    float ink = plateInk(i, g.q) * (1.0 - g.crack) * (1.0 - e.rim);
    col *= 1.0 - ink * (1.0 - u_ink[i]) * 0.93 * fade;
  }
  col = age(col, g.q, edgeRub, e.rim);
  col *= clamp(shade, 0.4, 1.25);
  outColor = vec4(toSrgb(col), 1.0);
}
