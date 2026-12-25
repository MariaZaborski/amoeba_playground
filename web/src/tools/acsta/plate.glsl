// Light through flat plates: the piece (plate 0) and, under a standee, its base (plate 1). A keychain hangs from a
// steel ring instead. Lengths are millimetres, y is up.
// Object space turns with the piece. Each plate is traced lying flat, its outline in xy and its thickness along z,
// against the distance to its cut; the piece's distance comes from cutPlate and is only read here.
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_field;  // distance to the piece's cut, negative inside
uniform vec4 u_box;         // what u_field covers: lower left corner, size
uniform sampler2D u_art;    // the drawing, premultiplied
uniform sampler2D u_back;   // the back's drawing in the same place, as it lies when seen from the front
uniform bool u_ownBack;     // which is another one than the front's
uniform sampler2D u_mask;   // where white may go, as alpha, in the same place too
uniform sampler2D u_baseArt; // the drawing on the base, premultiplied, its top at the far side
uniform vec4 u_artBox;
uniform float u_artLod;     // the mip level that suits the pass
uniform float u_baseLod;
uniform float u_half;       // half the piece's thickness
uniform float u_lift;       // height of the piece's own zero above the table
uniform bool u_keychain;    // a ring and no base
uniform vec2 u_ringCenter;  // in the piece's plane, as u_ringAway, which points from the hole to it
uniform vec2 u_ringAway;
uniform vec2 u_ringSize;    // its radius and its wire's
uniform vec2 u_base;        // half the base's width and depth
uniform float u_baseHalf;   // half the base's thickness
uniform int u_baseShape;    // 0 oval, 1 rectangle, 2 rounded rectangle
uniform float u_baseCorner; // the radius of a rounded base's corners
uniform float u_tab;        // half the width of the tab that stands in the base, 0 for none
uniform float u_turn;       // radians
uniform float u_white;      // opacity of the white behind the ink
uniform vec3 u_light;       // towards the lamp
uniform float u_power;      // the lamp's strength

const float IOR = 1.49;
const float EDGE = 0.45;    // how far the polish rounds the cut's corners
const float SCATTER = 0.3;  // how much light a laser-cut edge scatters instead of passing on, by eye
const float STEP = 0.04;    // how far a ray starts from the surface it just crossed
const float GAP = 0.08;     // between the tab and the slot, on every side

vec3 toObject(vec3 v) { float c = cos(u_turn), s = sin(u_turn); return vec3(c * v.x - s * v.z, v.y, s * v.x + c * v.z); }
vec3 toWorld(vec3 v) { float c = cos(u_turn), s = sin(u_turn); return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z); }

// Between object space and a plate's own flat space. The base's thickness is the object's y.
vec3 layFlat(int plate, vec3 p) { return plate == 1 ? vec3(p.x, p.z, p.y - u_baseHalf) : vec3(p.x, p.y - u_lift, p.z); }
vec3 layFlatDir(int plate, vec3 d) { return plate == 1 ? d.xzy : d; }
vec3 standUp(int plate, vec3 p) { return plate == 1 ? vec3(p.x, p.z + u_baseHalf, p.y) : vec3(p.x, p.y + u_lift, p.z); }
vec3 standUpDir(int plate, vec3 d) { return plate == 1 ? d.xzy : d; }
float halfThickness(int plate) { return plate == 0 ? u_half : u_baseHalf; }

float toBox(vec2 p, vec2 half_) {
  vec2 q = abs(p) - half_;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

// Distance from a point of a plate's plane to its cut, negative inside. The piece has a tab under its foot, as deep
// as the base is thick, and the base a slot for it.
float toCut(int plate, vec2 p) {
  if (plate == 0) {
    vec2 q = (p - u_box.xy) / u_box.zw, c = clamp(q, 0.0, 1.0);
    float piece = textureLod(u_field, c, 0.0).r + length((q - c) * u_box.zw);
    return u_tab > 0.0 ? min(piece, toBox(p - vec2(0.0, 1.0 - u_baseHalf), vec2(u_tab, 1.0 + u_baseHalf))) : piece;
  }
  float slot = toBox(p, vec2(u_tab, u_half) + GAP), base;
  if (u_baseShape == 0) {
    float a = length(p / u_base), b = length(p / (u_base * u_base));
    base = b < 1e-5 ? -min(u_base.x, u_base.y) : a * (a - 1.0) / b;
  } else {
    float r = u_baseShape == 2 ? u_baseCorner : 0.0;
    base = toBox(p, u_base - r) - r;
  }
  return max(base, -slot);
}

vec2 awayFromPlate(int plate, vec2 p) {
  const vec2 e = vec2(0.35, 0.0);
  vec2 g = vec2(toCut(plate, p + e.xy) - toCut(plate, p - e.xy), toCut(plate, p + e.yx) - toCut(plate, p - e.yx));
  float l = length(g);
  return l < 1e-5 ? vec2(0.0, 1.0) : g / l;
}

// The faces lean outward near the cut, and the cut leans towards the faces near its corners.
vec3 faceNormal(int plate, vec2 p, float side) {
  float near = clamp(1.0 + toCut(plate, p) / EDGE, 0.0, 1.0);
  return near == 0.0 ? vec3(0.0, 0.0, side) : normalize(vec3(awayFromPlate(plate, p) * near * near * 0.9, side));
}
vec3 cutNormal(int plate, vec3 p) {
  float near = clamp((abs(p.z) - halfThickness(plate) + EDGE) / EDGE, 0.0, 1.0);
  return normalize(vec3(awayFromPlate(plate, p.xy), sign(p.z) * near * near * 0.9));
}

struct Hit {
  float t;     // distance along the ray, -1 for none
  vec3 normal; // out of the plate
  bool cut;    // through the cut edge, not a face
};
const Hit MISS = Hit(-1.0, vec3(0.0), false);

// Where a ray outside a plate enters it.
Hit enterPlate(int plate, vec3 o, vec3 d) {
  float h = halfThickness(plate);
  vec2 lo = plate == 0 ? u_box.xy : -u_base, hi = plate == 0 ? u_box.xy + u_box.zw : u_base;
  vec3 inverse = 1.0 / (d + vec3(equal(d, vec3(0.0))) * 1e-7);
  vec3 a = (vec3(lo, -h) - o) * inverse, b = (vec3(hi, h) - o) * inverse;
  vec3 first = min(a, b), last = max(a, b);
  float t = max(max(first.x, first.y), max(first.z, 0.0)), end = min(last.x, min(last.y, last.z));
  if (end <= t) return MISS;
  vec3 p = o + d * t;
  if (abs(o.z) > h && t == first.z && toCut(plate, p.xy) < 0.0) return Hit(t, faceNormal(plate, p.xy, sign(o.z)), false);
  float across = length(d.xy);
  if (across < 1e-4) return MISS;
  for (int i = 0; i < 56; i++) {
    p = o + d * t;
    float away = toCut(plate, p.xy);
    if (away < 0.03) return Hit(t, cutNormal(plate, p), true);
    t += max(away * 0.95, 0.04) / across;
    if (t > end) return MISS;
  }
  return MISS;
}

// Where a ray inside a plate meets its surface.
Hit leavePlate(int plate, vec3 o, vec3 d) {
  float h = halfThickness(plate), across = length(d.xy);
  float toFace = abs(d.z) < 1e-5 ? 1e6 : max(((d.z > 0.0 ? h : -h) - o.z) / d.z, 0.0);
  float t = 0.0;
  if (across > 1e-4) {
    for (int i = 0; i < 44; i++) {
      vec3 p = o + d * t;
      float left = -toCut(plate, p.xy);
      if (left < 0.02) {
        if (t < toFace) return Hit(t, cutNormal(plate, p), true);
        break;
      }
      t += max(left * 0.95, 0.04) / across;
      if (t >= toFace) break;
    }
  }
  return Hit(toFace, faceNormal(plate, (o + d * toFace).xy, sign(d.z)), false);
}

// Where a ray meets the ring, which stands at right angles to the piece. In the piece's flat space.
Hit meetRing(vec3 o, vec3 d) {
  float R = u_ringSize.x, wire = u_ringSize.y;
  vec3 across = vec3(-u_ringAway.y, u_ringAway.x, 0.0), from = o - vec3(u_ringCenter, 0.0);
  float b = dot(from, d), c = dot(from, from) - (R + wire) * (R + wire), inside = b * b - c;
  if (inside < 0.0) return MISS;
  float t = max(-b - sqrt(inside), 0.0), end = sqrt(inside) - b;
  for (int i = 0; i < 40 && t < end; i++) {
    vec3 p = from + d * t, flat_ = p - across * dot(p, across);
    vec3 off = p - normalize(flat_ + 1e-6) * R;
    float away = length(off) - wire;
    if (away < 0.02) return Hit(t, normalize(off), false);
    t += away;
  }
  return MISS;
}

const int RING = 2;

// What a ray in the air meets first: `plate` says which plate, or RING.
Hit meetFirst(vec3 o, vec3 d, out int plate) {
  plate = 0;
  Hit first = enterPlate(0, layFlat(0, o), layFlatDir(0, d)), other = MISS;
  if (u_keychain) other = meetRing(layFlat(RING, o), layFlatDir(RING, d));
  else other = enterPlate(1, layFlat(1, o), layFlatDir(1, d));
  if (other.t >= 0.0 && (first.t < 0.0 || other.t < first.t)) {
    plate = u_keychain ? RING : 1;
    return other;
  }
  return first;
}

float reflected(float cosine) {
  float m = 1.0 - clamp(cosine, 0.0, 1.0), m2 = m * m;
  return 0.0387 + 0.9613 * m2 * m2 * m;
}

// The front's ink is printed on the piece's back face, then the white and then the back's ink. The base is printed
// underneath, white last.
bool isPrinted(int plate, Hit hit) { return !hit.cut && hit.normal.z < 0.0; }
vec3 fromScreen(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec4 straight(vec4 ink) { return ink.a < 0.004 ? vec4(0.0) : vec4(fromScreen(ink.rgb / ink.a), ink.a); }

struct Print {
  vec4 ink;      // the colour seen from one side, and how much of the acrylic the print covers
  float white;   // opacity of the white in it
  float stopped; // the share of light it holds back
  vec3 pass;     // what is left of light that goes through
};
const vec3 WHITE = vec3(0.9);

// The print at a point of a plate, seen from its front (side 1) or its back (-1).
Print printAt(int plate, vec2 p, float lod, float side) {
  vec4 front, back = vec4(0.0);
  float white = u_white;
  if (plate == 1) {
    front = straight(textureLod(u_baseArt, vec2(0.5 + 0.5 * p.x / u_base.x, 0.5 - 0.5 * p.y / u_base.y), u_baseLod));
  } else {
    vec2 uv = (p - u_artBox.xy) / u_artBox.zw;
    front = straight(textureLod(u_art, uv, lod));
    back = straight(textureLod(u_back, uv, lod));
    white *= textureLod(u_mask, uv, lod).a;
  }
  vec4 near = side > 0.0 ? front : back, far = side > 0.0 ? back : front;
  Print r;
  float covered = max(front.a, back.a);
  vec3 under = mix(far.rgb, WHITE, white); // where the nearer ink leaves gaps
  r.ink = vec4(covered > 0.0 ? mix(under, near.rgb, near.a / covered) : WHITE, covered);
  r.white = white;
  r.stopped = covered * mix(0.12, 1.0, white);
  r.pass = (1.0 - r.stopped) * mix(vec3(1.0), front.rgb, front.a) * (u_ownBack ? mix(vec3(1.0), back.rgb, back.a) : vec3(1.0));
  return r;
}
