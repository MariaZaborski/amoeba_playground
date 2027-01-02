// The numbers the shaders step with: contract/watercolor/parameters.json, brought to a grid's scale.
import parametersJson from '../../../../../contract/watercolor/parameters.json';
import pigmentsJson from '../../../../../contract/watercolor/pigments.json';
import type { Pigment, PigmentKey, WaterParameters } from '../../../core/contract';

export const PARAMETERS = parametersJson as WaterParameters;
export const PIGMENTS = pigmentsJson as Pigment[];
export const pigmentOf = (key: PigmentKey): Pigment => PIGMENTS.find((p) => p.key === key)!;

/** Cells on the shorter side of a grid of scale 1. */
export const REFERENCE_CELLS = 512;
/** The most a scaled spread or levelling may be: past it, neighbours hand water back and forth and it never comes to rest. */
const MOST_SPREAD = 0.2;
const MOST_LEVEL = 0.12;
const MOST_MIXING = 0.05;

/**
 * The parameters on a grid whose cells are `scale` times smaller. Such a grid takes `scale` times as many steps in the
 * same time, so that the same painting spreads and dries alike on every grid ("Scale" in contract/README.md).
 */
export function scaled(p: WaterParameters, scale: number): WaterParameters {
  const rate = (v: number) => v / scale;
  const spread = (v: number) => Math.min(MOST_SPREAD, v * scale);
  return {
    ...p,
    stepsPerSecond: p.stepsPerSecond * scale,
    flow: { ...p.flow, drag: rate(p.flow.drag), viscosity: spread(p.flow.viscosity), level: Math.min(MOST_LEVEL, p.flow.level * scale) },
    water: { evaporation: rate(p.water.evaporation), edgeEvaporation: rate(p.water.edgeEvaporation), edgeReach: p.water.edgeReach * scale },
    capillary: { ...p.capillary, absorption: rate(p.capillary.absorption), spread: spread(p.capillary.spread) },
    pigment: { settle: rate(p.pigment.settle), lift: rate(p.pigment.lift), slope: p.pigment.slope * scale, mixing: Math.min(MOST_MIXING, p.pigment.mixing * scale) },
    papers: Object.fromEntries(Object.entries(p.papers).map(([k, v]) => [k, { ...v, grain: v.grain * scale }])) as WaterParameters['papers'],
  };
}
