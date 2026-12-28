// What the film sees of the transmitted light: black, and the hole in the mask, which lies where its cel does.
uniform sampler2D u_mask; // alpha is how much light comes through
uniform vec2 u_size;
uniform mat3x2 u_place; // from the picture to the sheet
out vec4 color;

void main() {
  color = vec4(fromLight(vec3(texture(u_mask, u_place * vec3(gl_FragCoord.xy, 1.0) / u_size).a)), 1.0);
}
