// The camera stand: the backdrop, the cel's shadow on it, and the cel over both.
uniform sampler2D u_backdrop;
uniform sampler2D u_cel; // the whole sheet, colors times alpha
uniform vec2 u_size;
uniform float u_scale;
uniform mat3x2 u_place; // from the picture to the sheet
uniform float u_shadow; // pixels
uniform float u_depth;
uniform bool u_oneLamp;
uniform float u_trace;
uniform uint u_seed;
out vec4 color;

vec4 sheet(vec2 p) { return texture(u_cel, u_place * vec3(p, 1.0) / u_size); }

/** How much of a lamp the sheet hides from a place on the background. The shadow is softer the higher the cel is. */
float hidden(vec2 p, vec2 towards) {
  vec2 from = p + towards * u_shadow;
  float blur = 0.5 * u_scale + 0.32 * u_shadow;
  float sum = 0.0;
  for (int k = 0; k < 32; k++) {
    float r = sqrt((float(k) + 0.5) / 32.0);
    float a = float(k) * 2.39996;
    sum += sheet(from + blur * r * vec2(cos(a), sin(a))).a;
  }
  return sum / 32.0;
}

/** Carbon traced from pencil: the edge wanders a little, and thin places let the paint through. */
vec4 traced(vec2 p) {
  if (u_trace <= 0.0) return sheet(p);
  vec2 q = p / u_scale;
  vec2 wander = (noise3(q / 2.2, u_seed).xy - 0.5) * 1.5 + (noise3(q / 7.0, u_seed + 1u).xy - 0.5) * 1.2;
  vec2 at = p + wander * u_trace * u_scale;
  vec4 c = sheet(at);
  float r = 3.5 * u_scale;
  vec4 around = 0.25 * (sheet(at + vec2(r, 0)) + sheet(at - vec2(r, 0)) + sheet(at + vec2(0, r)) + sheet(at - vec2(0, r)));
  float line = smoothstep(0.12, 0.4, luma(around.rgb) - luma(c.rgb)) * step(0.99, c.a) * around.a;
  float thin = smoothstep(0.62, 0.86, noise3(q / 3.0, u_seed + 2u).x);
  c.rgb = mix(c.rgb, around.rgb, 0.55 * u_trace * line * thin);
  return c;
}

void main() {
  vec2 p = gl_FragCoord.xy;
  vec3 back = toLight(texture(u_backdrop, p / u_size).rgb);
  if (u_shadow > 0.0 && u_depth > 0.0) {
    // One lamp stands up and to the left; two stand left and right, and each shadow hides only its own.
    float dark = u_oneLamp ? hidden(p, vec2(-0.8, 0.6)) : 0.5 * (hidden(p, vec2(-1, 0)) + hidden(p, vec2(1, 0)));
    back *= 1.0 - u_depth * dark;
  }
  vec4 cel = traced(p);
  vec3 paint = cel.a > 0.0 ? toLight(cel.rgb / cel.a) * cel.a : vec3(0.0);
  color = vec4(fromLight(paint + back * (1.0 - cel.a)), 1.0);
}
