// What a run would start with, coarse: the mean paint in the water, for a depth of 1.
layout(location = 0) out vec4 o_k;
layout(location = 1) out vec4 o_b;

void main() {
  ivec2 from = ivec2(gl_FragCoord.xy) * u_cell;
  ivec2 to = min(from + u_cell, u_cells);
  float water = 0.0;
  vec4 k = vec4(0.0);
  vec3 b = vec3(0.0);
  for (int y = from.y; y < to.y; y++) {
    for (int x = from.x; x < to.x; x++) {
      Paint p = carriedAt(ivec2(x, y));
      water += texelFetch(u_water, ivec2(x, y), 0).r;
      k += p.k;
      b += p.b;
    }
  }
  float per = 1.0 / max(water, 0.05);
  o_k = per * k;
  o_b = vec4(per * b, 1.0);
}
