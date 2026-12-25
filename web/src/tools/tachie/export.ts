// Living Tachie's files: one for each expression at rest and one talking, all of one size, so that switching between
// them in a room does not make the character jump. fit.ts picks how they are written.
import type { TachieClient, TachieFrame } from '../../core/contract';
import { exportAnimated, ownWriter, type LoadWriter } from '../../core/export/animated';
import type { ExportResult } from '../../core/export/mp4';
import { exportWebp } from '../../core/export/webp';
import { drawingsOf, type Expression } from './drawings';
import { LIMITS, expected, fit, outputSize, rungs, type Cost, type Format, type Rung } from './fit';
import { frameOf, poseOf, guessShoulders, type Pose } from './motion';
import { tachieRequest, type TachieProject } from './project';
import { createRenderer, type TachieRenderer, type View } from './renderer';

/** Everything the files depend on. */
export interface Cast {
  project: TachieProject;
  expressions: Expression[];
  sway: boolean;
  /** What the talking files are called. */
  talking: string;
}

export interface Wanted { name: string; expression: Expression; talks: boolean }

/** The files to make. The first expression's talking file has the plain name, the others' names say whose it is. */
export function wantedFiles({ expressions, talking }: Pick<Cast, 'expressions' | 'talking'>): Wanted[] {
  return expressions.flatMap((expression, i) => [
    { name: expression.name, expression, talks: false },
    ...(expression.variants.open || expression.variants.halfOpen ? [{ name: i === 0 ? talking : `${expression.name}_${talking}`, expression, talks: true }] : []),
  ]);
}

/** A file name that every system takes; two files that would get one name are told apart by a number. */
export function fileNames(wanted: { name: string }[], ending: string): string[] {
  const used = new Set<string>();
  return wanted.map(({ name }) => {
    const plain = name.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim() || 'tachie';
    let unique = plain;
    for (let n = 2; used.has(unique.toLowerCase()); n++) unique = `${plain}${n}`;
    used.add(unique.toLowerCase());
    return `${unique}.${ending}`;
  });
}

/** The landmarks of the first expression; the others share its canvas and move the same way. */
export function castPose({ project, expressions: [first] }: Cast): { pose: Pose; shoulders: number } {
  const eyes = first.variants.closed?.parts ?? [];
  const line = eyes.length ? eyes.reduce((sum, p) => sum + p.line, 0) / eyes.length : null;
  const shoulders = project.shoulders ?? guessShoulders(first.bounds, line);
  return { pose: poseOf(first.bounds, shoulders), shoulders };
}

/** Where to look, for a picture of a height: null for the drawing's own size. */
export function viewOf(cast: Cast, height: number | null): { view: View; width: number; height: number } {
  const { project, expressions: [first], sway } = cast;
  const { pose } = castPose(cast);
  const frame = frameOf(first.bounds, first.size, pose, { ...project, wave: sway ? project.wave : 0 }, project.wholeCanvas);
  const out = outputSize(frame, height ?? Math.max(12, Math.floor(frame.height / 12) * 12));
  return { view: { pose, wave: sway ? project.wave : 0, frame: out.frame }, width: out.width, height: out.height };
}

/** The frames of a file, remembered until something about them changes. */
export function createMotions(client: TachieClient) {
  const known = new Map<string, Promise<TachieFrame[]>>();
  return ({ project, sway }: Cast, expression: Expression, talks: boolean, hold: number): Promise<TachieFrame[]> => {
    const { closed, halfClosed, open, halfOpen } = expression.variants;
    const request = tachieRequest(project, talks, hold, { closed: !!(closed ?? halfClosed), open: !!(open ?? halfOpen), sway });
    const key = JSON.stringify(request);
    let frames = known.get(key);
    if (!frames) {
      frames = client.tachieMotion(request).then((r) => {
        if (!r.ok) throw new Error(r.error.message);
        return r.frames;
      });
      if (known.size > 60) known.clear();
      known.set(key, frames);
    }
    return frames;
  };
}
export type Motions = ReturnType<typeof createMotions>;

const sameBody = (a: TachieFrame, b: TachieFrame) => a.breath === b.breath && a.head === b.head && a.lean === b.lean && a.wave === b.wave;

export function countFrames(frames: TachieFrame[]): { poses: number; details: number } {
  const poses = frames.filter((f, i) => i > 0 && !sameBody(f, frames[i - 1])).length;
  return { poses, details: frames.length - 1 - poses };
}

/** A canvas and a writer to make one file with; several make several at once. */
export interface Stage { canvas: OffscreenCanvas; renderer: TachieRenderer; load: LoadWriter }

const writers: LoadWriter[] = []; // kept, as each is a worker with the module loaded

/** Up to `count` stages; fewer, or none, when the browser gives no more WebGL contexts. */
export function openStages(count: number, weights: Parameters<TachieRenderer['setWeights']>[0]): Stage[] {
  const stages: Stage[] = [];
  while (stages.length < count) {
    const canvas = new OffscreenCanvas(2, 2);
    const renderer = createRenderer(canvas);
    if (!renderer) break;
    renderer.setWeights(weights);
    stages.push({ canvas, renderer, load: (writers[stages.length] ??= ownWriter()) });
  }
  return stages;
}

export interface Plan { rung: Rung; bytes: number; width: number }
export interface Made { files: { name: string; data: Blob }[]; rung: Rung; width: number; largest: number; fits: boolean }

type Write = (frames: TachieFrame[], durationUs: number, onProgress?: (done: number, total: number, bytes?: number) => void, signal?: AbortSignal) => Promise<ExportResult>;

function writer({ canvas, renderer, load }: Stage, cast: Cast, expression: Expression, rung: Rung, format: Format): Write {
  const { view, width, height } = viewOf(cast, rung.height);
  const drawings = drawingsOf(expression);
  return (frames, durationUs, onProgress, signal) => {
    const draw = async (i: number) => renderer.draw(drawings, frames[i], view, width, height);
    void draw(0); // gives the canvas its size, which the writers read first
    const common = { canvas, frameCount: frames.length, frameTimes: frames.map((f) => f.timeUs), durationUs, draw, onProgress, signal };
    return format === 'webp'
      ? exportWebp({ ...common, quality: rung.quality })
      : exportAnimated({ ...common, drawAny: draw, format: 'apng', scale: 1, colors: rung.colors, dither: false, small: true }, load);
  };
}

/** Remembers what a frame costs at a look, for as long as the drawings and the framing stay. */
export function createCosts(stage: Stage, motions: Motions) {
  const known = new Map<string, Promise<Cost>>();
  return (cast: Cast, rung: Rung, format: Format): Promise<Cost> => {
    const { project, expressions: [first], sway } = cast;
    const key = JSON.stringify([format, rung.height, rung.colors, rung.quality, project.breath, project.lean, sway && project.wave, project.shoulders, project.wholeCanvas, first.id, Object.keys(first.variants), sway]);
    let cost = known.get(key);
    if (!cost) {
      cost = measure(cast, rung, format);
      cost.catch(() => known.delete(key));
      if (known.size > 60) known.clear();
      known.set(key, cost);
    }
    return cost;
  };

  async function measure(cast: Cast, rung: Rung, format: Format): Promise<Cost> {
    const frames = await motions(cast, cast.expressions[0], false, rung.hold);
    const bodies = frames.filter((f, i) => i > 0 && !sameBody(f, frames[i - 1]));
    const some = [0.2, 0.5, 0.8].map((share) => bodies[Math.floor(share * bodies.length)]).filter((f, i, all) => f && all.indexOf(f) === i);
    const chosen = [frames[0], { ...frames[0], eyes: 'half' as const, mouth: 'half' as const }, ...some].map((f, i) => ({ ...f, timeUs: i * 100_000 }));
    const sizes: number[] = [];
    const made = await writer(stage, cast, cast.expressions[0], rung, format)(chosen, chosen.length * 100_000, (_, __, bytes = 0) => sizes.push(bytes));
    if (!made.ok) throw new Error(made.reason);
    const last = sizes.length - 1;
    return { first: sizes[0], detail: sizes[1] - sizes[0], pose: some.length ? (sizes[last] - sizes[1]) / some.length : 0 };
  }
}
export type Costs = ReturnType<typeof createCosts>;

const stepsFor = (cast: Cast, format: Format) => {
  const { width, height } = viewOf(cast, null);
  return rungs(format, cast.project.target, { width, height }, height);
};

async function largestExpected(cast: Cast, motions: Motions, costs: Costs, rung: Rung, format: Format): Promise<number> {
  const cost = await costs(cast, rung, format);
  const sizes = await Promise.all(wantedFiles(cast).map(async (w) => expected(cost, countFrames(await motions(cast, w.expression, w.talks, rung.hold)))));
  return Math.max(...sizes);
}

/** What the files will be like, without writing them. */
export async function planFiles(cast: Cast, motions: Motions, costs: Costs, format: Format, stale: () => boolean): Promise<Plan | null> {
  const limit = LIMITS[cast.project.target].bytes;
  const steps = stepsFor(cast, format);
  for (const [i, rung] of steps.entries()) {
    const bytes = await largestExpected(cast, motions, costs, rung, format);
    if (stale()) return null;
    if (bytes <= limit || i === steps.length - 1) return { rung, bytes, width: viewOf(cast, rung.height).width };
  }
  return null;
}

/**
 * Writes the files, as many at once as there are stages; null when stopped. `onProgress` counts frames, starting over
 * when a try came out too large.
 */
export async function makeFiles(stages: Stage[], cast: Cast, motions: Motions, costs: Costs, format: Format, onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<Made | null> {
  const wanted = wantedFiles(cast);
  const names = fileNames(wanted, format === 'webp' ? 'webp' : 'png');
  const limit = LIMITS[cast.project.target].bytes;
  const steps = stepsFor(cast, format);
  const made = await fit(
    steps,
    limit,
    (rung) => (signal.aborted ? Promise.resolve(0) : largestExpected(cast, motions, costs, rung, format)),
    async (rung) => {
      if (signal.aborted) return null;
      const frames = await Promise.all(wanted.map((w) => motions(cast, w.expression, w.talks, rung.hold)));
      const total = frames.reduce((sum, f) => sum + f.length, 0);
      const done = wanted.map(() => 0);
      const files: { name: string; data: Blob }[] = [];
      // One file over the limit ends the try, unless there is nothing plainer to fall back to.
      const tooLarge = new AbortController();
      const strict = rung !== steps.at(-1);
      const either = AbortSignal.any([signal, tooLarge.signal]);
      const step = (i: number, n: number, bytes: number) => {
        done[i] = n;
        if (strict && bytes > limit) tooLarge.abort();
        onProgress(done.reduce((sum, d) => sum + d, 0), total);
      };
      onProgress(0, total);
      let next = 0;
      await Promise.all(
        stages.map(async (stage) => {
          while (next < wanted.length && !either.aborted) {
            const i = next++;
            const result = await writer(stage, cast, wanted[i].expression, rung, format)(frames[i], Math.round(cast.project.length * 1e6), (n, _, bytes = 0) => step(i, n, bytes), either);
            if (either.aborted) return;
            if (!result.ok) throw new Error(result.detail ?? result.reason);
            files[i] = { name: names[i], data: result.blob };
          }
        }),
      );
      if (signal.aborted) return null;
      return { files, largest: tooLarge.signal.aborted ? Infinity : Math.max(...files.map((f) => f.data.size)) };
    },
  );
  return made && { ...made, width: viewOf(cast, made.rung.height).width };
}
