// A mix's color as CSS, for the palette: the contract's Kubelka-Munk formula on the sheet's cream, as in show.frag.
import type { WaterMix } from '../../core/contract';
import { inkOf } from './sim/ink';
import { CREAM } from './sim/parameters';

export function washColor(mix: WaterMix, amount: number): string {
  const ink = inkOf(mix, amount);
  const channels = CREAM.map((ground, c) => {
    const [K, S] = [ink[c], ink[c + 3]];
    const a = 1 + K / S;
    const b = Math.sqrt(a * a - 1);
    const d = a * Math.sinh(b * S) + b * Math.cosh(b * S);
    const R = Math.sinh(b * S) / d;
    const linear = R + (ground * (b / d) ** 2) / (1 - ground * R);
    return Math.round(255 * Math.min(1, linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055));
  });
  return `rgb(${channels.join(' ')})`;
}
