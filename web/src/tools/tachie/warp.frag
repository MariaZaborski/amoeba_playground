#version 300 es
// Moves the drawing. Each pixel asks where in the drawing it comes from. The head only shifts and tilts as a whole;
// the breath lifts and widens the chest between the shoulders and the waist; below the waist nothing moves but what
// was painted to sway. Lengths are the drawing's pixels, y down; amounts are in heads.
precision highp float;

uniform sampler2D uDrawing;
uniform sampler2D uWeights;
uniform vec2 uSize;
/** The part of the drawing the picture shows: first column, first row, width, height. */
uniform vec4 uFrame;
/** Across one output pixel, in the drawing's pixels. */
uniform vec2 uStep;
uniform float uHead; // a head's height
uniform float uAxis; // the figure's middle column
uniform float uShoulders;
uniform float uWaist;
/** How far the chest and the head have risen, the tilt in radians, the sway's reach and its place in the cycle. */
uniform float uChestRise;
uniform float uHeadRise;
uniform float uWiden;
uniform float uTilt;
uniform float uSway;
uniform float uPhase;

in vec2 vAt;
out vec4 color;

const float TAU = 6.283185307;

vec2 displacement(vec2 at) {
  float body = 1.0 - smoothstep(uShoulders, uWaist, at.y);
  float head = 1.0 - smoothstep(uShoulders - 0.25 * uHead, uShoulders, at.y);
  float above = uShoulders - at.y;
  float down = clamp((at.y - uShoulders) / (uWaist - uShoulders), 0.0, 1.0);
  // The spine bends from the waist to the shoulders, and the head carries on in a straight line.
  float bend = 0.5 * (uWaist - uShoulders);
  float along = above > 0.0 ? bend + above : bend * (1.0 - down) * (1.0 - down);
  vec2 d = vec2(uTilt * along, uTilt * (at.x - uAxis) * body);
  d.y -= mix(uChestRise, uHeadRise, head) * body;
  d.x += uWiden * (at.x - uAxis) * sin(3.14159265 * down) * (1.0 - down);
  if (uSway > 0.0) {
    float w = texture(uWeights, at / uSize).r;
    // The wave runs from the root to the tip. It is at rest at the start of the loop, wherever it is by then.
    float lag = 2.4 * w + 0.6 * (at.x - uAxis) / uHead;
    float wave = sin(TAU * uPhase - lag) + sin(lag);
    d += uSway * w * vec2(wave, -0.12 * abs(wave));
  }
  return d;
}

void main() {
  vec2 to = uFrame.xy + vAt * uFrame.zw;
  vec4 sum = vec4(0.0);
  for (int j = 0; j < 3; j++)
    for (int i = 0; i < 3; i++) {
      vec2 p = to + (vec2(i, j) - 1.0) / 3.0 * uStep;
      vec2 at = p;
      for (int k = 0; k < 4; k++) at = p - displacement(at);
      if (all(greaterThanEqual(at, vec2(0.0))) && all(lessThanEqual(at, uSize))) sum += texture(uDrawing, at / uSize);
    }
  color = sum / 9.0;
}
