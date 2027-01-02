// Pass 3, coarse: the water's velocity, in cells a step, and how deep inside a wet area a cell lies.
uniform sampler2D u_level;
uniform sampler2D u_flow;
uniform sampler2D u_gates;
uniform float u_reach;
uniform float u_pressure;
uniform float u_viscosity;
uniform float u_drag;
out vec4 o_flow;

const float LIMIT = 0.2;

vec4 level(ivec2 c) { return texelFetch(u_level, clamp(c, ivec2(0), u_coarse - 1), 0); }
vec2 speed(ivec2 c) { return texelFetch(u_flow, clamp(c, ivec2(0), u_coarse - 1), 0).xy; }
vec2 gates(ivec2 c) { return texelFetch(u_gates, clamp(c, ivec2(0), u_coarse - 1), 0).gb; }
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec2 sum = vec2(0.0);
  int far = min(16, int(ceil(u_reach)));
  float sigma = 0.5 * u_reach;
  for (int k = -far; k <= far; k++) {
    float weight = exp(-0.5 * float(k * k) / (sigma * sigma));
    sum += weight * level(c + ivec2(0, k)).ba;
  }
  vec4 here = level(c);
  vec2 v = vec2(0.0);
  if (here.g > 0.0) {
    v = speed(c);
    vec2 around = speed(c + ivec2(1, 0)) + speed(c - ivec2(1, 0)) + speed(c + ivec2(0, 1)) + speed(c - ivec2(0, 1)) - 4.0 * v;
    vec2 gate = gates(c);
    vec2 after = vec2(level(c + ivec2(1, 0)).r, level(c + ivec2(0, 1)).r) - here.r;
    vec2 before = here.r - vec2(level(c - ivec2(1, 0)).r, level(c - ivec2(0, 1)).r);
    after *= min(gate, vec2(gates(c + ivec2(1, 0)).x, gates(c + ivec2(0, 1)).y));
    before *= min(gate, vec2(gates(c - ivec2(1, 0)).x, gates(c - ivec2(0, 1)).y));
    vec2 rise = (after + before) / (2.0 * float(u_cell));
    v = gate * clamp(v * (1.0 - u_drag) + u_viscosity * around - u_pressure * rise, -LIMIT, LIMIT);
  }
  o_flow = vec4(v, sum.y > 0.0 ? sum.x / sum.y : 1.0, 1.0);
}
