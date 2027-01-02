// Pass 3, coarse: the water's velocity, in cells a step, how deep inside a wet area a cell lies, and the water around it,
// which pulls on the next step: thick water draws the thin beside it in.
uniform sampler2D u_level;
uniform sampler2D u_flow;
uniform sampler2D u_gates;
uniform float u_reach;
uniform float u_pressure;
uniform float u_tension;
uniform float u_viscosity;
uniform float u_drag;
out vec4 o_flow;

const float LIMIT = 0.2;

vec4 level(ivec2 c) { return texelFetch(u_level, clamp(c, ivec2(0), u_coarse - 1), 0); }
vec4 speed(ivec2 c) { return texelFetch(u_flow, clamp(c, ivec2(0), u_coarse - 1), 0); }
vec2 gates(ivec2 c) { return texelFetch(u_gates, clamp(c, ivec2(0), u_coarse - 1), 0).gb; }
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec3 sum = vec3(0.0);
  int far = min(16, int(ceil(u_reach)));
  float sigma = 0.5 * u_reach;
  for (int k = -far; k <= far; k++) {
    float weight = exp(-0.5 * float(k * k) / (sigma * sigma));
    sum += weight * level(c + ivec2(0, k)).gba;
  }
  vec4 here = level(c);
  vec2 v = vec2(0.0);
  if (here.r > 0.0) {
    vec4 right = speed(c + ivec2(1, 0)), left = speed(c - ivec2(1, 0)), below = speed(c + ivec2(0, 1)), above = speed(c - ivec2(0, 1));
    v = speed(c).xy;
    vec2 around = right.xy + left.xy + below.xy + above.xy - 4.0 * v;
    vec2 gate = gates(c);
    vec2 after = vec2(level(c + ivec2(1, 0)).r, level(c + ivec2(0, 1)).r) - here.r;
    vec2 before = here.r - vec2(level(c - ivec2(1, 0)).r, level(c - ivec2(0, 1)).r);
    after *= min(gate, vec2(gates(c + ivec2(1, 0)).x, gates(c + ivec2(0, 1)).y));
    before *= min(gate, vec2(gates(c - ivec2(1, 0)).x, gates(c - ivec2(0, 1)).y));
    vec2 rise = (u_pressure * (after + before) - u_tension * vec2(right.a - left.a, below.a - above.a)) / (2.0 * float(u_cell));
    v = gate * clamp(v * (1.0 - u_drag) + u_viscosity * around - rise, -LIMIT, LIMIT);
  }
  o_flow = sum.z > 0.0 ? vec4(v, sum.y / sum.z, sum.x / sum.z) : vec4(v, 1.0, 0.0);
}
