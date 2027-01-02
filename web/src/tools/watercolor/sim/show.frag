// The picture: Kubelka-Munk color of the paint on its sheet, lit from the upper left, with the lineart over it. Mode 0 is
// the picture, mode 1 the paint alone, see-through where there is none, for laying under the lineart in a drawing program.
#define RUNS 12
uniform sampler2D u_k;
uniform sampler2D u_s;
uniform sampler2D u_wet;
uniform sampler2D u_height; // the tooth, a texel for each pixel
uniform sampler2D u_line;   // colors times alpha
uniform int u_hasLine;      // 0 none, 1 see-through, 2 on white paper, which multiplies
uniform vec2 u_size;
uniform int u_mode;
uniform float u_wetness;    // how much wet paper darkens and shines; 0 in files
uniform vec3 u_ground;      // the sheet, in linear light
uniform float u_relief;     // how strongly its tooth is lit; 0 for plain paper
uniform int u_runs;
uniform vec4 u_head[RUNS];
uniform vec4 u_from[RUNS];
uniform vec4 u_runK[RUNS];
uniform vec3 u_runB[RUNS];
out vec4 o_color;

const vec2 LIGHT = vec2(0.8, 0.6); // where it falls to

/** Catmull-Rom, from nine filtered texels. */
vec4 smoothly(sampler2D t, vec2 at) {
  vec2 mid = floor(at - 0.5) + 0.5, f = at - mid;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, size = vec2(u_cells);
  vec2 p0 = (mid - 1.0) / size, p12 = (mid + w2 / w12) / size, p3 = (mid + 2.0) / size;
  vec4 sum = w0.y * (w0.x * texture(t, p0) + w12.x * texture(t, vec2(p12.x, p0.y)) + w3.x * texture(t, vec2(p3.x, p0.y)));
  sum += w12.y * (w0.x * texture(t, vec2(p0.x, p12.y)) + w12.x * texture(t, p12) + w3.x * texture(t, vec2(p3.x, p12.y)));
  sum += w3.y * (w0.x * texture(t, vec2(p0.x, p3.y)) + w12.x * texture(t, vec2(p12.x, p3.y)) + w3.x * texture(t, p3));
  return max(sum, 0.0);
}
vec3 encode(vec3 c) { return mix(12.92 * c, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
/** Paint over a ground: the contract's formula. */
vec3 over(vec3 K, vec3 S, vec3 ground) {
  S = max(S, 1e-5);
  vec3 a = 1.0 + max(K / S, 1e-4); // at 0 the formula is 0 / 0
  vec3 b = sqrt(a * a - 1.0);
  vec3 q = min(b * S, 20.0); // past this the paint is as dark as it gets, and sinh would run over
  vec3 d = a * sinh(q) + b * cosh(q);
  vec3 R = sinh(q) / d, T = b / d;
  return R + T * T * ground / (1.0 - R * ground);
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y);
  vec2 uv = pixel / u_size, at = uv * vec2(u_cells);
  vec4 k = smoothly(u_k, at), s = smoothly(u_s, at);
  vec2 wet = texture(u_wet, uv).rg;
  ivec2 here = ivec2(pixel), last = ivec2(u_size) - 1;
  #define H(dx, dy) texelFetch(u_height, clamp(here + ivec2(dx, dy), ivec2(0), last), 0).r
  float tooth = H(0, 0);
  vec2 slope = 0.5 * vec2(H(1, 0) - H(-1, 0), H(0, 1) - H(0, -1)) * u_size / vec2(u_cells); // per cell
  vec2 bead = vec2(0.0);
  for (int i = 0; i < u_runs; i++) {
    vec2 way = u_head[i].xy - u_from[i].xy;
    float l = length(way), r = u_head[i].z;
    way = l > 0.001 ? way / l : vec2(0.0, 1.0);
    vec2 a = at - u_head[i].xy;
    float along = dot(a, way), across = dot(a, vec2(-way.y, way.x));
    float q = length(vec2(along / (along < 0.0 ? 2.1 * r : r), across / r)); // a head with a tail
    if (q >= 1.0) continue;
    float deep = 0.8 * sqrt(1.0 - q * q);
    k += deep * vec4(u_runK[i].rgb, u_runB[i].z);
    s.rgb += deep * vec3(u_runB[i].xy, u_runK[i].a);
    wet.r += deep;
    bead += a / r * 0.9 * q;
  }
  float mean = (k.r + k.g + k.b) / 3.0;
  // Paint gathers in the hollows more finely than the cells can hold.
  float gather = 1.0 + (0.2 + 1.05 * grainOf(mean, k.a)) * (0.5 - tooth);
  vec3 K = gather * k.rgb, S = gather * s.rgb;
  if (u_mode == 1) {
    vec3 color = mean > 1e-4 ? clamp(encode(over(K, S, vec3(1.0))), 0.0, 1.0) : vec3(1.0);
    float alpha = 1.0 - min(color.r, min(color.g, color.b));
    o_color = vec4(color - (1.0 - alpha), alpha); // colors times alpha
    return;
  }
  float film = u_wetness * clamp(5.0 * wet.r, 0.0, 1.0);
  vec3 ground = u_ground * (1.0 - dot(slope, LIGHT) * u_relief * (1.0 - 0.55 * film));
  vec3 color = mean > 1e-4 ? over(K, S, clamp(ground, 0.0, 1.0)) : ground;
  if (u_wetness > 0.0) {
    color *= 1.0 - 0.1 * clamp(film + 0.5 * u_wetness * wet.g, 0.0, 1.0);
    // A window's light on the wet film.
    vec2 cell = 1.5 / vec2(u_cells);
    vec2 up = vec2(texture(u_wet, uv + vec2(cell.x, 0.0)).r - texture(u_wet, uv - vec2(cell.x, 0.0)).r, texture(u_wet, uv + vec2(0.0, cell.y)).r - texture(u_wet, uv - vec2(0.0, cell.y)).r) - bead;
    vec3 n = normalize(vec3(-1.1 * up - 0.4 * u_relief * slope, 1.0));
    float glint = pow(max(dot(n, normalize(vec3(-0.55 * LIGHT, 1.0))), 0.0), 60.0);
    color += film * 0.34 * smoothstep(0.55, 1.0, glint) * smoothstep(0.02, 0.16, length(up));
  }
  color = clamp(encode(clamp(color, 0.0, 1.0)), 0.0, 1.0);
  if (u_hasLine > 0) {
    vec4 line = texture(u_line, uv);
    color = u_hasLine == 2 ? color * line.rgb : line.rgb + color * (1.0 - line.a);
  }
  o_color = vec4(color, 1.0);
}
