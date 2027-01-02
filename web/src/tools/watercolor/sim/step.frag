// Pass 4, every cell: water, damp and paint move through its four faces; then the paper drinks, the water dries and
// paint settles and lifts; last, the runs pass over.
#define RUNS 12
uniform sampler2D u_flow; // coarse, filtered: velocity, and how deep inside a wet area a cell lies
uniform vec2 u_pull;      // the tilt: how hard it pulls water to the right and down
uniform float u_drip;
uniform float u_level;
uniform float u_film;
uniform vec3 u_hold;      // the edge: its hold, and how much more a tip and how much less a notch holds
uniform float u_slope;
uniform float u_mixing;
uniform float u_evaporation;
uniform float u_edgeEvaporation;
uniform float u_absorption;
uniform float u_swell;
uniform float u_capillary;
uniform float u_minimum;
uniform float u_threshold;
uniform float u_settle;
uniform float u_lift;
uniform float u_rim;
uniform vec2 u_staining;
uniform vec2 u_spread;
uniform int u_runs;
uniform vec4 u_head[RUNS];   // at, half width, water it leaves at once
uniform vec4 u_from[RUNS];   // where it was, the share it draws at its spring, the spring's half width
uniform vec2 u_spring[RUNS];
uniform vec4 u_runK[RUNS];
uniform vec3 u_runB[RUNS];
uniform float u_trail;
layout(location = 0) out vec4 o_water;
layout(location = 1) out vec4 o_carried;
layout(location = 2) out vec4 o_settled;
layout(location = 3) out vec4 o_body;

const float LIMIT = 0.2;

struct Cell { vec4 water; Paint paint; vec4 paper; };
Cell read(ivec2 c) { return Cell(texelFetch(u_water, c, 0), carriedAt(c), texelFetch(u_paper, c, 0)); }

/** The share of a's water that may enter b: dry paper holds the edge of a wash, more at a tip than in a notch. */
float freed(Cell a, Cell b, float share) {
  float wet = min(1.0, b.water.r / u_film + b.water.g / u_threshold);
  float held = u_hold.x * (0.8 + 0.2 * b.paper.r) * (0.6 + 0.8 * b.paper.a) * mix(u_hold.y, u_hold.z, smoothstep(0.15, 0.6, share)) * (1.0 - wet);
  return a.water.r > held ? 1.0 - held / a.water.r : 0.0;
}
/** Deep water runs, a thin film hardly moves. */
float run(float depth) { return depth * depth / (0.35 + 0.5 * depth * depth); }
/** What a hands to b through their face: water and damp, and paint. `flow` is the velocity from a to b and the share. */
void through(Cell a, Cell b, vec2 flow, float pull, out vec2 water, out Paint paint) {
  float open = (1.0 - a.paper.b) * (1.0 - b.paper.b);
  float u = clamp(flow.x + u_level * (a.water.r - b.water.r) + pull * run(pull > 0.0 ? a.water.r : b.water.r), -LIMIT, LIMIT);
  u *= u > 0.0 ? freed(a, b, flow.y) : freed(b, a, flow.y);
  u *= 2.0 / max(2.0, u > 0.0 ? a.water.r : b.water.r); // more would make a deep pool overshoot
  float both = min(1.0, min(a.water.r, b.water.r) / u_film);
  float grain = grainOf(meanK(a.paint.k) + meanK(b.paint.k), a.water.b + b.water.b);
  float v = clamp(u + both * u_slope * (a.paper.r - b.paper.r) * grain, -LIMIT, LIMIT);
  float give = open * (max(v, 0.0) + both * u_mixing), take = open * (max(-v, 0.0) + both * u_mixing);
  paint = Paint(give * a.paint.k - take * b.paint.k, give * a.paint.b - take * b.paint.b);
  float damp = a.water.g > b.water.g
    ? (a.water.g > u_minimum ? max(0.0, min(a.water.g - b.water.g, b.paper.g - b.water.g)) : 0.0)
    : (b.water.g > u_minimum ? -max(0.0, min(b.water.g - a.water.g, a.paper.g - a.water.g)) : 0.0);
  water = open * vec2(u > 0.0 ? u * a.water.r : u * b.water.r, u_capillary * damp);
}
vec3 flowAt(vec2 at) { return texture(u_flow, at / float(u_cell) / vec2(u_coarse)).xyz; }

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec2 at = vec2(c) + 0.5;
  Cell here = read(c);
  vec2 water = here.water.rg;
  Paint carried = here.paint;
  vec2 w;
  Paint p;
  if (c.x > 0) { through(read(c - ivec2(1, 0)), here, flowAt(at - vec2(0.5, 0.0)).xz, u_pull.x, w, p); water += w; carried.k += p.k; carried.b += p.b; }
  if (c.x < u_cells.x - 1) { through(here, read(c + ivec2(1, 0)), flowAt(at + vec2(0.5, 0.0)).xz, u_pull.x, w, p); water -= w; carried.k -= p.k; carried.b -= p.b; }
  if (c.y > 0) { through(read(c - ivec2(0, 1)), here, flowAt(at - vec2(0.0, 0.5)).yz, u_pull.y, w, p); water += w; carried.k += p.k; carried.b += p.b; }
  if (c.y < u_cells.y - 1) { through(here, read(c + ivec2(0, 1)), flowAt(at + vec2(0.0, 0.5)).yz, u_pull.y, w, p); water -= w; carried.k -= p.k; carried.b -= p.b; }
  // Over the low rim of the sheet it drips off.
  float off = (c.x == 0 ? max(0.0, -u_pull.x) : 0.0) + (c.x == u_cells.x - 1 ? max(0.0, u_pull.x) : 0.0) + (c.y == 0 ? max(0.0, -u_pull.y) : 0.0) + (c.y == u_cells.y - 1 ? max(0.0, u_pull.y) : 0.0);
  float stays = 1.0 - min(1.0, u_drip * off);
  water = max(vec2(water.r * stays, water.g), 0.0);
  carried.k = max(carried.k * stays, 0.0);
  carried.b = max(carried.b * stays, 0.0);

  float drunk = min(min(u_absorption, water.r), max(0.0, here.paper.g - water.g) / u_swell);
  float edge = clamp(2.0 * (1.0 - flowAt(at).z), 0.0, 1.0);
  water = vec2(max(0.0, water.r - drunk - u_evaporation - u_edgeEvaporation * edge), water.g + u_swell * drunk);
  Paint settled = settledAt(c);
  float h = here.paper.r;
  if (water.r > 0.0) {
    // The rim settles first and is filled from inside: the dark edge of a wash. Only once it is shallow, or an edge
    // that still moves would lose its paint.
    float rim = 1.0 + u_rim * edge * edge * edge * (1.0 - smoothstep(0.04, 0.16, water.r));
    float g = grainOf(meanK(carried.k), carried.b.z), gs = grainOf(meanK(settled.k), settled.b.z);
    float down = min(0.5, u_settle * rim * (1.0 + g * (0.5 - h)) * (1.0 - (u_spread.x + u_spread.y * g)));
    float up = u_lift * (1.0 + gs * (h - 0.5)) * (1.0 - (u_staining.x + u_staining.y * gs));
    vec4 dk = down * carried.k - up * settled.k;
    vec3 db = down * carried.b - up * settled.b;
    carried.k -= dk; carried.b -= db;
    settled.k += dk; settled.b += db;
  } else {
    water.g = max(0.0, water.g - u_evaporation);
    settled.k += carried.k; settled.b += carried.b;
    carried = Paint(vec4(0.0), vec3(0.0));
  }

  for (int i = 0; i < u_runs; i++) {
    vec2 to = u_head[i].xy, from = u_from[i].xy, way = to - from;
    if (u_from[i].z > 0.0) {
      float q = length(at - u_spring[i]) / u_from[i].w;
      float k = q < 1.0 ? u_from[i].z * (1.0 - q * q) * seen(ivec2(floor(u_spring[i])), c) : 0.0;
      water.r *= 1.0 - k;
      carried.k *= 1.0 - k;
      carried.b *= 1.0 - k;
    }
    float r = u_head[i].z;
    float far = length(at - from - way * clamp(dot(at - from, way) / max(dot(way, way), 1e-5), 0.0, 1.0));
    float q = length(at - to) / r;
    if (far >= r && q >= 1.0) continue;
    float clear = seen(ivec2(floor(from)), c);
    float m = clear * (1.0 - smoothstep(0.55, 1.0, far / (r * (0.72 + 0.25 * here.paper.a))));
    float add = max(0.0, u_trail * m - water.r) + clear * u_head[i].w * max(0.0, 1.0 - q * q);
    water.r += add;
    water.g = max(water.g, min(here.paper.g, 0.5 * m));
    carried.k += add * u_runK[i];
    carried.b += add * u_runB[i];
  }
  o_water = vec4(water, carried.b.z, settled.b.z);
  o_carried = carried.k;
  o_settled = settled.k;
  o_body = vec4(carried.b.xy, settled.b.xy);
}
