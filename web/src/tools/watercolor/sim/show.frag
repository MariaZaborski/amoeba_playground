// The picture: Kubelka-Munk color of the paint on white paper, with the lineart over it. Mode 0 is the picture, mode 1
// the paint alone, see-through where there is none, for laying under the lineart in a drawing program.
uniform sampler2D u_paint;
uniform sampler2D u_water;
uniform sampler2D u_line; // colors times alpha
uniform bool u_opaqueLine; // a line on white paper, which multiplies
uniform vec2 u_size;
uniform int u_mode;
uniform float u_wetness; // how much wet paper darkens; 0 in files
uniform vec3 u_absorb[4];
uniform vec3 u_scatter[4];
out vec4 o_color;

vec4 cubic(float t) {
  float s = t * t, c = s * t;
  return 0.5 * vec4(-c + 2.0 * s - t, 3.0 * c - 5.0 * s + 2.0, -3.0 * c + 4.0 * s + t, c - s);
}
vec4 paintAt(vec2 at) {
  vec2 base = floor(at - 0.5);
  vec2 f = at - 0.5 - base;
  vec4 across = cubic(f.x), down = cubic(f.y);
  vec4 sum = vec4(0.0);
  for (int y = 0; y < 4; y++) {
    for (int x = 0; x < 4; x++) sum += across[x] * down[y] * texelFetch(u_paint, clamp(ivec2(base) + ivec2(x - 1, y - 1), ivec2(0), u_cells - 1), 0);
  }
  return max(sum, 0.0);
}
vec3 encode(vec3 c) { return mix(12.92 * c, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

void main() {
  vec2 uv = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y) / u_size;
  vec4 x = paintAt(uv * vec2(u_cells));
  vec3 K = vec3(0.0), S = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    K += x[i] * u_absorb[i];
    S += x[i] * u_scatter[i];
  }
  vec3 color = vec3(1.0);
  if (x.r + x.g + x.b + x.a > 1e-4) {
    vec3 a = 1.0 + K / S;
    vec3 b = sqrt(a * a - 1.0);
    vec3 q = min(b * S, 20.0); // past this the paint is as dark as it gets, and sinh would run over
    vec3 d = a * sinh(q) + b * cosh(q);
    vec3 R = sinh(q) / d, T = b / d;
    color = R + T * T / (1.0 - R);
  }
  color = clamp(encode(color), 0.0, 1.0);
  if (u_mode == 1) {
    float alpha = 1.0 - min(color.r, min(color.g, color.b));
    o_color = vec4(color - (1.0 - alpha), alpha); // colors times alpha
    return;
  }
  if (u_wetness > 0.0) {
    vec2 at = uv * vec2(u_cells) - 0.5;
    ivec2 c = ivec2(floor(at));
    vec2 f = at - vec2(c);
    vec4 wet;
    for (int i = 0; i < 4; i++) {
      vec2 w = texelFetch(u_water, clamp(c + ivec2(i & 1, i >> 1), ivec2(0), u_cells - 1), 0).rg;
      wet[i] = clamp(4.0 * w.r + 0.3 * w.g, 0.0, 1.0);
    }
    color *= 1.0 - u_wetness * mix(mix(wet[0], wet[1], f.x), mix(wet[2], wet[3], f.x), f.y);
  }
  vec4 line = texture(u_line, uv);
  color = u_opaqueLine ? color * line.rgb : line.rgb + color * (1.0 - line.a);
  o_color = vec4(color, 1.0);
}
