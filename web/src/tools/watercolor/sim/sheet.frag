// The sheet's tooth at the size it is shown.
uniform vec2 u_size;  // pixels
uniform vec2 u_sheet; // the sheet in cells of a grid of scale 1
out vec4 o_height;

void main() { o_height = vec4(toothAt(gl_FragCoord.xy / u_size * u_sheet), 0.0, 0.0, 1.0); }
