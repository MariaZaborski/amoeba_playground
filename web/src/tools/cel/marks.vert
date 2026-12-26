// One rectangle for each speck, hair and scratch, placed on the surface it sits on.
layout(location = 0) in vec4 a_place; // middle in pixels, y-up; length and angle
layout(location = 1) in vec4 a_look; // kind, bend, strength (negative when dark), seed
uniform vec2 u_size;
uniform float u_scale;
uniform mat3x2 u_surface; // from the surface to the picture
out vec2 v_at; // pixels from the middle, x along the length
flat out vec4 v_look;
flat out float v_length;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  float length = a_place.z;
  float reach = a_look.x < 0.5 ? 0.75 * length : a_look.x < 1.5 ? 0.3 * length : 0.0;
  v_at = corner * (vec2(a_look.x < 0.5 ? reach : 0.5 * length, reach) + 3.0 * u_scale);
  v_look = a_look;
  v_length = length;
  vec2 along = vec2(cos(a_place.w), sin(a_place.w));
  vec2 p = u_surface * vec3(a_place.xy + v_at.x * along + v_at.y * vec2(-along.y, along.x), 1.0);
  gl_Position = vec4(p / u_size * 2.0 - 1.0, 0.0, 1.0);
}
