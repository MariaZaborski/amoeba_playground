// One ray per pixel, followed through the plates and out to the room and the table.
in vec2 v_uv;
out vec4 o_color; // linear light, not clamped to what a screen shows, and how much of the background it hides
uniform sampler2D u_tableLight;
uniform float u_table;
uniform vec3 u_eye;
uniform vec3 u_target;
uniform float u_tan;       // half the height of the view at distance 1
uniform float u_aspect;
uniform float u_pixel;     // height of a pixel at distance 1
uniform vec2 u_resolution;
uniform vec2 u_offset;     // within the pixel
uniform float u_foot;      // half the width of the foot in the base
uniform int u_background;  // 0 cutting mat, 1 one flat colour, 2 transparent
uniform vec3 u_color;      // the flat colour, as on the screen

const vec3 ABSORBED = vec3(0.0022, 0.0008, 0.0012); // per millimetre: thick acrylic is faintly green

vec3 room(vec3 d) {
  return u_background == 1 ? fromScreen(u_color) : mix(vec3(0.165, 0.133, 0.125), vec3(0.045, 0.036, 0.036), smoothstep(-0.1, 0.9, d.y));
}

vec3 lampsAt(vec3 d) {
  float lamp = smoothstep(0.93, 0.965, dot(d, u_light)) * 9.0 * u_power;
  float strip = (1.0 - smoothstep(0.05, 0.1, abs(abs(atan(d.x, d.z)) - 1.25) - 0.12)) * smoothstep(0.02, 0.1, d.y) * (1.0 - smoothstep(0.75, 0.85, d.y)) * 1.6;
  return lamp * vec3(1.0, 0.96, 0.88) + strip;
}

// A cutting mat with a line every centimetre and a bold one every five. `blur` is the size of a pixel on it.
vec3 cuttingMat(vec2 p, float blur) {
  vec2 cm = p / 10.0;
  vec2 fine = abs(fract(cm - 0.5) - 0.5), bold = abs(fract(cm / 5.0 - 0.5) - 0.5) * 5.0;
  float w = 0.018 + blur / 10.0, W = 0.035 + blur / 10.0;
  float line = max(
    (1.0 - smoothstep(w * 0.5, w * 1.5, min(fine.x, fine.y))) * 0.35 * min(1.0, 0.03 / w + 0.2),
    (1.0 - smoothstep(W * 0.5, W * 1.5, min(bold.x, bold.y))) * 0.75 * min(1.0, 0.05 / W + 0.2));
  return mix(vec3(0.003, 0.062, 0.062), vec3(0.2, 0.335, 0.295), line);
}

vec3 sight; // this pixel's ray as it leaves the camera

// Clear acrylic would vanish in front of one flat colour. As a photo studio does with dark screens just out of the
// camera's sight, a ray sees that colour darker the further the acrylic has turned it, which draws the edges.
float screens(vec3 d) {
  return u_background == 1 ? 1.0 - 0.75 * smoothstep(0.01, 0.12, 1.0 - dot(d, sight)) : 1.0;
}

// What a ray in the air ends on. `lamps` is 0 for a ray straight from the camera, which must not see the lamps.
vec3 surroundings(vec3 p, vec3 d, float lamps) {
  vec3 P = toWorld(p), D = toWorld(d);
  float seen = screens(d);
  if (D.y > -0.002) return room(D) * seen + lamps * lampsAt(D);
  if (u_background == 2) return room(vec3(D.x, 0.0, D.z)); // no table
  float t = -P.y / D.y;
  vec2 q = (P + D * t).xz, uv = q / u_table * 0.5 + 0.5;
  float onMap = smoothstep(0.5, 0.44, max(abs(uv.x - 0.5), abs(uv.y - 0.5)));
  vec3 light = mix(vec3(1.0), textureLod(u_tableLight, uv, 1.0).rgb, onMap);
  float blur = u_pixel * (t + length(P - u_eye)) / max(0.15, -D.y) * 0.35;
  float lamp = 2.1 * u_power * u_light.y;
  vec3 color = u_background == 0 ? cuttingMat(q, blur) * (0.55 + lamp * light) : fromScreen(u_color) * (0.55 + lamp * light) / (0.55 + lamp);
  color += 0.05 * u_power * max(light - vec3(1.0), 0.0); // a pale film, or bright light would vanish on a dark mat
  return seen * mix(color, room(vec3(D.x, 0.0, D.z)), smoothstep(1.2 * u_table, 4.6 * u_table, length(q)));
}

// The ink as seen from one side: 1 the front, through the acrylic, -1 the back. Lit by the room and by the lamp,
// which also shines through where there is little white.
vec3 inkSeen(vec4 ink, float side) {
  float lamp = toObject(u_light).z * side;
  vec3 lit = ink.rgb * (1.03 + u_power * (max(lamp, 0.0) * 0.55 + max(-lamp, 0.0) * mix(1.7, 0.08, u_white)));
  vec3 stainedGlass = ink.rgb * ink.a * (1.0 - u_white) * u_power * max(-lamp, 0.0) * 0.9;
  return stoppedBy(ink) * lit + stainedGlass;
}

// The light a plate gathers and gives back at its cut: strongest away from the lamp, tinted by the ink nearby.
vec3 edgeGlow(int plate, vec3 q, vec3 normal) {
  float towards = dot(normal.xy, normalize(layFlatDir(plate, toObject(u_light)).xy + 1e-5));
  vec3 color = vec3(1.0, 0.97, 0.9);
  if (plate == 0) {
    vec4 ink = inkAt(q.xy - normal.xy * 4.2, 5.0);
    color = mix(color, ink.rgb * 1.6, 0.4 * ink.a);
  }
  float uneven = 0.75 + 0.25 * sin(q.x * 0.31 + q.y * 0.23 + u_turn * 4.0);
  float away = max(-towards, 0.0);
  return color * (0.12 + u_power * uneven * (0.35 + 1.5 * away * away + 0.8 * max(towards, 0.0)));
}

// Steel, darker underneath so that it shows on a flat colour.
vec3 ringSeen(vec3 p, vec3 d, vec3 normal) {
  return vec3(0.78, 0.78, 0.76) * (0.6 + 0.4 * normal.y) * surroundings(p + normal * 0.1, reflect(d, normal), 1.0);
}

vec4 follow(vec3 o, vec3 d) {
  vec3 color = vec3(0.0), left = vec3(1.0);
  int inside = -1;
  float lamps = 0.0;
  for (int i = 0; i < 12; i++) {
    int k = inside;
    Hit hit;
    if (inside < 0) {
      hit = meetFirst(o, d, k);
      if (hit.t < 0.0) {
        if (u_background != 2) return vec4(color + left * surroundings(o, d, lamps), 1.0);
        // Nothing behind but the lamps, as they show in the edges.
        vec3 D = toWorld(d);
        color += left * lamps * lampsAt(D);
        // A glint hides the background too: a transparent picture cannot add light to it.
        return vec4(color, clamp(max(1.0 - (left.r + left.g + left.b) / 3.0, max(color.r, max(color.g, color.b))), 0.0, 1.0));
      }
      if (k == RING) return vec4(color + left * ringSeen(standUp(k, layFlat(k, o) + layFlatDir(k, d) * hit.t), d, hit.normal), 1.0);
    } else {
      hit = leavePlate(k, layFlat(k, o), layFlatDir(k, d));
    }
    vec3 e = layFlatDir(k, d), q = layFlat(k, o) + e * hit.t;

    if (inside < 0) {
      float f = reflected(-dot(e, hit.normal));
      color += left * f * surroundings(standUp(k, q + hit.normal * 0.1), standUpDir(k, reflect(e, hit.normal)), 1.0);
      left *= 1.0 - f;
      lamps = 1.0;
    } else {
      left *= exp(-ABSORBED * hit.t);
    }
    if (hit.cut) {
      color += left * SCATTER * edgeGlow(k, q, hit.normal);
      left *= 1.0 - SCATTER;
    }
    if (isPrinted(k, hit)) {
      vec4 ink = inkAt(q.xy, u_artLod);
      color += left * inkSeen(ink, inside < 0 ? -1.0 : 1.0);
      left *= passInk(ink);
    }

    if (inside < 0) {
      o = standUp(k, q - hit.normal * STEP);
      d = standUpDir(k, refract(e, hit.normal, 1.0 / IOR));
      inside = k;
    } else {
      if (k == 1 && !hit.cut && hit.normal.z > 0.0) { // the slot the foot stands in
        vec2 s = abs(q.xy) - vec2(u_foot, u_half);
        left *= mix(0.45, 1.0, smoothstep(0.0, 0.5, abs(max(s.x, s.y))));
      }
      vec3 out_ = refract(e, -hit.normal, IOR);
      if (dot(out_, out_) < 0.5) {
        o = standUp(k, q - hit.normal * STEP);
        d = standUpDir(k, reflect(e, hit.normal));
      } else {
        left *= 1.0 - reflected(dot(out_, hit.normal));
        o = standUp(k, q + hit.normal * STEP);
        d = standUpDir(k, out_);
        inside = -1;
      }
    }
    if (max(left.r, max(left.g, left.b)) < 0.01) return vec4(color, 1.0);
  }
  return vec4(color + left * 0.35 * (1.0 + u_power), 1.0); // light still bouncing inside
}

void main() {
  vec2 p = ((gl_FragCoord.xy + u_offset) / u_resolution * 2.0 - 1.0) * vec2(u_aspect, 1.0) * u_tan;
  vec3 ahead = normalize(u_target - u_eye), right = normalize(cross(ahead, vec3(0.0, 1.0, 0.0))), up = cross(right, ahead);
  sight = toObject(normalize(ahead + right * p.x + up * p.y));
  vec4 seen = follow(toObject(u_eye), sight);
  o_color = vec4(min(seen.rgb, vec3(12.0)), seen.a);
}
