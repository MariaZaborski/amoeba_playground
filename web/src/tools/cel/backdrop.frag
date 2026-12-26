// A painted sky: opaque poster color put on in wide, mostly level strokes, each of one color.
uniform vec2 u_size;
uniform float u_scale;
uniform vec3 u_top;
uniform vec3 u_low;
uniform float u_clouds;
uniform float u_brush;
uniform bool u_flat; // u_top everywhere
uniform uint u_seed;
out vec4 color;

float hills(vec2 p, uint seed) {
  float sum = 0.0;
  float weight = 0.5;
  for (int k = 0; k < 5; k++) {
    sum += weight * noise3(p, seed + uint(k)).x;
    p = p * 2.03 + 17.3;
    weight *= 0.5;
  }
  return sum;
}

/** How deep in a cloud a place is; above 0 is inside. Clouds bank up from the horizon and thin out above. */
float cloud(vec2 p) {
  float h = p.y / u_size.y;
  vec2 q = p / u_scale;
  float bank = hills(q * vec2(0.0034, 0.0056), u_seed + 11u);
  float puff = 1.0 - abs(2.0 * noise3(q * 0.012, u_seed + 21u).x - 1.0);
  float cover = mix(0.72, 0.36, u_clouds) + 0.34 * smoothstep(0.12, 0.95, h);
  return bank + 0.12 * puff + 0.05 * noise3(q * 0.035, u_seed + 31u).y - cover;
}

/** The picture the painter has in mind, before any stroke. `mixed` is how far up the sky the stroke's color was mixed. */
vec3 scene(vec2 p, float mixed) {
  float h = clamp(p.y / u_size.y + mixed, 0.0, 1.0);
  vec3 sky = mix(u_low, u_top, pow(h, 0.85));
  if (u_clouds <= 0.0) return sky;
  float depth = cloud(p);
  float above = cloud(p + vec2(-16.0, 34.0) * u_scale); // towards the light
  vec3 lit = mix(u_low, vec3(1.0, 0.985, 0.95), 0.25 + 0.55 * luma(u_low));
  vec3 shade = mix(mix(u_top, u_low, 0.55), lit, 0.38);
  vec3 body = mix(lit, shade, smoothstep(-0.01, 0.14, above));
  return mix(sky, body, smoothstep(0.0, 0.04, depth));
}

/** The stroke over a place: its middle and, in z, how far it is from the stroke's spine to its edge. */
vec3 stroke(vec2 p, vec2 stretch, uint seed) {
  float tilt = 0.12 * (noise3(p / (900.0 * u_scale), seed + 5u).x - 0.5) * 6.28;
  mat2 turn = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt));
  vec2 q = turn * p / stretch;
  vec2 cell = floor(q);
  float best = 9.0;
  vec2 middle = q;
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++) {
      vec2 at = cell + vec2(x, y);
      vec2 c = at + 0.15 + 0.7 * random3(ivec2(at), seed).xy;
      float d = length(q - c);
      if (d < best) { best = d; middle = c; }
    }
  return vec3((middle * stretch) * turn, best);
}

void main() {
  vec2 p = gl_FragCoord.xy;
  vec3 ideal = u_flat ? u_top : scene(p, 0.0);
  vec3 painted = ideal;
  if (u_brush > 0.0) {
    // Bristles pull the edges of the strokes along.
    vec2 rough = (noise3(p / (vec2(40.0, 9.0) * u_scale), u_seed + 41u).xy - 0.5) * vec2(11.0, 11.0) * u_scale;
    vec3 wide = stroke(p + rough, vec2(210.0, 50.0) * u_scale, u_seed + 51u);
    vec3 fine = stroke(p + rough * 0.6, vec2(96.0, 22.0) * u_scale, u_seed + 61u);
    float over = smoothstep(0.35, 0.6, random3(ivec2(fine.xy / u_scale), u_seed + 71u).x);
    float load = random3(ivec2(wide.xy / u_scale), u_seed + 72u).y - 0.5;
    float touch = random3(ivec2(fine.xy / u_scale), u_seed + 73u).y - 0.5;
    vec3 a = scene(mix(p, wide.xy, 0.55), 0.16 * load);
    vec3 b = scene(mix(p, fine.xy, 0.7), 0.2 * touch);
    float bristle = noise3(p / (vec2(60.0, 2.6) * u_scale), u_seed + 81u).x - 0.5;
    float tooth = noise3(p / (3.0 * u_scale), u_seed + 91u).x - 0.5;
    vec3 stroked = mix(a, b, over) * (1.0 + 0.05 * load + 0.06 * touch * over);
    painted = mix(ideal, stroked, min(1.0, u_brush * 1.2)) + u_brush * (0.035 * bristle + 0.02 * tooth);
  }
  color = vec4(clamp(painted, 0.0, 1.0), 1.0);
}
