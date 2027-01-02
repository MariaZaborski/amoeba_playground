// The paint to show: what the water carries and what has settled, continued under the lineart's walls so that no
// white is left beside a line thinner than a cell.
uniform sampler2D u_carried;
uniform sampler2D u_settled;
uniform sampler2D u_paper;
out vec4 o_paint;

vec4 paint(ivec2 c) { return texelFetch(u_carried, c, 0) + texelFetch(u_settled, c, 0); }
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  float wall = texelFetch(u_paper, c, 0).b;
  vec4 own = paint(c);
  if (wall > 0.0) {
    vec4 sum = vec4(0.0);
    float weights = 0.0;
    for (int y = -2; y <= 2; y++) {
      for (int x = -2; x <= 2; x++) {
        ivec2 q = clamp(c + ivec2(x, y), ivec2(0), u_cells - 1);
        float weight = (1.0 - texelFetch(u_paper, q, 0).b) * exp(-0.7 * float(x * x + y * y));
        sum += weight * paint(q);
        weights += weight;
      }
    }
    if (weights > 0.0) own = mix(own, sum / weights, wall);
  }
  o_paint = own;
}
