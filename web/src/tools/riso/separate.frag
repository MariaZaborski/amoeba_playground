// Separation pass: for each pixel of the coverage texture, the coverage of each ink (0..1, in r, g, b) whose
// overprint on white comes closest to the picture. Line art is lifted out first and printed solid later.
uniform sampler2D u_picture;
uniform vec2 u_size;      // coverage texture size
uniform vec3 u_ink[3];    // linear RGB of the inks in use
uniform int u_inks;
uniform int u_linePlate;  // -1: line art is split like any colour
uniform bool u_linesApart; // line art has an ink of its own, which has no part in the colours

/** Inks overprinted on white, multiplicatively. */
vec3 overprint(vec3 cov) {
  vec3 r = vec3(1.0);
  for (int i = 0; i < 3; i++) {
    if (i >= u_inks) break;
    r *= 1.0 - cov[i] * (1.0 - u_ink[i]);
  }
  return r;
}

float separationError(vec3 cov, vec3 target) {
  vec3 d = sqrt(overprint(cov)) - target;
  return dot(d, d * vec3(0.3, 0.59, 0.11)) + 0.002 * (cov.x + cov.y + cov.z);
}

/**
 * The colour under a line: the mean of nearby pixels that are not line art (12 directions, 3 radii). Deep inside a
 * black area there are none, and it keeps its own colour, so the other inks make the black richer; or, when lines have
 * an ink of their own, it stays bare.
 */
vec3 fillUnderLine(vec2 at, vec3 own) {
  vec3 sum = vec3(0.0);
  float weight = 0.0;
  for (int a = 0; a < 12; a++) {
    for (int r = 1; r < 4; r++) {
      vec2 d = vec2(cos(float(a) * PI / 6.0), sin(float(a) * PI / 6.0)) * float(r) * 2.5;
      vec3 n = onWhite(texture(u_picture, (at + d) / u_size));
      float w = 1.0 - smoothstep(0.05, 0.3, lineMask(n));
      sum += n * w;
      weight += w;
    }
  }
  return mix(own, sum / max(weight, 0.001), smoothstep(0.5, 6.0, weight));
}

vec3 solve(vec3 target) {
  const int LEVELS = 9;
  int levels1 = u_inks > 1 ? LEVELS : 1;
  int levels2 = u_inks > 2 ? LEVELS : 1;
  vec3 best = vec3(0.0);
  float bestError = 1e9;
  for (int x = 0; x < LEVELS; x++)
    for (int y = 0; y < levels1; y++)
      for (int z = 0; z < levels2; z++) {
        vec3 c = vec3(x, y, z) / float(LEVELS - 1);
        float e = separationError(c, target);
        if (e < bestError) { bestError = e; best = c; }
      }
  float stepSize = 1.0 / 16.0;
  for (int pass = 0; pass < 3; pass++) {
    vec3 next = best;
    for (int x = -1; x < 2; x++)
      for (int y = -1; y < 2; y++)
        for (int z = -1; z < 2; z++) {
          if ((u_inks < 2 && y != 0) || (u_inks < 3 && z != 0)) continue;
          vec3 c = clamp(best + vec3(x, y, z) * stepSize, 0.0, 1.0);
          float e = separationError(c, target);
          if (e < bestError) { bestError = e; next = c; }
        }
    best = next;
    stepSize *= 0.5;
  }
  return best;
}

void main() {
  vec2 at = gl_FragCoord.xy;
  vec3 g = onWhite(texture(u_picture, at / u_size));
  if (u_linePlate >= 0) {
    float line = lineMask(g);
    if (line > 0.02) g = mix(g, fillUnderLine(at, u_linesApart ? vec3(1.0) : g), line);
  }
  outColor = vec4(solve(sqrt(toLinear(g))), 0.0); // the fourth ink prints only lines
}
