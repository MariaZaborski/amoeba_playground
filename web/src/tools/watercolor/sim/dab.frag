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

float open(ivec2 c) {
  ivec2 size = textureSize(u_paper, 0);
  bool here = all(greaterThanEqual(c, ivec2(0))) && all(lessThan(c, size));
  return here ? 1.0 - texelFetch(u_paper, c, 0).b : 1.0;
}

// How open the straight way between two cells is: a dab does not reach behind a wall.
float seen(ivec2 from, ivec2 to) {
  ivec2 way = to - from;
  int far = max(1, max(abs(way.x), abs(way.y)));
  ivec2 at = from;
  float least = 1.0;
  for (int i = 0; i <= far && least > 0.0; i++) {
    ivec2 next = from + sign(way) * ((2 * abs(way) * i + far) / (2 * far));
    if (next.x != at.x && next.y != at.y) least = min(least, max(open(ivec2(next.x, at.y)), open(ivec2(at.x, next.y))));
    at = next;
    least = min(least, open(at));
  }
  return least;
}

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec4 water = texelFetch(u_water, c, 0);
  vec4 carried = texelFetch(u_carried, c, 0);
  for (int i = 0; i < u_count; i++) {
    vec2 away = (vec2(c) + 0.5 - u_dabs[i].xy) / u_dabs[i].z;
    float inside = max(0.0, 1.0 - dot(away, away));
    if (inside == 0.0) continue;
    float weight = inside * inside * seen(ivec2(floor(u_dabs[i].xy)), c);
    water.r += weight * u_dabs[i].w;
    carried += weight * u_pigments[i];
  }
  o_water = vec4(min(water.r, 2.0), water.g, 0.0, 1.0);
  o_carried = min(carried, 4.0);
  o_settled = texelFetch(u_settled, c, 0);
}
