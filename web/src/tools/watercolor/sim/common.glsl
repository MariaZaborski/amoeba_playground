#version 300 es
// Shared by every stage of Watercolor. Textures of the simulation hold the top row first, so y points down in all of
// them; only show.frag turns the picture over for the canvas. The model's passes and their equations are in
// contract/README.md, "Watercolor", and hs/src/Amoeba/Watercolor/Model.hs runs the same ones.
precision highp float;
precision highp int;
precision highp sampler2D;

uniform ivec2 u_cells;   // the grid
uniform ivec2 u_coarse;  // the grid of water levels and velocities
uniform int u_cell;      // cells along one side of a coarse one
