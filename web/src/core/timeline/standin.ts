// TODO(hs-port): replaced by the Haskell core module; delete after the swap.
// A TypeScript copy of the timeline described in contract/README.md (Contract v1).
// The golden files in contract/examples, written by the Haskell side, keep the two in step.
import type { Curve, ErrorCode, FlashStyle, FrameParams, Impact, LinesParams, Preset, SmearParams, TimelineRequest, TimelineResult } from '../contract';
import { hash32, signed } from '../hash';

const MAX_FRAMES = 1200;
const MAX_DURATION_US = 20_000_000;
const MAX_IMPACTS = 64;
const MAX_SEED = 4294967295;
const SECOND_US = 1_000_000;

class ContractFailure {
  constructor(readonly code: ErrorCode, readonly path: string, readonly message: string) {}
}

export function evaluateStandin(presets: Preset[], request: unknown): TimelineResult {
  try {
    const req = validate(presets, request);
    return evaluate(presets, req);
  } catch (e) {
    if (e instanceof ContractFailure) return { ok: false, error: { code: e.code, path: e.path, message: e.message } };
    throw e;
  }
}

// ---------- validation ----------

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function hasContractShape(v: unknown): v is TimelineRequest {
  if (!isObject(v)) return false;
  const { version, frameTimes, duration, loops, seed, intense, impacts } = v;
  if (!isInt(version) || !isInt(duration) || !isInt(seed)) return false;
  if (typeof loops !== 'boolean' || typeof intense !== 'boolean') return false;
  if (!Array.isArray(frameTimes) || !frameTimes.every(isInt)) return false;
  if (!Array.isArray(impacts)) return false;
  return impacts.every(
    (i) =>
      isObject(i) &&
      isInt(i.at) &&
      typeof i.preset === 'string' &&
      isObject(i.sliders) &&
      isNum(i.sliders.intensity) &&
      isNum(i.sliders.length) &&
      Array.isArray(i.center) &&
      i.center.every(isNum),
  );
}

function badValue(path: string, message: string): never {
  throw new ContractFailure('badValue', path, message);
}

function validate(presets: Preset[], v: unknown): TimelineRequest {
  if (!hasContractShape(v)) throw new ContractFailure('badJson', '', 'request is not a Contract v1 object');
  if (v.version !== 1) throw new ContractFailure('badVersion', 'version', 'expected version 1');

  const t = v.frameTimes;
  if (t.length < 1 || t.length > MAX_FRAMES) badValue('frameTimes', `expected 1 to ${MAX_FRAMES} frame times`);
  if (t[0] !== 0) badValue('frameTimes[0]', 'the first frame time must be 0');
  for (let i = 1; i < t.length; i++) if (t[i] <= t[i - 1]) badValue(`frameTimes[${i}]`, 'frame times must increase');
  const last = t[t.length - 1];

  if (v.duration <= last || v.duration > MAX_DURATION_US) badValue('duration', 'duration must exceed the last frame time and be at most 20 s');
  if (v.seed < 0 || v.seed > MAX_SEED) badValue('seed', 'seed must fit in 32 bits');
  if (v.impacts.length > MAX_IMPACTS) badValue('impacts', `at most ${MAX_IMPACTS} impacts`);

  v.impacts.forEach((imp, k) => {
    const p = `impacts[${k}]`;
    if (imp.at < 0 || imp.at > last) badValue(`${p}.at`, 'impact must fall within the frames');
    if (!presets.some((pr) => pr.id === imp.preset)) throw new ContractFailure('unknownPreset', `${p}.preset`, `no preset "${imp.preset}"`);
    const inUnit = (x: number) => x >= 0 && x <= 1;
    if (!inUnit(imp.sliders.intensity)) badValue(`${p}.sliders.intensity`, 'expected 0 to 1');
    if (!inUnit(imp.sliders.length)) badValue(`${p}.sliders.length`, 'expected 0 to 1');
    if (imp.center.length !== 2 || !imp.center.every(inUnit)) badValue(`${p}.center`, 'expected two numbers from 0 to 1');
  });
  return v;
}

// ---------- evaluation ----------

const EASES: Record<Curve['ease'], (p: number) => number> = {
  linear: (p) => p,
  outQuad: (p) => 1 - (1 - p) * (1 - p),
  outCubic: (p) => 1 - (1 - p) * (1 - p) * (1 - p),
};

export function evalCurve(c: Curve, u: number): number {
  const k = c.keys;
  if (u <= k[0][0]) return k[0][1];
  if (u >= k[k.length - 1][0]) return k[k.length - 1][1];
  for (let j = 1; j < k.length; j++) {
    const [u1, v1] = k[j];
    if (u < u1) {
      const [u0, v0] = k[j - 1];
      return v0 + (v1 - v0) * EASES[c.ease]((u - u0) / (u1 - u0));
    }
  }
  return k[k.length - 1][1];
}

const NO_LINES: LinesParams = { kind: 'none', center: [0.5, 0.5], amount: 0, phase: 0, seed: 0 };
const NO_SMEAR_CURVE: Curve = { keys: [[0, 0]], ease: 'linear' };

interface Raw {
  flash: FlashStyle;
  owner: number;
  lines: LinesParams | null;
  linesOwner: number;
  smear: SmearParams | null;
  shake: [number, number];
  zoom: number;
}

function evaluate(presets: Preset[], req: TimelineRequest): TimelineResult {
  const t = req.frameTimes;
  const n = t.length;
  const D = req.duration;
  const raw: Raw[] = t.map(() => ({ flash: 'none', owner: -1, lines: null, linesOwner: -1, smear: null, shake: [0, 0], zoom: 1 }));

  req.impacts.forEach((imp: Impact, k) => {
    const p = presets.find((pr) => pr.id === imp.preset)!;
    const I = imp.sliders.intensity;
    const S = p.spanUs.min + (p.spanUs.max - p.spanUs.min) * imp.sliders.length;

    for (let i = 0; i < n; i++) {
      const dt = req.loops ? (((t[i] - imp.at) % D) + D) % D : t[i] - imp.at;
      if (!(dt >= 0 && dt < S)) continue;
      const u = dt / S;
      const f = raw[i];

      const amount = evalCurve(p.lines.amount, u) * I;
      if (f.lines === null || amount > f.lines.amount) {
        f.lines = { kind: p.lines.kind, center: [imp.center[0], imp.center[1]], amount, phase: p.lines.spinTurns * u, seed: hash32(req.seed, k, Math.floor(i / 2), 0) };
        f.linesOwner = k;
      }
      const smear = (p.smear?.max ?? 0) * evalCurve(p.smear?.amount ?? NO_SMEAR_CURVE, u) * I;
      if (f.smear === null || smear > f.smear.amount) f.smear = { center: [imp.center[0], imp.center[1]], amount: smear };
      const s = p.shake.amplitude * evalCurve(p.shake.amount, u) * I;
      f.shake = [f.shake[0] + s * signed(hash32(req.seed, k, i, 1)), f.shake[1] + s * signed(hash32(req.seed, k, i, 2))];
      f.zoom *= 1 + p.zoom.max * evalCurve(p.zoom.amount, u) * I;
    }

    if (I > 0) {
      const anchor = t.findIndex((x) => x >= imp.at);
      for (const fl of p.flashes) {
        let j = anchor + fl.frame;
        if (req.loops) j %= n;
        else if (j >= n) continue;
        if (raw[j].flash === 'none') {
          raw[j].flash = fl.style;
          raw[j].owner = k;
        }
      }
    }
  });

  const limited = req.intense ? [] : limitFlashes(t, D, raw);
  const frames: FrameParams[] = raw.map((f) => ({
    flash: f.flash,
    impact: f.flash === 'none' ? -1 : f.owner,
    lines: f.lines === null || f.lines.amount === 0 ? { ...NO_LINES, center: [0.5, 0.5] } : f.lines,
    smear: f.smear === null || f.smear.amount === 0 ? { center: [0.5, 0.5], amount: 0 } : f.smear,
    shake: f.shake,
    zoom: f.zoom,
  }));
  return { ok: true, version: 1, frames, limited: limited.map((impact) => ({ impact, reason: 'flashLimit' as const })) };
}

// ---------- flash limit ----------

function violates(onsets: number[], D: number): boolean {
  const all = onsets.flatMap((o) => [o, o + D, o + 2 * D, o + 3 * D]).sort((a, b) => a - b);
  for (let j = 0; j + 3 < all.length; j++) if (all[j + 3] - all[j] < SECOND_US) return true;
  return false;
}

/** Clears flash runs that would break the 3-per-second rule; returns the sorted owners of cleared frames. */
function limitFlashes(t: number[], D: number, raw: Raw[]): number[] {
  const n = raw.length;
  const kept: number[] = [];
  const limited = new Set<number>();
  for (let i = 0; i < n; i++) {
    const style = raw[i].flash;
    if (style === 'none' || style === raw[(i - 1 + n) % n].flash) continue; // not an onset
    const run = [i];
    for (let j = (i + 1) % n; j !== i && raw[j].flash === style; j = (j + 1) % n) run.push(j);
    if (!violates([...kept, t[i]], D)) {
      kept.push(t[i]);
      continue;
    }
    for (const j of run) {
      limited.add(raw[j].owner);
      raw[j].flash = 'none';
    }
  }
  return [...limited].sort((a, b) => a - b);
}
