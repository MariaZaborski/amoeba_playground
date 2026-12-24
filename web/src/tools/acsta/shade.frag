// Straight light on the table: how much of the lamp each point sees through the plates and past the ring, tinted by
// the ink. Light that meets a cut edge is left to the light points of photon.vert.
in vec2 v_uv;
out vec4 o_light;
uniform float u_table; // half the side of the square of table this map covers
uniform vec2 u_offset;

const vec3 EDGE_SHADOW = vec3(0.04);

vec3 through(int plate, vec3 p, vec3 d) {
  vec3 q = layFlat(plate, p), e = layFlatDir(plate, d);
  Hit into = enterPlate(plate, q, e);
  if (into.t < 0.0) return vec3(1.0);
  if (into.cut) return EDGE_SHADOW;
  vec3 inside = refract(e, vec3(0.0, 0.0, sign(into.normal.z)), 1.0 / IOR), start = q + e * into.t + inside * STEP;
  if (leavePlate(plate, start, inside).cut) return EDGE_SHADOW;
  vec3 light = vec3(0.9);
  light *= printAt(plate, (start + inside * ((-halfThickness(plate) - start.z) / inside.z)).xy, u_artLod, 1.0).pass;
  return light;
}

void main() {
  vec3 p = toObject(vec3((v_uv.x * 2.0 - 1.0) * u_table, -0.01, (v_uv.y * 2.0 - 1.0) * u_table));
  vec3 side = normalize(cross(u_light, vec3(0.0, 1.0, 0.0))), up = cross(side, u_light), sum = vec3(0.0);
  for (int i = 0; i < 6; i++) { // a lamp 4 degrees across
    float a = float(i) * 2.399 + u_offset.x * 6.283, r = sqrt((float(i) + u_offset.y + 0.5) / 6.0) * 0.035;
    vec3 d = toObject(normalize(u_light + side * cos(a) * r + up * sin(a) * r));
    if (!u_keychain) sum += through(0, p, d) * through(1, p, d);
    else if (meetRing(layFlat(RING, p), d).t < 0.0) sum += through(0, p, d);
  }
  o_light = vec4(sum / 6.0, 1.0);
}
