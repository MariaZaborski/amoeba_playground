// Pass 2, coarse: the water and the wet and open shares blurred across; pass 3 blurs them down.
uniform sampler2D u_level;
uniform sampler2D u_gates;
uniform float u_reach; // coarse cells
out vec4 o_level;

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec3 sum = vec3(0.0);
  float weights = 0.0;
  int far = min(16, int(ceil(u_reach)));
  float sigma = 0.5 * u_reach;
  for (int k = -far; k <= far; k++) {
    float weight = exp(-0.5 * float(k * k) / (sigma * sigma));
    ivec2 q = ivec2(clamp(c.x + k, 0, u_coarse.x - 1), c.y);
    sum += weight * vec3(texelFetch(u_level, q, 0).bg, texelFetch(u_gates, q, 0).r);
    weights += weight;
  }
  o_level = vec4(texelFetch(u_level, c, 0).r, sum / weights);
}
