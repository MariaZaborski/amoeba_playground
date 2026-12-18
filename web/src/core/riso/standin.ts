// TODO(hs-port): replaced by the Haskell core module; delete after the swap.
// A TypeScript copy of "Riso frames" in contract/README.md. The golden files in
// contract/riso, written by the Haskell side, keep the two in step.
import type { Crease, ErrorCode, PlateParams, RisoRequest, RisoResult } from '../contract';
import { hash32, signed, unit } from '../hash';

const FOLD_THRESHOLDS = [0, 0.35, 0.6, 0.8];

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const INT_FIELDS = ['version', 'seed', 'wearSeed', 'frames', 'inks', 'linePlate'] as const;
const NUMBER_FIELDS = ['misregistration', 'folds', 'tears'] as const;

type Failure = { ok: false; error: { code: ErrorCode; path: string; message: string } };
const fail = (code: ErrorCode, path: string, message: string): Failure => ({ ok: false, error: { code, path, message } });

/** The checks of the validation table, in its order; null when the request is valid. */
function check(v: unknown): Failure | null {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return fail('badJson', '', 'a riso request is a JSON object');
  const o = v as Record<string, unknown>;
  if (!INT_FIELDS.every((k) => isInt(o[k])) || !NUMBER_FIELDS.every((k) => isNumber(o[k]))) {
    return fail('badJson', '', 'a riso request has every field, with its type');
  }
  const r = o as unknown as RisoRequest;
  if (r.version !== 1) return fail('badVersion', 'version', 'expected version 1');
  const seedOk = (s: number) => s >= 0 && s <= 4294967295;
  if (!seedOk(r.seed)) return fail('badValue', 'seed', 'seed must be an integer from 0 to 4294967295');
  if (!seedOk(r.wearSeed)) return fail('badValue', 'wearSeed', 'wearSeed must be an integer from 0 to 4294967295');
  if (r.frames < 1 || r.frames > 8) return fail('badValue', 'frames', 'frames must be from 1 to 8');
  if (r.misregistration < 0 || r.misregistration > 16) return fail('badValue', 'misregistration', 'misregistration must be from 0 to 16');
  if (r.folds < 0 || r.folds > 1) return fail('badValue', 'folds', 'folds must be from 0 to 1');
  if (r.tears < 0 || r.tears > 1) return fail('badValue', 'tears', 'tears must be from 0 to 1');
  if (r.inks < 1 || r.inks > 3) return fail('badValue', 'inks', 'inks must be from 1 to 3');
  if (r.linePlate < -1 || r.linePlate >= r.inks) return fail('badValue', 'linePlate', 'linePlate must be -1 or one of the inks in use');
  return null;
}

/** Plate drift, grain seeds, creases and the torn corner for a request; never throws. */
export function risoFramesStandin(request: unknown): RisoResult {
  const failure = check(request);
  if (failure) return failure;
  const r = request as RisoRequest;
  const m = r.misregistration;
  const anchor = Math.max(0, r.linePlate);
  const drift = 2 * Math.PI * unit(hash32(r.seed, 1, 0, 0));

  const plate = (i: number, f: number): PlateParams => {
    const grainSeed = hash32(r.seed, 8, i, f);
    if (i === anchor) return { offset: [0, 0], rotation: 0, stretch: 1, grainSeed };
    const a = drift + 0.55 * signed(hash32(r.seed, 2, i, 0));
    const mag = m * (0.6 + 0.4 * unit(hash32(r.seed, 3, i, 0)));
    const still = r.frames === 1;
    const jx = still ? 0 : m * 0.09 * signed(hash32(r.seed, 6, i, f));
    const jy = still ? 0 : m * 0.09 * signed(hash32(r.seed, 7, i, f));
    return {
      offset: [Math.cos(a) * mag + jx, Math.sin(a) * mag + jy],
      rotation: 0.0004 * m * signed(hash32(r.seed, 4, i, 0)),
      stretch: 1 + 0.00025 * m * signed(hash32(r.seed, 5, i, 0)),
      grainSeed,
    };
  };

  const w = r.wearSeed;
  const crease = (k: number, th: number): Crease => {
    let point: [number, number];
    let angle: number;
    if (k === 0) {
      point = [0.5 + 0.03 * signed(hash32(w, 10, 0, 0)), 0.5];
      angle = 0.015 * signed(hash32(w, 11, 0, 0));
    } else if (k === 1) {
      point = [0.5, 0.5 + 0.04 * signed(hash32(w, 10, 1, 0))];
      angle = Math.PI / 2 + 0.02 * signed(hash32(w, 11, 1, 0));
    } else {
      point = [0.15 + 0.7 * unit(hash32(w, 10, k, 0)), 0.15 + 0.7 * unit(hash32(w, 12, k, 0))];
      angle = Math.PI * unit(hash32(w, 11, k, 0));
    }
    const weight = Math.min(1, (r.folds - th) * 3 + 0.25) * Math.sqrt(r.folds);
    return { point, normal: [Math.cos(angle), Math.sin(angle)], weight };
  };

  return {
    ok: true,
    version: 1,
    frames: Array.from({ length: r.frames }, (_, f) => ({ plates: Array.from({ length: r.inks }, (_, i) => plate(i, f)) })),
    creases: FOLD_THRESHOLDS.flatMap((th, k) => (r.folds > th ? [crease(k, th)] : [])),
    tornCorner: r.tears > 0.45 ? { corner: hash32(w, 13, 0, 0) % 4, size: (r.tears - 0.45) * 0.22 } : null,
  };
}
