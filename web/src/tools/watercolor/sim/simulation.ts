// Watercolor's simulation on the GPU: the state of a painting, one step of it, the brushes' dabs, and the picture. The
// passes and their order are those of contract/README.md, "Watercolor". No pass blends; each reads one set of textures
// and writes another.
import type { WaterDab, WaterInk, WaterPaper } from '../../../core/contract';
import acrossSource from './across.frag?raw';
import commonSource from './common.glsl?raw';
import dabSource from './dab.frag?raw';
import fillSource from './fill.frag?raw';
import flowSource from './flow.frag?raw';
import gatesSource from './gates.frag?raw';
import gatherSource from './gather.frag?raw';
import { inkOf, strengthOf } from './ink';
import paintSource from './paint.glsl?raw';
import paperSource from './paper.frag?raw';
import { CREAM, PARAMETERS, scaled } from './parameters';
import reduceSource from './reduce.frag?raw';
import { slopeOf, type CoarseWater, type Trace } from './runs';
import seenSource from './seen.glsl?raw';
import sheetSource from './sheet.frag?raw';
import showSource from './show.frag?raw';
import stepSource from './step.frag?raw';
import toothSource from './tooth.glsl?raw';

export interface Size { width: number; height: number }
export type Mode = 'picture' | 'layer';

/** The state of a painting, kept for undo. */
export interface Snapshot { textures: WebGLTexture[] }
/** A snapshot's numbers, as half floats. */
export type Planes = Uint16Array<ArrayBuffer>[];
/** A painting's state is four textures of four numbers a cell (paint.glsl). */
const PLANES = 4;
/** The graphics memory one snapshot takes, in half floats. */
export const snapshotBytes = ([w, h]: [number, number]) => PLANES * 8 * w * h;
/** What a picture is painted on: the sheet as it lies there, lit, or plain white paper. */
export type Ground = 'sheet' | 'white';

export interface Simulation {
  readonly canvas: HTMLCanvasElement;
  readonly maxSide: number;
  /** Starts a painting on dry, white paper. */
  start(cells: [number, number], scale: number): void;
  /** Dry, white paper again, on the same grid. */
  clear(): void;
  /** The paper and the walls. Paint and water already there stay; only where they may go changes. */
  setPaper(paper: WaterPaper, seed: number, walls: Uint8Array): void;
  /** The lineart, colors times alpha, or none. An opaque one multiplies with the paint. */
  setLine(line: OffscreenCanvas | null, opaque?: boolean): void;
  dab(dabs: WaterDab[]): void;
  /** One step on a board tilted by `tilt` degrees, with what its runs do. */
  step(board: { tilt: readonly [number, number]; drying: boolean }, runs: readonly Trace[]): void;
  /** The water as the coarse cells hold it, asked for now and given by a later call, once the GPU is done; else null. */
  look(): CoarseWater | null;
  /** Whether any water is left on the paper or in it. Waits for the GPU. */
  wet(): boolean;
  /** Asked once a frame: whether the GPU has yet to finish what it was given some frames ago. Giving it more would only make the page lag. */
  behind(): boolean;
  /** False when there is nothing to draw, or the browser gave a smaller canvas than asked. */
  draw(size: Size, options?: { mode?: Mode; ground?: Ground; wetness?: number; runs?: readonly Trace[] }): boolean;
  snapshot(): Snapshot;
  restore(s: Snapshot): void;
  release(s: Snapshot): void;
  /** A snapshot off the graphics card: its textures in the order of paint.glsl, four half floats a cell. Null when the card was reset. */
  pack(s: Snapshot): Promise<Planes | null>;
  /** What `pack` gave, as a snapshot again, on a grid of the same size. */
  unpack(planes: Planes): Snapshot;
  onLost(cb: () => void): void;
  onRestored(cb: () => void): void;
}

/** The dabs one pass takes, as in dab.frag. */
const DABS = 16;
/** How many frames may wait for the GPU. */
const MOST_FRAMES = 2;
/** The runs the shaders take, as in step.frag and show.frag. */
const RUNS = 12;
const WHITE = [1, 1, 1];
const NO_INK: WaterInk = [0, 0, 0, 0, 0, 0, 0];
/** How deep a brush brings the water, for its Water from 0 to 1. */
const depthOf = (water: number) => PARAMETERS.brush.depth.reduce((sum, v, i) => sum + v * water ** i, 0);
/** How much only the tops of the paper are touched: 1 for a nearly dry brush, 0 from a little water up. */
function dryness(water: number): number {
  const [lo, hi] = PARAMETERS.brush.dry;
  const t = Math.min(1, Math.max(0, (hi - water) / (hi - lo)));
  return t * t * (3 - 2 * t);
}
const FULL_SCREEN = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); // one full-screen triangle
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const SOURCES = {
  paper: toothSource + paperSource, sheet: toothSource + sheetSource, gates: gatesSource, dab: paintSource + seenSource + dabSource, reduce: reduceSource,
  across: acrossSource, flow: flowSource, step: paintSource + seenSource + stepSource, gather: paintSource + gatherSource, fill: paintSource + fillSource, show: paintSource + showSource,
};
type ProgramName = keyof typeof SOURCES;
interface Program { program: WebGLProgram; at: (name: string) => WebGLUniformLocation | null }
interface Target { textures: WebGLTexture[]; framebuffer: WebGLFramebuffer; width: number; height: number }
/** Two of a target: one is read while the other is written. */
interface Pair { now: Target; next: Target }
interface Gpu { programs: Record<ProgramName, Program>; empty: WebGLVertexArrayObject; walls: WebGLTexture; line: WebGLTexture; format: number }
/** The sheet's tooth at the size it was last shown. */
interface Tooth { target: Target; paper: WaterPaper; seed: number }
interface Painting { cells: [number, number]; coarse: [number, number]; scale: number; state: Pair; flow: Pair; level: Target; across: Target; gates: Target; paper: Target; gathered: Target; paint: Target; sheet: WaterPaper; seed: number }
/** A reading on its way from the GPU. */
interface Waiting { sync: WebGLSync; buffers: WebGLBuffer[]; size: [number, number] }

export function createSimulation(canvas: HTMLCanvasElement): Simulation | null {
  const context = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true }) as WebGL2RenderingContext | null;
  if (!context) return null;
  const gl = context;
  let gpu = build(gl);
  if (!gpu) return null; // no float targets, or a driver that cannot compile our shaders: as good as no WebGL2

  let painting: Painting | null = null;
  let line: 'none' | 'clear' | 'opaque' = 'none';
  let tooth: Tooth | null = null;
  let waiting: Waiting | null = null;
  let frames: WebGLSync[] = []; // those the GPU has not finished, the oldest first
  const lost: (() => void)[] = [];
  const restored: (() => void)[] = [];
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); // allows the restore
    gpu = null;
    painting = null;
    tooth = null;
    waiting = null;
    frames = [];
    lost.forEach((cb) => cb());
  });
  canvas.addEventListener('webglcontextrestored', () => {
    gpu = build(gl);
    if (gpu) restored.forEach((cb) => cb());
  });

  function run(name: ProgramName, to: Target | null, size: [number, number], inputs: Record<string, WebGLTexture>, set: (at: Program['at']) => void = () => {}) {
    const g = gpu!;
    const p = painting!;
    const { program, at } = g.programs[name];
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.framebuffer : null);
    gl.viewport(0, 0, ...size);
    gl.useProgram(program);
    Object.entries(inputs).forEach(([uniform, texture], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(at(uniform), unit);
    });
    gl.uniform2i(at('u_cells'), ...p.cells);
    gl.uniform2i(at('u_coarse'), ...p.coarse);
    gl.uniform1i(at('u_cell'), PARAMETERS.flow.cell);
    set(at);
    gl.bindVertexArray(g.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const swap = (pair: Pair) => ([pair.now, pair.next] = [pair.next, pair.now]);
  const stateOf = (t: Target) => ({ u_water: t.textures[0], u_carried: t.textures[1], u_settled: t.textures[2], u_body: t.textures[3] });
  /** Paint as the shaders hold it: K and S for blue, then S for red and green, and the grain. */
  const inkK = ([kr, kg, kb, , , sb]: WaterInk) => [kr, kg, kb, sb];
  const inkB = ([, , , sr, sg, , grain]: WaterInk) => [sr, sg, grain];

  /** The uniforms of paper.frag and sheet.frag that make the tooth. */
  function setTooth(at: Program['at'], paper: WaterPaper, seed: number) {
    const { grain, depth, fibre } = PARAMETERS.papers[paper];
    gl.uniform1ui(at('u_seed'), seed);
    gl.uniform1f(at('u_grain'), grain);
    gl.uniform1f(at('u_depth'), depth);
    gl.uniform1f(at('u_fibre'), fibre);
  }
  function setRuns(at: Program['at'], runs: readonly Trace[]) {
    gl.uniform1i(at('u_runs'), runs.length);
    if (!runs.length) return;
    gl.uniform4fv(at('u_head'), runs.flatMap((r) => [...r.to, r.radius, r.leaves]));
    gl.uniform4fv(at('u_from'), runs.flatMap((r) => [...r.from, r.draws, r.feed]));
    gl.uniform4fv(at('u_runK'), runs.flatMap((r) => inkK(r.ink)));
    gl.uniform3fv(at('u_runB'), runs.flatMap((r) => inkB(r.ink)));
  }

  function clear(target: Target) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    target.textures.forEach((_, i) => gl.clearBufferfv(gl.COLOR, i, [0, 0, 0, 0]));
  }

  /** Copies a target's textures into others of the same size, whatever their formats. */
  function copy(from: Target, to: Target) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.framebuffer);
    const all = from.textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i);
    all.forEach((attachment, i) => {
      gl.readBuffer(attachment);
      gl.drawBuffers(all.map((a, k) => (k === i ? a : gl.NONE)));
      gl.blitFramebuffer(0, 0, from.width, from.height, 0, 0, to.width, to.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    });
    gl.drawBuffers(all);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
  }

  const free = (t: Target) => {
    t.textures.forEach((texture) => gl.deleteTexture(texture));
    gl.deleteFramebuffer(t.framebuffer);
  };

  function forgetLook() {
    if (!waiting) return;
    gl.deleteSync(waiting.sync);
    waiting.buffers.forEach((b) => gl.deleteBuffer(b));
    waiting = null;
  }

  /** Whether the GPU has come as far as this, without waiting for it. */
  function passed(sync: WebGLSync) {
    const state = gl.clientWaitSync(sync, 0, 0);
    return state === gl.ALREADY_SIGNALED || state === gl.CONDITION_SATISFIED;
  }

  return {
    canvas,
    maxSide: Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number),

    start(cells, scale) {
      if (!gpu) return;
      if (painting) [painting.state.now, painting.state.next, painting.flow.now, painting.flow.next, painting.level, painting.across, painting.gates, painting.paper, painting.gathered, painting.paint].forEach(free);
      const coarse = cells.map((n) => Math.ceil(n / PARAMETERS.flow.cell)) as [number, number];
      const { format } = gpu;
      const fine = () => createTarget(gl, cells, PLANES, format);
      // Velocities are read between cells, and only half floats can always be filtered.
      const wide = () => createTarget(gl, coarse, 1, gl.RGBA16F, gl.LINEAR);
      painting = {
        cells, coarse, scale, state: { now: fine(), next: fine() }, flow: { now: wide(), next: wide() }, level: wide(), across: wide(), gates: wide(),
        paper: createTarget(gl, cells, 1, format), gathered: createTarget(gl, coarse, 2, gl.RGBA16F), paint: createTarget(gl, cells, 3, gl.RGBA16F, gl.LINEAR), sheet: 'medium', seed: 0,
      };
      [painting.state.now, painting.flow.now].forEach(clear);
      forgetLook();
    },

    clear() {
      if (painting) [painting.state.now, painting.flow.now].forEach(clear);
    },

    setPaper(paper, seed, walls) {
      if (!gpu || !painting) return;
      Object.assign(painting, { sheet: paper, seed });
      const { capacityMin, capacityMax } = PARAMETERS.papers[paper];
      gl.bindTexture(gl.TEXTURE_2D, gpu.walls);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, ...painting.cells, 0, gl.RED, gl.UNSIGNED_BYTE, walls);
      const { scale } = painting;
      run('paper', painting.paper, painting.cells, { u_walls: gpu.walls }, (at) => {
        setTooth(at, paper, seed);
        gl.uniform1f(at('u_scale'), scale);
        gl.uniform2f(at('u_capacity'), capacityMin, capacityMax);
      });
      run('gates', painting.gates, painting.coarse, { u_paper: painting.paper.textures[0] });
    },

    setLine(picture, opaque = false) {
      line = picture ? (opaque ? 'opaque' : 'clear') : 'none';
      if (!gpu || !picture) return;
      gl.bindTexture(gl.TEXTURE_2D, gpu.line);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D); // thin lines stay smooth in a small preview
    },

    dab(dabs) {
      if (!gpu || !painting) return;
      const { state, paper, cells } = painting;
      const b = PARAMETERS.brush;
      for (let from = 0; from < dabs.length; from += DABS) {
        const batch = dabs.slice(from, from + DABS);
        const inks = batch.map((d) => (d.kind === 'brush' ? inkOf(d.mix, strengthOf(d.pigment)) : NO_INK));
        run('dab', state.next, cells, { ...stateOf(state.now), u_paper: paper.textures[0] }, (at) => {
          gl.uniform1i(at('u_count'), batch.length);
          gl.uniform4fv(at('u_place'), batch.flatMap((d) => [...d.at, d.radius * (1 + b.lean[0] * d.lean), d.radius * (1 - b.lean[1] * d.lean)]));
          gl.uniform4fv(at('u_brush'), batch.flatMap((d) => [Math.cos(d.turn), Math.sin(d.turn), d.kind === 'towel' ? 0 : depthOf(d.water), d.kind === 'brush' ? dryness(d.water) : 0]));
          gl.uniform4fv(at('u_inkK'), inks.flatMap(inkK));
          gl.uniform4fv(at('u_inkB'), batch.flatMap((d, i) => [...inkB(inks[i]), d.kind === 'towel' ? -b.towel : b.lift[d.kind === 'water' ? 1 : 0]]));
          gl.uniform4f(at('u_rates'), b.fill, b.feed, b.leave, b.dry[2]);
          gl.uniform1f(at('u_most'), b.most);
          gl.uniform1f(at('u_wets'), b.wets);
        });
        swap(state);
      }
    },

    step({ tilt, drying }, runs) {
      if (!gpu || !painting) return;
      const { state, flow, level, across, gates, paper, cells, coarse, scale } = painting;
      const { flow: f, edge, water: w, capillary: c, pigment: g } = scaled(PARAMETERS, scale);
      const reach = Math.max(0.5, w.edgeReach / f.cell);
      const { sine, down } = slopeOf([...tilt]);
      const dries = drying ? w.dryer : 1;
      run('reduce', level, coarse, { u_water: state.now.textures[0] });
      run('across', across, coarse, { u_level: level.textures[0], u_gates: gates.textures[0] }, (at) => gl.uniform1f(at('u_reach'), reach));
      run('flow', flow.next, coarse, { u_level: across.textures[0], u_flow: flow.now.textures[0], u_gates: gates.textures[0] }, (at) => {
        gl.uniform1f(at('u_reach'), reach);
        gl.uniform1f(at('u_pressure'), f.pressure);
        gl.uniform1f(at('u_tension'), f.tension);
        gl.uniform1f(at('u_viscosity'), f.viscosity);
        gl.uniform1f(at('u_drag'), f.drag);
      });
      swap(flow);
      run('step', state.next, cells, { ...stateOf(state.now), u_paper: paper.textures[0], u_flow: flow.now.textures[0] }, (at) => {
        gl.uniform2f(at('u_pull'), f.gravity * sine * down[0], f.gravity * sine * down[1]);
        gl.uniform1f(at('u_drip'), f.drip);
        gl.uniform1f(at('u_level'), f.level);
        gl.uniform1f(at('u_film'), f.film);
        gl.uniform3f(at('u_hold'), edge.hold, edge.tip, edge.notch);
        gl.uniform1f(at('u_slope'), g.slope);
        gl.uniform1f(at('u_mixing'), g.mixing);
        gl.uniform1f(at('u_evaporation'), dries * w.evaporation);
        gl.uniform1f(at('u_edgeEvaporation'), dries * w.edgeEvaporation);
        gl.uniform1f(at('u_absorption'), c.absorption);
        gl.uniform1f(at('u_swell'), c.swell);
        gl.uniform1f(at('u_capillary'), c.spread);
        gl.uniform1f(at('u_minimum'), c.minimum);
        gl.uniform1f(at('u_threshold'), c.threshold);
        gl.uniform1f(at('u_settle'), g.settle);
        gl.uniform1f(at('u_lift'), g.lift);
        gl.uniform1f(at('u_rim'), g.rim);
        gl.uniform2f(at('u_staining'), ...g.staining);
        gl.uniform2f(at('u_spread'), ...g.spread);
        gl.uniform1f(at('u_trail'), PARAMETERS.runs.film);
        const shown = runs.slice(0, RUNS);
        setRuns(at, shown);
        if (shown.length) gl.uniform2fv(at('u_spring'), shown.flatMap((r) => r.spring));
      });
      swap(state);
    },

    look() {
      if (!gpu || !painting) return null;
      const { state, level, gathered, coarse } = painting;
      if (waiting) {
        if (!passed(waiting.sync)) return null;
        const [l, k, b] = waiting.buffers.map((buffer) => {
          const texels = new Float32Array(4 * coarse[0] * coarse[1]);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
          gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, texels);
          return texels;
        });
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        const { size } = waiting;
        forgetLook();
        return { size, level: l, k, b };
      }
      run('reduce', level, coarse, { u_water: state.now.textures[0] });
      run('gather', gathered, coarse, stateOf(state.now));
      const buffers = [[level, 0], [gathered, 0], [gathered, 1]].map(([target, i]) => {
        const buffer = gl.createBuffer()!;
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
        gl.bufferData(gl.PIXEL_PACK_BUFFER, 16 * coarse[0] * coarse[1], gl.STREAM_READ);
        gl.bindFramebuffer(gl.FRAMEBUFFER, (target as Target).framebuffer);
        gl.readBuffer(gl.COLOR_ATTACHMENT0 + (i as number));
        gl.readPixels(0, 0, ...coarse, gl.RGBA, gl.FLOAT, 0);
        gl.readBuffer(gl.COLOR_ATTACHMENT0);
        return buffer;
      });
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      waiting = { sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!, buffers, size: coarse };
      gl.flush();
      return null;
    },

    wet() {
      if (!gpu || !painting) return false;
      const { state, level, coarse } = painting;
      run('reduce', level, coarse, { u_water: state.now.textures[0] });
      const texels = new Float32Array(4 * coarse[0] * coarse[1]);
      gl.readPixels(0, 0, ...coarse, gl.RGBA, gl.FLOAT, texels);
      return texels.some((v, i) => i % 4 === 1 && v > 0);
    },

    behind() {
      if (!gpu) return false;
      while (frames.length && passed(frames[0])) gl.deleteSync(frames.shift()!);
      if (frames.length >= MOST_FRAMES) return true;
      frames.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!);
      return false;
    },

    draw({ width, height }, { mode = 'picture', ground = 'sheet', wetness = 0, runs = [] } = {}) {
      if (!gpu || !painting) return false;
      const { state, paper, paint, cells, scale, sheet, seed } = painting;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      if (!tooth || tooth.target.width !== width || tooth.target.height !== height || tooth.paper !== sheet || tooth.seed !== seed) {
        if (tooth) free(tooth.target);
        tooth = { target: createTarget(gl, [width, height], 1, gl.R16F), paper: sheet, seed };
        run('sheet', tooth.target, [width, height], {}, (at) => {
          setTooth(at, sheet, seed);
          gl.uniform2f(at('u_size'), width, height);
          gl.uniform2f(at('u_sheet'), cells[0] / scale, cells[1] / scale);
        });
      }
      const { relief } = PARAMETERS.papers[sheet];
      run('fill', paint, cells, { ...stateOf(state.now), u_paper: paper.textures[0] });
      run('show', null, [width, height], { u_k: paint.textures[0], u_s: paint.textures[1], u_wet: paint.textures[2], u_height: tooth.target.textures[0], u_line: gpu.line }, (at) => {
        gl.uniform1i(at('u_hasLine'), { none: 0, clear: 1, opaque: 2 }[line]);
        gl.uniform2f(at('u_size'), width, height);
        gl.uniform1i(at('u_mode'), mode === 'layer' ? 1 : 0);
        gl.uniform1f(at('u_wetness'), wetness);
        gl.uniform3fv(at('u_ground'), ground === 'white' ? WHITE : CREAM);
        // A bump's light follows from how steep it is on the sheet, whatever the size of the picture.
        gl.uniform1f(at('u_relief'), ground === 'white' ? 0 : relief * scale);
        setRuns(at, runs.slice(0, RUNS));
      });
      return gl.drawingBufferWidth === width && gl.drawingBufferHeight === height;
    },

    snapshot() {
      const { cells, state } = painting!;
      const kept = createTarget(gl, cells, PLANES, gl.RGBA16F);
      copy(state.now, kept);
      gl.deleteFramebuffer(kept.framebuffer);
      return { textures: kept.textures };
    },

    restore(s) {
      if (!painting) return;
      const from = attach(gl, s.textures, painting.cells);
      copy(from, painting.state.now);
      gl.deleteFramebuffer(from.framebuffer);
      clear(painting.flow.now); // the water starts from rest
    },

    release(s) {
      s.textures.forEach((texture) => gl.deleteTexture(texture));
    },

    async pack(kept) {
      if (!gpu || !painting) return null;
      const { cells } = painting;
      const from = attach(gl, kept.textures, cells);
      // Most cards hand out half floats as they are; the others only as full ones.
      const half = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) === gl.RGBA && gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.HALF_FLOAT;
      const length = 4 * cells[0] * cells[1];
      const buffers = kept.textures.map((_, i) => {
        const buffer = gl.createBuffer()!;
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
        gl.bufferData(gl.PIXEL_PACK_BUFFER, length * (half ? 2 : 4), gl.STREAM_READ);
        gl.readBuffer(gl.COLOR_ATTACHMENT0 + i);
        gl.readPixels(0, 0, ...cells, gl.RGBA, half ? gl.HALF_FLOAT : gl.FLOAT, 0);
        return buffer;
      });
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteFramebuffer(from.framebuffer);
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
      gl.flush();
      const card = gpu;
      while (gpu === card && !passed(sync)) await new Promise((ok) => setTimeout(ok, 4));
      if (gpu !== card) return null;
      gl.deleteSync(sync);
      const planes = buffers.map((buffer) => {
        const numbers = half ? new Uint16Array(length) : new Float32Array(length);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, numbers);
        gl.deleteBuffer(buffer);
        return numbers instanceof Uint16Array ? numbers : halves(numbers);
      });
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      return planes;
    },

    unpack(planes) {
      const { cells } = painting!;
      return {
        textures: planes.map((numbers) => {
          const texture = createTexture(gl, gl.NEAREST);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, ...cells, 0, gl.RGBA, gl.HALF_FLOAT, numbers);
          return texture;
        }),
      };
    },

    onLost: (cb) => void lost.push(cb),
    onRestored: (cb) => void restored.push(cb),
  };
}

/** Full floats as half ones. The paint's numbers are never below 0, and far from too large. */
function halves(numbers: Float32Array<ArrayBuffer>): Uint16Array<ArrayBuffer> {
  const bits = new Uint32Array(numbers.buffer);
  return Uint16Array.from(bits, (v, i) => (numbers[i] < 2 ** -14 ? Math.round(Math.max(0, numbers[i]) * 2 ** 24) : ((v - 0x38000000 + 0x1000) >> 13) & 0x7fff));
}

function attach(gl: WebGL2RenderingContext, textures: WebGLTexture[], [width, height]: [number, number]): Target {
  const framebuffer = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  textures.forEach((texture, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0));
  gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  return { textures, framebuffer, width, height };
}

function createTexture(gl: WebGL2RenderingContext, filter: number, smaller = filter): WebGLTexture {
  const texture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, smaller);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

function createTarget(gl: WebGL2RenderingContext, size: [number, number], count: number, format: number, filter: number = gl.NEAREST): Target {
  const textures = Array.from({ length: count }, () => {
    const texture = createTexture(gl, filter);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, ...size);
    return texture;
  });
  return attach(gl, textures, size);
}

function build(gl: WebGL2RenderingContext): Gpu | null {
  // Full floats where they can be drawn to; some iPhones only have half ones, whose steps are coarser.
  const full = gl.getExtension('EXT_color_buffer_float');
  if (!full && !gl.getExtension('EXT_color_buffer_half_float')) return null;
  const format = full ? gl.RGBA32F : gl.RGBA16F;
  const programs = {} as Record<ProgramName, Program>;
  for (const [name, source] of Object.entries(SOURCES)) {
    const program = link(gl, FULL_SCREEN, commonSource + source);
    if (!program) return null;
    const places = new Map<string, WebGLUniformLocation | null>();
    programs[name as ProgramName] = {
      program,
      at: (uniform) => {
        if (!places.has(uniform)) places.set(uniform, gl.getUniformLocation(program, uniform));
        return places.get(uniform)!;
      },
    };
  }
  return { programs, empty: gl.createVertexArray()!, walls: createTexture(gl, gl.NEAREST), line: createTexture(gl, gl.LINEAR, gl.LINEAR_MIPMAP_LINEAR), format };
}

function link(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram | null {
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      console.error(gl.getShaderInfoLog(shader));
      return null;
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    console.error(gl.getProgramInfoLog(program));
    return null;
  }
  return program;
}
