// What the brushes do: bring water up to their own depth, leave paint, lift some; or, for the towel, take both away.
#define MOST 16
uniform int u_count;
uniform vec4 u_place[MOST]; // at, half width and half height
uniform vec4 u_brush[MOST]; // the turn's cosine and sine, the depth it brings, how dry it is (0 to 1)
uniform vec4 u_inkK[MOST];  // the paint in water of depth 1, as Paint.k
uniform vec4 u_inkB[MOST];  // as Paint.b; a is the share of settled paint it lifts, or below 0 the towel's strength
uniform vec4 u_rates;       // fill, feed, leave, dry
uniform float u_most;       // how often its depth a brush that feeds on may bring
uniform float u_wets;       // how much of the added water dampens the paper
layout(location = 0) out vec4 o_water;
layout(location = 1) out vec4 o_carried;
layout(location = 2) out vec4 o_settled;
layout(location = 3) out vec4 o_body;

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec4 water = texelFetch(u_water, c, 0);
  Paint carried = carriedAt(c), settled = settledAt(c);
  vec4 paper = texelFetch(u_paper, c, 0);
  for (int i = 0; i < u_count; i++) {
    vec2 away = gl_FragCoord.xy - u_place[i].xy;
    vec2 turn = u_brush[i].xy;
    vec2 own = vec2(turn.x * away.x + turn.y * away.y, turn.x * away.y - turn.y * away.x) / u_place[i].zw;
    float m = 1.0 - smoothstep(0.8, 1.0, length(own) + 0.12 * (paper.r - 0.5));
    if (m <= 0.0) continue;
    m *= seen(ivec2(floor(u_place[i].xy)), c);
    float dry = u_brush[i].w;
    if (u_inkB[i].a < 0.0) {
      float k = -u_inkB[i].a * m;
      float had = min(1.0, 3.0 * (water.r + water.g));
      float rub = k * (0.05 + 0.3 * had);
      water.r *= 1.0 - k;
      water.g *= 1.0 - 0.4 * k;
      carried.k *= 1.0 - k;
      carried.b *= 1.0 - k;
      settled.k *= 1.0 - rub;
      settled.b *= 1.0 - rub;
      continue;
    }
    m *= mix(1.0, smoothstep(0.5, 0.62, paper.r), dry); // a dry brush only touches the tops
    float depth = u_brush[i].z;
    float add = m * (u_rates.x * max(0.0, depth - water.r) + u_rates.y * max(0.0, u_most * depth - water.r));
    float left = add + m * (u_rates.z * depth + u_rates.w * dry);
    float lift = m * u_inkB[i].a;
    water.r += add;
    water.g = max(water.g, min(paper.g, water.g + u_wets * add));
    carried.k += left * u_inkK[i] + lift * settled.k;
    carried.b += left * u_inkB[i].xyz + lift * settled.b;
    settled.k *= 1.0 - lift;
    settled.b *= 1.0 - lift;
  }
  o_water = vec4(water.rg, carried.b.z, settled.b.z);
  o_carried = carried.k;
  o_settled = settled.k;
  o_body = vec4(carried.b.xy, settled.b.xy);
}
