// Pass 1, coarse: the mean water of the wet cells (0 where all is dry), the share of cells that are wet, and the mean water
// of all cells. Dry cells do not lower the level: they may lie beyond a line.
uniform sampler2D u_water;
out vec4 o_level;

void main() {
  ivec2 from = ivec2(gl_FragCoord.xy) * u_cell;
  ivec2 to = min(from + u_cell, u_cells);
  float water = 0.0, wet = 0.0;
  for (int y = from.y; y < to.y; y++) {
    for (int x = from.x; x < to.x; x++) {
      float w = texelFetch(u_water, ivec2(x, y), 0).r;
      water += w;
      wet += w > 0.0 ? 1.0 : 0.0;
    }
  }
  float all = float((to.x - from.x) * (to.y - from.y));
  o_level = vec4(wet > 0.0 ? water / wet : 0.0, wet / all, water / all, 1.0);
}
