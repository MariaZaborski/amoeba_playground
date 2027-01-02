// The paper: r its height, g the damp it holds, b the lineart's walls (0 to 1), a its broad unevenness.
uniform sampler2D u_paper;

float open(ivec2 c) {
  ivec2 size = textureSize(u_paper, 0);
  bool here = all(greaterThanEqual(c, ivec2(0))) && all(lessThan(c, size));
  return here ? 1.0 - texelFetch(u_paper, c, 0).b : 1.0;
}

// How open the straight way between two cells is: neither a brush nor a run reaches behind a wall.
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
