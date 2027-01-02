// What a brush loaded with a mix leaves: the paint's Kubelka-Munk sums in water one deep ("Paint" in contract/README.md).
import type { PigmentKey, WaterInk, WaterMix } from '../../../core/contract';
import { PARAMETERS, pigmentOf } from './parameters';

/** The sums of `amount` of a mix, each pigment by its parts. */
export function inkOf(mix: WaterMix, amount: number): WaterInk {
  const ink: WaterInk = [0, 0, 0, 0, 0, 0, 0];
  const parts = Object.entries(mix) as [PigmentKey, number][];
  const all = parts.reduce((sum, [, n]) => sum + n, 0);
  for (const [key, n] of parts) {
    const { absorption: K, scattering: S, granulation } = pigmentOf(key);
    const share = (amount * n) / all;
    [...K, ...S, ((K[0] + K[1] + K[2]) / 3) * granulation].forEach((v, i) => (ink[i] += share * v));
  }
  return ink;
}

/** How strong the paint of a brush is, for its pigment from 0 to 1. */
export const strengthOf = (pigment: number) => PARAMETERS.brush.ink[0] * pigment ** PARAMETERS.brush.ink[1];
