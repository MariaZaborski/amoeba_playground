// TODO(hs-port): replaced by the Haskell core module; delete after the swap.
// A TypeScript copy of the timeline described in contract/README.md (Contract v1).
// The golden files in contract/examples, written by the Haskell side, keep the two in step.
import type {
  Curve,
  ErrorCode,
  FlashStyle,
  FrameParams,
  Hold,
  Impact,
  LinesParams,
  LinkResult,
  LinkTiming,
  Preset,
  ShakeSettings,
  SmearParams,
  TimelineRequest,
  TimelineResult,
} from '../contract';
import { hash32, signed } from '../hash';

const MAX_FRAMES = 4000;
const MAX_DURATION_US = 61_000_000;
const MAX_IMPACTS = 64;
const MAX_SEED = 4294967295;
const MAX_HOLDS = 3;
const DEFAULT_SHAKE: ShakeSettings = { strength: 1, length: 1, axis: 'both', rate: 1 };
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

const isHoldShape = (h: unknown): h is Hold => isObject(h) && isInt(h.at) && isInt(h.durationUs);
const isImpactShape = (i: unknown): i is Impact =>
  isObject(i) &&
  isInt(i.at) &&
  typeof i.preset === 'string' &&
  isObject(i.sliders) &&
  isNum(i.sliders.intensity) &&
  isNum(i.sliders.length) &&
  Array.isArray(i.center) &&
  i.center.every(isNum) &&
  (i.shake === undefined ||
    (isObject(i.shake) && isNum(i.shake.strength) && isNum(i.shake.length) && typeof i.shake.axis === 'string' && isInt(i.shake.rate)));

function hasContractShape(v: unknown): v is TimelineRequest {
  if (!isObject(v)) return false;
  const { version, frameTimes, duration, loops, seed, intense, impacts } = v;
  if (!isInt(version) || !isInt(duration) || !isInt(seed)) return false;
  if (typeof loops !== 'boolean' || typeof intense !== 'boolean') return false;
  if (!Array.isArray(frameTimes) || !frameTimes.every(isInt)) return false;
  if (!Array.isArray(impacts)) return false;
  const holds = v.holds;
  if (holds !== undefined && !(Array.isArray(holds) && holds.every(isHoldShape))) return false;
  return impacts.every(isImpactShape);
}

function badValue(path: string, message: string): never {
  throw new ContractFailure('badValue', path, message);
}

function validate(presets: Preset[], v: unknown): TimelineRequest {
  if (!hasContractShape(v)) throw new ContractFailure('badJson', '', 'request is not a Contract v1 object');
  if (v.version !== 1) throw new ContractFailure('badVersion', 'version', 'expected version 1');

  const last = checkFrameTimes(v.frameTimes);
  if (v.duration <= last || v.duration > MAX_DURATION_US) badValue('duration', 'duration must exceed the last frame time and be at most 61 s');
  if (v.seed < 0 || v.seed > MAX_SEED) badValue('seed', 'seed must fit in 32 bits');
  checkImpacts(presets, v.impacts, last);
  const holds = v.holds ?? [];
  if (v.loops && holds.length > 0) badValue('holds', 'holds are for clips, not loops');
  const times = new Set(v.frameTimes);
  checkHolds(holds, (at) => times.has(at), 'a hold starts on a frame time, after the hold before it');
  return v;
}

/** Checks the frame times and returns the last one. */
function checkFrameTimes(t: number[]): number {
  if (t.length < 1 || t.length > MAX_FRAMES) badValue('frameTimes', `expected 1 to ${MAX_FRAMES} frame times`);
  if (t[0] !== 0) badValue('frameTimes[0]', 'the first frame time must be 0');
  for (let i = 1; i < t.length; i++) if (t[i] <= t[i - 1]) badValue(`frameTimes[${i}]`, 'frame times must increase');
  return t[t.length - 1];
}

function checkImpacts(presets: Preset[], impacts: Impact[], last: number): void {
  if (impacts.length > MAX_IMPACTS) badValue('impacts', `at most ${MAX_IMPACTS} impacts`);
  impacts.forEach((imp, k) => {
    const p = `impacts[${k}]`;
    if (imp.at < 0 || imp.at > last) badValue(`${p}.at`, 'impact must fall within the frames');
    if (!presets.some((pr) => pr.id === imp.preset)) throw new ContractFailure('unknownPreset', `${p}.preset`, `no preset "${imp.preset}"`);
    const inUnit = (x: number) => x >= 0 && x <= 1;
    if (!inUnit(imp.sliders.intensity)) badValue(`${p}.sliders.intensity`, 'expected 0 to 1');
    if (!inUnit(imp.sliders.length)) badValue(`${p}.sliders.length`, 'expected 0 to 1');
    if (imp.center.length !== 2 || !imp.center.every(inUnit)) badValue(`${p}.center`, 'expected two numbers from 0 to 1');
    const s = imp.shake;
    if (s) {
      if (!(s.strength >= 0 && s.strength <= 2)) badValue(`${p}.shake.strength`, 'expected 0 to 2');
      if (!inUnit(s.length)) badValue(`${p}.shake.length`, 'expected 0 to 1');
      if (!['both', 'x', 'y'].includes(s.axis)) badValue(`${p}.shake.axis`, 'expected "both", "x" or "y"');
      if (!(s.rate >= 1 && s.rate <= 4)) badValue(`${p}.shake.rate`, 'expected 1 to 4');
    }
  });
}

/** At most MAX_HOLDS, each starting where `allowed` says, in order, lasting 1 to 1000000 us. */
function checkHolds(holds: Hold[], allowed: (at: number) => boolean, atMessage: string): void {
  if (holds.length > MAX_HOLDS) badValue('holds', `at most ${MAX_HOLDS} holds`);
  holds.forEach((h, k) => {
    if (!allowed(h.at) || (k > 0 && h.at <= holds[k - 1].at)) badValue(`holds[${k}].at`, atMessage);
    if (h.durationUs < 1 || h.durationUs > 1_000_000) badValue(`holds[${k}].durationUs`, 'expected 1 to 1000000');
  });
}

// ---------- preset links ----------

/** Reads a preset link's timeline part and fits it to `timing`, as Amoeba.Link does (contract/README.md, "Preset links"). */
export function readLinkStandin(presets: Preset[], timing: LinkTiming, linkJson: string): LinkResult {
  try {
    return fitLink(checkTiming(timing), checkLink(presets, linkJson));
  } catch (e) {
    if (e instanceof ContractFailure) return { ok: false, error: { code: e.code, path: e.path, message: e.message } };
    throw e;
  }
}

function checkTiming(timing: LinkTiming): LinkTiming {
  try {
    const last = checkFrameTimes(timing.frameTimes);
    if (timing.duration <= last || timing.duration > MAX_DURATION_US) badValue('duration', 'duration must exceed the last frame time and be at most 61 s');
    return timing;
  } catch (e) {
    if (e instanceof ContractFailure) throw new ContractFailure(e.code, e.path ? `timing.${e.path}` : 'timing', e.message);
    throw e;
  }
}

interface Link { intense: boolean; impacts: Impact[]; holds: Hold[] }

function checkLink(presets: Preset[], text: string): Link {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new ContractFailure('badJson', '', 'a link is JSON');
  }
  if (!isObject(v) || !isInt(v.version)) throw new ContractFailure('badJson', '', 'a link has a version');
  if (v.version !== 1) throw new ContractFailure('badVersion', 'version', 'this link was made by a different version of the tool');
  const { intense, impacts, holds } = v;
  if (typeof intense !== 'boolean' || !Array.isArray(impacts) || !impacts.every(isImpactShape)) throw new ContractFailure('badJson', '', 'not a v1 link');
  if (holds !== undefined && !(Array.isArray(holds) && holds.every(isHoldShape))) throw new ContractFailure('badJson', '', 'not a v1 link');
  checkImpacts(presets, impacts, MAX_DURATION_US);
  checkHolds(holds ?? [], (at) => at >= 0 && at <= MAX_DURATION_US, 'a hold starts within 61 s, after the hold before it');
  return { intense, impacts, holds: holds ?? [] };
}

function fitLink(timing: LinkTiming, link: Link): LinkResult {
  const last = timing.frameTimes[timing.frameTimes.length - 1];
  const keptImpacts = link.impacts.flatMap((imp, k) => (imp.at <= last ? [k] : []));
  const holds: Hold[] = [];
  const droppedHolds: number[] = [];
  link.holds.forEach((h, k) => {
    const at = timing.loops ? undefined : timing.frameTimes.find((t) => t >= h.at);
    const previous = holds[holds.length - 1];
    if (at === undefined || (previous && previous.at >= at)) droppedHolds.push(k);
    else holds.push({ at, durationUs: h.durationUs });
  });
  return {
    ok: true,
    version: 1,
    intense: link.intense,
    impacts: keptImpacts.map((k) => {
      const imp = link.impacts[k];
      return {
        at: imp.at,
        preset: imp.preset,
        sliders: { intensity: imp.sliders.intensity, length: imp.sliders.length },
        center: [imp.center[0], imp.center[1]],
        shake: { ...(imp.shake ?? DEFAULT_SHAKE) },
      };
    }),
    keptImpacts,
    holds,
    droppedHolds,
  };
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

const NO_LINES: LinesParams = { kind: 'none', center: [0.5, 0.5], amount: 0, phase: 0, seed: 0, travel: 0, steadySeed: 0 };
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

/** Time added by each hold, keyed by its frame time: whole repeats of that frame's own length. */
function holdsAdded(req: TimelineRequest): Map<number, number> {
  const t = req.frameTimes;
  const added = new Map<number, number>();
  for (const h of req.holds ?? []) {
    const i = t.indexOf(h.at);
    const d = (i + 1 < t.length ? t[i + 1] : req.duration) - t[i];
    if (d > 0) added.set(h.at, Math.max(1, Math.floor((h.durationUs + Math.floor(d / 2)) / d)) * d);
  }
  return added;
}

/** The output frames (holds included) as time and source index, and the output duration (contract README). */
export function outputFrames(req: TimelineRequest): { times: number[]; sources: number[]; duration: number } {
  const t = req.frameTimes;
  const added = holdsAdded(req);
  const times: number[] = [];
  const sources: number[] = [];
  let shift = 0;
  t.forEach((time, i) => {
    const d = (i + 1 < t.length ? t[i + 1] : req.duration) - time;
    const extra = added.get(time) ?? 0;
    const repeats = d > 0 ? Math.floor(extra / d) : 0;
    for (let j = 0; j <= repeats; j++) {
      times.push(time + shift + j * d);
      sources.push(i);
    }
    shift += extra;
  });
  let total = 0;
  for (const v of added.values()) total += v;
  return { times, sources, duration: req.duration + total };
}

function evaluate(presets: Preset[], source: TimelineRequest): TimelineResult {
  // Evaluation runs on the output frames: holds lengthen the timeline and move later impacts.
  const out = outputFrames(source);
  const added = holdsAdded(source);
  const shiftBefore = (at: number) => [...added].reduce((sum, [h, v]) => (h < at ? sum + v : sum), 0);
  const req: TimelineRequest = {
    ...source,
    frameTimes: out.times,
    duration: out.duration,
    impacts: source.impacts.map((imp) => ({ ...imp, at: imp.at + shiftBefore(imp.at) })),
    holds: [],
  };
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
        f.lines = {
          kind: p.lines.kind,
          center: [imp.center[0], imp.center[1]],
          amount,
          phase: p.lines.spinTurns * u,
          seed: hash32(req.seed, k, Math.floor(i / 2), 0),
          travel: (p.lines.travel ?? 0) * u,
          steadySeed: hash32(req.seed, k, 0, 3),
        };
        f.linesOwner = k;
      }
      const smear = (p.smear?.max ?? 0) * evalCurve(p.smear?.amount ?? NO_SMEAR_CURVE, u) * I;
      if (f.smear === null || smear > f.smear.amount) f.smear = { center: [imp.center[0], imp.center[1]], amount: smear };
      const sh = imp.shake ?? DEFAULT_SHAKE;
      if (sh.length > 0 && u / sh.length < 1) {
        const s = p.shake.amplitude * sh.strength * evalCurve(p.shake.amount, u / sh.length) * I;
        const at = Math.floor(i / sh.rate);
        const dx = sh.axis === 'y' ? 0 : s * signed(hash32(req.seed, k, at, 1));
        const dy = sh.axis === 'x' ? 0 : s * signed(hash32(req.seed, k, at, 2));
        f.shake = [f.shake[0] + dx, f.shake[1] + dy];
      }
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
  const frames: FrameParams[] = raw.map((f, i) => ({
    flash: f.flash,
    impact: f.flash === 'none' ? -1 : f.owner,
    lines: f.lines === null || f.lines.amount === 0 ? { ...NO_LINES, center: [0.5, 0.5] } : f.lines,
    smear: f.smear === null || f.smear.amount === 0 ? { center: [0.5, 0.5], amount: 0 } : f.smear,
    shake: f.shake,
    zoom: f.zoom,
    source: out.sources[i],
    timeUs: t[i],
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
