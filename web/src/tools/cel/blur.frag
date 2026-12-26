// One direction of a Gaussian blur, in light. With u_bright, only what is brighter than most of the picture passes.
uniform sampler2D u_source;
uniform vec2 u_size; // of the target
uniform vec2 u_step; // one pixel along the blur, as a fraction of the source
uniform float u_sigma; // in those pixels
uniform bool u_bright;
out vec4 color;

vec3 light(vec2 at) {
  vec3 c = toLight(texture(u_source, at).rgb);
  return u_bright ? max(c - 0.45, 0.0) / 0.55 : c;
}

void main() {
  vec2 at = gl_FragCoord.xy / u_size;
  vec3 sum = light(at);
  float weights = 1.0;
  int reach = min(24, int(ceil(2.6 * u_sigma)));
  for (int k = 1; k <= reach; k++) {
    float w = exp(-0.5 * float(k * k) / (u_sigma * u_sigma));
    sum += w * (light(at + float(k) * u_step) + light(at - float(k) * u_step));
    weights += 2.0 * w;
  }
  color = vec4(fromLight(sum / weights), 1.0);
}
