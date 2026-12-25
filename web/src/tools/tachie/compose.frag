#version 300 es
// Puts the drawing of the moment together: the base, the eyes and the mouth, each through its mask. A half-closed
// eye that the artist did not draw is the open one pressed towards the lid's line, over the closed one; a half-open
// mouth is the open one pressed towards the lips' line, over the base. Colors are premultiplied.
precision highp float;

uniform sampler2D uBase;
uniform sampler2D uEyes;
uniform sampler2D uEyesMask;
uniform sampler2D uMouth;
uniform sampler2D uMouthMask;
uniform vec2 uSize;
uniform bool uEyesOn;
uniform bool uMouthOn;
/** How many parts to press; 0 when the drawing at hand is shown as it is. */
uniform int uEyeParts;
uniform int uMouthParts;
uniform vec4 uEyeBox[8];
uniform float uEyeLine[8];
uniform vec4 uMouthBox[8];
uniform float uMouthLine[8];
uniform float uPress;

in vec2 vAt;
out vec4 color;

const float ROOM = 3.0; // the masks' soft edge

bool pressed(vec2 at, vec4 box, float line, out vec2 from) {
  from = vec2(at.x, line + (at.y - line) / uPress);
  return at.x > box.x - ROOM && at.x < box.x + box.z + ROOM && from.y > box.y - ROOM && from.y < box.y + box.w + ROOM;
}

void main() {
  vec2 at = vAt * uSize;
  color = texture(uBase, vAt);
  vec2 from;
  if (uEyesOn) {
    color = mix(color, texture(uEyes, vAt), texture(uEyesMask, vAt).r);
    for (int i = 0; i < uEyeParts; i++)
      if (pressed(at, uEyeBox[i], uEyeLine[i], from)) color = mix(color, texture(uBase, from / uSize), texture(uEyesMask, from / uSize).r);
  }
  if (uMouthOn) {
    if (uMouthParts == 0) color = mix(color, texture(uMouth, vAt), texture(uMouthMask, vAt).r);
    for (int i = 0; i < uMouthParts; i++)
      if (pressed(at, uMouthBox[i], uMouthLine[i], from)) color = mix(color, texture(uMouth, from / uSize), texture(uMouthMask, from / uSize).r);
  }
}
