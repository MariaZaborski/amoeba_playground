// Once per paper, coarse: the share of cells that are open, and how freely water crosses the cell sideways and up and
// down. A line right across a coarse cell closes it, so that the dry side does not pull on the wet one.
uniform sampler2D u_paper;
out vec4 o_gates;

float open(int x, int y) { return 1.0 - texelFetch(u_paper, ivec2(x, y), 0).b; }
void main() {
  ivec2 from = ivec2(gl_FragCoord.xy) * u_cell;
  ivec2 to = min(from + u_cell, u_cells);
  float all = 0.0, sideways = 0.0, down = 0.0;
  for (int y = from.y; y < to.y; y++) {
    float least = 1.0;
    for (int x = from.x; x < to.x; x++) {
      all += open(x, y);
      least = min(least, open(x, y));
    }
    sideways += least;
  }
  for (int x = from.x; x < to.x; x++) {
    float least = 1.0;
    for (int y = from.y; y < to.y; y++) least = min(least, open(x, y));
    down += least;
  }
  vec2 size = vec2(to - from);
  o_gates = vec4(all / (size.x * size.y), sideways / size.y, down / size.x, 1.0);
}
