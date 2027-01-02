// The sheet for the simulation: height, the damp it holds, the lineart's walls (0 to 1) and its broad unevenness.
uniform sampler2D u_walls;
uniform float u_scale;
uniform vec2 u_capacity;
out vec4 o_paper;

void main() {
  vec2 p = gl_FragCoord.xy / u_scale;
  float h = toothAt(p);
  o_paper = vec4(h, mix(u_capacity.x, u_capacity.y, h), texelFetch(u_walls, ivec2(gl_FragCoord.xy), 0).r, broadAt(p));
}
