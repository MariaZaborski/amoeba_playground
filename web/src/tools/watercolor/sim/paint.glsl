// How a cell holds its water and paint, in four textures. Paint is kept as what it does to light: its Kubelka-Munk sums
// K and S for red, green and blue, and its grain, the sum of amount * mean K * granulation. Any number of pigments fits.
//   water    r depth, g damp, b grain in the water, a grain on the paper
//   carried  K of the paint in the water, and its S for blue
//   settled  the same for the paint on the paper
//   body     S for red and green, in the water (rg) and on the paper (ba)
uniform sampler2D u_water;
uniform sampler2D u_carried;
uniform sampler2D u_settled;
uniform sampler2D u_body;

/** Paint: k holds K and S for blue; b holds S for red and green, and the grain. */
struct Paint { vec4 k; vec3 b; };
Paint carriedAt(ivec2 c) { return Paint(texelFetch(u_carried, c, 0), vec3(texelFetch(u_body, c, 0).rg, texelFetch(u_water, c, 0).b)); }
Paint settledAt(ivec2 c) { return Paint(texelFetch(u_settled, c, 0), vec3(texelFetch(u_body, c, 0).ba, texelFetch(u_water, c, 0).a)); }
/** 0 to 1: how much the paint gathers in the hollows. */
float grainOf(float meanK, float grain) { return meanK > 1e-6 ? clamp(grain / meanK, 0.0, 1.0) : 0.0; }
float meanK(vec4 k) { return (k.r + k.g + k.b) / 3.0; }
