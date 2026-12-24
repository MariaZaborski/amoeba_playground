// Light bent by the cut edges: each vertex is one light point, aimed from the lamp at an edge, followed through the
// plates and drawn where it lands on the table.
uniform sampler2D u_rims;     // points spread evenly along the cuts: row 0 the piece, row 1 the base
uniform vec2 u_rimLengths;
uniform float u_glow;         // how much brighter than in real life
uniform float u_table;
uniform float u_mapSize;
uniform uint u_sample;
uniform int u_count;
out vec3 v_light;

const float POINT = 6.0; // pixels

float random(uint id, uint salt) { // PCG, seeded by the point and the sample
  uint x = (id * 8u + salt) * 747796405u + u_sample * 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return float(((x >> 22u) ^ x) >> 8u) / 16777216.0;
}

void main() {
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0); // off the map unless the light point lands on it
  gl_PointSize = POINT;
  v_light = vec3(0.0);

  uint id = uint(gl_VertexID);
  int plate = !u_keychain && id % 4u == 0u ? 1 : 0;
  float share = u_keychain ? 1.0 : plate == 1 ? 0.25 : 0.75;

  float a = random(id, 0u) * 6.283, r = sqrt(random(id, 1u)) * 0.03;
  vec3 side = normalize(cross(u_light, vec3(0.0, 1.0, 0.0))), up = cross(side, u_light);
  vec3 d = toObject(-normalize(u_light + side * cos(a) * r + up * sin(a) * r)), e = layFlatDir(plate, d);

  // The band of rays that can meet the cut, given how far the light slides sideways within the thickness.
  vec2 rim = texelFetch(u_rims, ivec2(int(random(id, 2u) * 1023.99), plate), 0).rg;
  float band = 2.0 * halfThickness(plate) * length(e.xy) / max(abs(e.z), 0.05) + 1.2;
  if (plate == 0) band = min(14.0, band);
  vec3 aim = standUp(plate, vec3(rim - awayFromPlate(plate, rim) * (random(id, 3u) * 1.6 - 0.6) * band, 0.0));
  float area = u_rimLengths[plate] * 1.6 * band * abs(e.z) / (float(u_count) * share);

  vec3 o = aim - d * 400.0, light = vec3(1.0);
  int inside = -1;
  bool bent = false;
  for (int i = 0; i < 9; i++) {
    if (inside < 0) {
      int k;
      Hit hit = meetFirst(o, d, k);
      if (hit.t < 0.0) break;
      if (k == RING) return;
      vec3 q = layFlat(k, o) + layFlatDir(k, d) * hit.t, f = layFlatDir(k, d);
      light *= 1.0 - reflected(-dot(f, hit.normal));
      if (isPrinted(k, hit)) light *= printAt(k, q.xy, u_artLod, 1.0).pass;
      bent = bent || hit.cut;
      o = standUp(k, q - hit.normal * STEP);
      d = standUpDir(k, refract(f, hit.normal, 1.0 / IOR));
      inside = k;
    } else {
      int k = inside;
      vec3 q = layFlat(k, o), f = layFlatDir(k, d);
      Hit hit = leavePlate(k, q, f);
      q += f * hit.t;
      if (isPrinted(k, hit)) light *= printAt(k, q.xy, u_artLod, 1.0).pass;
      bent = bent || hit.cut;
      vec3 out_ = refract(f, -hit.normal, IOR);
      if (dot(out_, out_) < 0.5) {
        o = standUp(k, q - hit.normal * STEP);
        d = standUpDir(k, reflect(f, hit.normal));
      } else {
        light *= 1.0 - reflected(dot(out_, hit.normal));
        o = standUp(k, q + hit.normal * STEP);
        d = standUpDir(k, out_);
        inside = -1;
      }
    }
    if (max(light.r, max(light.g, light.b)) < 0.02) return;
  }
  if (inside >= 0 || !bent || d.y > -0.02) return;
  vec3 landed = toWorld(o + d * (-o.y / d.y));
  if (max(abs(landed.x), abs(landed.z)) > u_table) return;
  float texel = 2.0 * u_table / u_mapSize;
  // The limit keeps one lucky point from drawing a visible square.
  v_light = min(light * u_glow * area / (texel * texel * POINT * POINT * u_light.y), vec3(0.6));
  gl_Position = vec4(landed.xz / u_table, 0.0, 1.0);
}
