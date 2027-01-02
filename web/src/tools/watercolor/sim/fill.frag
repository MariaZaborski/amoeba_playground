// The paint to show: what the water carries and what has settled, continued under the lineart's walls so that no
// bare paper is left beside a line thinner than a cell.
uniform sampler2D u_paper;
layout(location = 0) out vec4 o_k;   // K, and the grain
layout(location = 1) out vec4 o_s;   // S
layout(location = 2) out vec4 o_wet; // depth and damp

void paint(ivec2 c, out vec4 k, out vec4 s) {
  Paint a = carriedAt(c), b = settledAt(c);
  k = vec4(a.k.rgb + b.k.rgb, a.b.z + b.b.z);
  s = vec4(a.b.xy + b.b.xy, a.k.a + b.k.a, 0.0);
}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  float wall = texelFetch(u_paper, c, 0).b;
  vec4 k, s;
  paint(c, k, s);
  if (wall > 0.0) {
    vec4 sumK = vec4(0.0), sumS = vec4(0.0);
    float weights = 0.0;
    for (int y = -2; y <= 2; y++) {
      for (int x = -2; x <= 2; x++) {
        ivec2 q = clamp(c + ivec2(x, y), ivec2(0), u_cells - 1);
        float weight = (1.0 - texelFetch(u_paper, q, 0).b) * exp(-0.7 * float(x * x + y * y));
        vec4 qk, qs;
        paint(q, qk, qs);
        sumK += weight * qk;
        sumS += weight * qs;
        weights += weight;
      }
    }
    if (weights > 0.0) {
      k = mix(k, sumK / weights, wall);
      s = mix(s, sumS / weights, wall);
    }
  }
  o_k = k;
  o_s = s;
  o_wet = vec4(texelFetch(u_water, c, 0).rg, 0.0, 1.0);
}
