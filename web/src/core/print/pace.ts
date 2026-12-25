// How far a kit is, for its progress bar. The maker only says when a file is finished, and one PDF can take longer
// than all the pictures, so files count by the time their kind takes, and the bar moves on inside a file by the
// time that has passed.
import { loadSettings, numberIn, saveSettings } from './settings';

/** What a file costs beside a plate's PSD, as measured on kits at 600 dpi. */
export function costOf(name: string): number {
  if (/(info\.txt|\.svg|\.dxf)$/.test(name)) return 0.05;
  if (/_(steps|pages)\.pdf$/.test(name)) return 1;
  if (/_all-inks\.pdf$/.test(name)) return 20;
  if (/\.pdf$/.test(name)) return 10;
  if (/_(proof|preview|preview-back|cutline|cutline-base)\.png$/.test(name)) return 2;
  return /\.png$/.test(name) ? 3 : 1;
}

/** 0 to 1. `inFile` is how long the current file has taken and `pace` the milliseconds that a cost of 1 takes. */
export function shareDone(files: readonly string[], done: number, inFile: number, pace: number): number {
  const costs = files.map(costOf);
  const sum = (list: number[]) => list.reduce((total, c) => total + c, 0);
  const whole = sum(costs);
  if (!whole || done >= files.length) return files.length ? 1 : 0;
  // Slower than expected, the bar slows down instead of waiting full at the file's end.
  const expected = inFile / (costs[done] * Math.max(1, pace));
  const part = expected < 0.7 ? expected : 1 - 0.3 * Math.exp((0.7 - expected) / 0.3);
  return (sum(costs.slice(0, done)) + part * costs[done]) / whole;
}

/** The pace after the first `done` files took `elapsed` milliseconds; the old one while they say too little. */
export function paceAfter(files: readonly string[], done: number, elapsed: number, before: number): number {
  const cost = files.slice(0, done).reduce((total, name) => total + costOf(name), 0);
  return cost >= 1 && elapsed > 0 ? elapsed / cost : before;
}

const key = (tool: string) => `amoeba-kit-pace-${tool}`;
const FIRST = { pace: 1500 };

/** The pace of this device's last kit; a guess before the first. */
export const loadPace = (tool: string): number => loadSettings(key(tool), FIRST, { pace: numberIn(1, 1e6) }).pace;
export const savePace = (tool: string, pace: number): void => saveSettings(key(tool), { pace: Math.round(Math.min(1e6, Math.max(1, pace))) });
