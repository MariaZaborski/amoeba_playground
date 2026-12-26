// A speck is an uneven blob, a hair a thin bow, a scratch a broken line; kind 3 is a scratch down the whole film.
uniform float u_scale;
uniform float u_opacity;
in vec2 v_at;
flat in vec4 v_look;
flat in float v_length;
out vec4 color;

void main() {
  uint seed = uint(v_look.w);
  float kind = v_look.x;
  float ink;
  if (kind < 0.5) {
    float r = 0.5 * v_length;
    vec2 q = v_at / vec2(1.0, 0.62 + 0.3 * random3(ivec2(1), seed).x);
    float edge = r * (0.65 + 0.7 * noise3(2.2 * q / max(length(q), 1e-3) + 5.0, seed).x);
    ink = smoothstep(0.7 * u_scale, -0.7 * u_scale, length(q) - edge);
  } else {
    float u = 2.0 * v_at.x / v_length;
    float bow = kind < 1.5 ? 0.25 * v_length * v_look.y : 0.0;
    float slope = -4.0 * bow * u / v_length;
    float wander = kind > 2.5 ? (noise3(vec2(v_at.x / (90.0 * u_scale), 0.0), seed).x - 0.5) * 3.0 * u_scale : 0.0;
    float d = abs(v_at.y - bow * (0.5 - u * u) - wander) / sqrt(1.0 + slope * slope);
    ink = smoothstep(1.1 * u_scale, 0.15 * u_scale, d);
    ink *= kind > 2.5 ? 1.0 : smoothstep(1.0, 0.75, abs(u));
    if (kind > 1.5) ink *= 0.25 + 0.75 * smoothstep(0.3, 0.6, noise3(vec2(v_at.x / (13.0 * u_scale), 3.0), seed).y);
  }
  color = vec4(v_look.z > 0.0 ? vec3(0.95, 0.94, 0.91) : vec3(0.09, 0.075, 0.065), ink * abs(v_look.z) * u_opacity);
}
