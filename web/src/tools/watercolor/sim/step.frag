// Pass 4, every cell: water, damp and pigment move through its four faces, and then the paper drinks, the water dries
// and pigment settles and lifts.
uniform sampler2D u_water;   // r the water on the paper, g the water in it
uniform sampler2D u_carried; // pigment in the water
uniform sampler2D u_settled; // pigment on the paper
uniform sampler2D u_paper;   // r height, g capacity, b wall
uniform sampler2D u_flow;    // coarse, filtered
uniform float u_level;
uniform float u_slope;
uniform float u_mixing;
uniform float u_hold;
uniform float u_evaporation;
uniform float u_edgeEvaporation;
uniform float u_absorption;
uniform float u_capillary;
uniform float u_minimum;
uniform float u_threshold;
uniform float u_settle;
uniform float u_lift;
uniform vec4 u_granulation; // of each slot
uniform vec4 u_staining;
uniform vec4 u_spread;
layout(location = 0) out vec4 o_water;
layout(location = 1) out vec4 o_carried;
layout(location = 2) out vec4 o_settled;

const float LIMIT = 0.2;

struct Cell { vec2 water; vec4 carried; vec3 paper; };

Cell read(ivec2 c) { return Cell(texelFetch(u_water, c, 0).rg, texelFetch(u_carried, c, 0), texelFetch(u_paper, c, 0).rgb); }

/** The share of a's water that may enter b: dry paper holds a drop's edge, wet and damp paper does not. */
float freed(Cell a, Cell b) {
  float wet = min(1.0, b.water.r / u_hold + b.water.g / u_threshold);
  float held = u_hold * (0.5 + b.paper.r) * (1.0 - wet);
  return a.water.r > held ? 1.0 - held / a.water.r : 0.0;
}
/** What a hands to b through their face, water and damp first, for a velocity from a to b. */
void through(Cell a, Cell b, float velocity, out vec2 water, out vec4 pigment) {
  float open = (1.0 - a.paper.b) * (1.0 - b.paper.b);
  float u = clamp(velocity + u_level * (a.water.r - b.water.r), -LIMIT, LIMIT);
  u *= u > 0.0 ? freed(a, b) : freed(b, a);
  float both = min(1.0, min(a.water.r, b.water.r) / u_hold);
  vec4 v = clamp(u + both * u_slope * (a.paper.r - b.paper.r) * u_granulation, -LIMIT, LIMIT);
  pigment = open * (max(v, 0.0) * a.carried + min(v, 0.0) * b.carried + both * u_mixing * (a.carried - b.carried));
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
  vec2 water = here.water;
  vec4 carried = here.carried;
  vec2 w;
  vec4 p;
  if (c.x > 0) { through(read(c - ivec2(1, 0)), here, flowAt(at - vec2(0.5, 0.0)).x, w, p); water += w; carried += p; }
  if (c.x < u_cells.x - 1) { through(here, read(c + ivec2(1, 0)), flowAt(at + vec2(0.5, 0.0)).x, w, p); water -= w; carried -= p; }
  if (c.y > 0) { through(read(c - ivec2(0, 1)), here, flowAt(at - vec2(0.0, 0.5)).y, w, p); water += w; carried += p; }
  if (c.y < u_cells.y - 1) { through(here, read(c + ivec2(0, 1)), flowAt(at + vec2(0.0, 0.5)).y, w, p); water -= w; carried -= p; }
  water = max(water, 0.0);
  carried = max(carried, 0.0);

  float drunk = min(min(u_absorption, water.r), max(0.0, here.paper.g - water.g));
  float edge = clamp(2.0 * (1.0 - flowAt(at).z), 0.0, 1.0);
  water = vec2(max(0.0, water.r - drunk - u_evaporation - u_edgeEvaporation * edge), water.g + drunk);
  vec4 settled = texelFetch(u_settled, c, 0);
  if (water.r > 0.0) {
    vec4 down = carried * (1.0 - here.paper.r * u_granulation) * u_settle * (1.0 - u_spread);
    vec4 up = settled * (1.0 + (here.paper.r - 1.0) * u_granulation) * u_lift * (1.0 - u_staining);
    carried += up - down;
    settled += down - up;
  } else {
    water.g = max(0.0, water.g - u_evaporation);
    settled += carried;
    carried = vec4(0.0);
  }
  o_water = vec4(water, 0.0, 1.0);
  o_carried = carried;
  o_settled = settled;
}
