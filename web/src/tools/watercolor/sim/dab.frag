// What the brushes add: water, and pigment in the event's slot.
#define MOST 16
uniform sampler2D u_water;
uniform sampler2D u_carried;
uniform sampler2D u_settled;
uniform sampler2D u_paper;
uniform int u_count;
uniform vec4 u_dabs[MOST];     // at, radius, water in the middle
uniform vec4 u_pigments[MOST]; // pigment in the middle, by slot
layout(location = 0) out vec4 o_water;
layout(location = 1) out vec4 o_carried;
layout(location = 2) out vec4 o_settled;

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec4 water = texelFetch(u_water, c, 0);
  vec4 carried = texelFetch(u_carried, c, 0);
  float open = 1.0 - texelFetch(u_paper, c, 0).b;
  for (int i = 0; i < u_count; i++) {
    vec2 away = (vec2(c) + 0.5 - u_dabs[i].xy) / u_dabs[i].z;
    float inside = max(0.0, 1.0 - dot(away, away));
    float weight = inside * inside * open;
    water.r += weight * u_dabs[i].w;
    carried += weight * u_pigments[i];
  }
  o_water = vec4(min(water.r, 2.0), water.g, 0.0, 1.0);
  o_carried = min(carried, 4.0);
  o_settled = texelFetch(u_settled, c, 0);
}
