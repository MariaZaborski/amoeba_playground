// A pigment's color as CSS, for the palette: the contract's Kubelka-Munk formula on white paper, as in show.frag.
import type { PigmentKey } from '../../core/contract';
import { pigmentOf } from './sim/parameters';

export function washColor(key: PigmentKey, amount: number): string {
  const { absorption, scattering } = pigmentOf(key);
  const channels = absorption.map((k, c) => {
    const S = amount * scattering[c];
    const a = 1 + k / scattering[c];
    const b = Math.sqrt(a * a - 1);
    const d = a * Math.sinh(b * S) + b * Math.cosh(b * S);
    const R = Math.sinh(b * S) / d;
    const linear = R + (b / d) ** 2 / (1 - R);
    return Math.round(255 * Math.min(1, linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055));
  });
  return `rgb(${channels.join(' ')})`;
}
