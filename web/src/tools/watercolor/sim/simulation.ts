// Watercolor's simulation on the GPU: the state of a painting, one step of it, the brushes' dabs, and the picture. The
// passes and their order are those of contract/README.md, "Watercolor". No pass blends; each reads one set of textures
// and writes another.
import type { PigmentKey, StrokeEvent, WaterPaper } from '../../../core/contract';
import acrossSource from './across.frag?raw';
import commonSource from './common.glsl?raw';
import dabSource from './dab.frag?raw';
import fillSource from './fill.frag?raw';
import flowSource from './flow.frag?raw';
import gatesSource from './gates.frag?raw';
import paperSource from './paper.frag?raw';
import { PARAMETERS, pigmentOf, scaled } from './parameters';
import reduceSource from './reduce.frag?raw';
import showSource from './show.frag?raw';
import stepSource from './step.frag?raw';

export interface Size { width: number; height: number }
export type Mode = 'picture' | 'layer';

/** The state of a painting, kept for undo. */
export interface Snapshot { textures: WebGLTexture[] }
/** The graphics memory one snapshot takes: three textures of four half floats a cell. */
export const snapshotBytes = ([w, h]: [number, number]) => 3 * 8 * w * h;

export interface Simulation {
  readonly canvas: HTMLCanvasElement;
  readonly maxSide: number;
  /** Starts a painting on dry, white paper. */
  start(cells: [number, number], scale: number): void;
  /** Dry, white paper again, on the same grid. */
  clear(): void;
  /** The paper and the walls. Paint and water already there stay; only where they may go changes. */
  setPaper(paper: WaterPaper, seed: number, walls: Uint8Array): void;
  setPalette(palette: PigmentKey[]): void;
  /** The lineart, colors times alpha. An opaque one multiplies with the paint. */
  setLine(line: OffscreenCanvas, opaque: boolean): void;
  dab(events: StrokeEvent[]): void;
  step(count: number): void;
  /** Whether any water is left on the paper or in it. Waits for the GPU. */
  wet(): boolean;
  /** False when there is nothing to draw, or the browser gave a smaller canvas than asked. */
  draw(size: Size, options?: { mode?: Mode; wetness?: number }): boolean;
  snapshot(): Snapshot;
  restore(s: Snapshot): void;
  release(s: Snapshot): void;
  /** The state's textures, for checking: water, carried, settled. */
  read(): { water: Float32Array; carried: Float32Array; settled: Float32Array };
  onLost(cb: () => void): void;
  onRestored(cb: () => void): void;
}

/** The dabs one pass takes, as in dab.frag. */
const DABS = 16;
const FULL_SCREEN = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); // one full-screen triangle
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const SOURCES = { paper: paperSource, gates: gatesSource, dab: dabSource, reduce: reduceSource, across: acrossSource, flow: flowSource, step: stepSource, fill: fillSource, show: showSource };
type ProgramName = keyof typeof SOURCES;
interface Program { program: WebGLProgram; at: (name: string) => WebGLUniformLocation | null }
interface Target { textures: WebGLTexture[]; framebuffer: WebGLFramebuffer; width: number; height: number }
/** Two of a target: one is read while the other is written. */
interface Pair { now: Target; next: Target }
interface Gpu { programs: Record<ProgramName, Program>; empty: WebGLVertexArrayObject; walls: WebGLTexture; line: WebGLTexture; format: number }
interface Painting { cells: [number, number]; coarse: [number, number]; scale: number; state: Pair; flow: Pair; level: Target; across: Target; gates: Target; paper: Target; paint: Target }

export function createSimulation(canvas: HTMLCanvasElement): Simulation | null {
  const context = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true }) as WebGL2RenderingContext | null;
  if (!context) return null;
  const gl = context;
  let gpu = build(gl);
  if (!gpu) return null; // no float targets, or a driver that cannot compile our shaders: as good as no WebGL2

  let painting: Painting | null = null;
  let palette: PigmentKey[] = [];
  let opaqueLine = false;
  const lost: (() => void)[] = [];
  const restored: (() => void)[] = [];
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); // allows the restore
    gpu = null;
    painting = null;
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
  const slots = <T,>(of: (key: PigmentKey) => T, none: T) => [0, 1, 2, 3].map((i) => (palette[i] ? of(palette[i]) : none));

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

  return {
    canvas,
    maxSide: Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number),

    start(cells, scale) {
      if (!gpu) return;
      if (painting) [painting.state.now, painting.state.next, painting.flow.now, painting.flow.next, painting.level, painting.across, painting.gates, painting.paper, painting.paint].forEach(free);
      const coarse = cells.map((n) => Math.ceil(n / PARAMETERS.flow.cell)) as [number, number];
      const { format } = gpu;
      const fine = () => createTarget(gl, cells, 3, format);
      // Velocities are read between cells, and only half floats can always be filtered.
      const wide = () => createTarget(gl, coarse, 1, gl.RGBA16F, gl.LINEAR);
      painting = { cells, coarse, scale, state: { now: fine(), next: fine() }, flow: { now: wide(), next: wide() }, level: wide(), across: wide(), gates: wide(), paper: createTarget(gl, cells, 1, format), paint: createTarget(gl, cells, 1, gl.RGBA16F) };
      [painting.state.now, painting.flow.now].forEach(clear);
    },

    clear() {
      if (painting) [painting.state.now, painting.flow.now].forEach(clear);
    },

    setPaper(paper, seed, walls) {
      if (!gpu || !painting) return;
      const { grain, depth, capacityMin, capacityMax } = scaled(PARAMETERS, painting.scale).papers[paper];
      gl.bindTexture(gl.TEXTURE_2D, gpu.walls);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, ...painting.cells, 0, gl.RED, gl.UNSIGNED_BYTE, walls);
      run('paper', painting.paper, painting.cells, { u_walls: gpu.walls }, (at) => {
        gl.uniform1ui(at('u_seed'), seed);
        gl.uniform1f(at('u_grain'), grain);
        gl.uniform1f(at('u_depth'), depth);
        gl.uniform2f(at('u_capacity'), capacityMin, capacityMax);
      });
      run('gates', painting.gates, painting.coarse, { u_paper: painting.paper.textures[0] });
    },

    setPalette(next) {
      palette = next;
    },

    setLine(line, opaque) {
      if (!gpu) return;
      opaqueLine = opaque;
      gl.bindTexture(gl.TEXTURE_2D, gpu.line);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, line);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D); // thin lines stay smooth in a small preview
    },

    dab(events) {
      if (!gpu || !painting) return;
      const { state, paper, cells } = painting;
      for (let from = 0; from < events.length; from += DABS) {
        const batch = events.slice(from, from + DABS);
        const [water, carried, settled] = state.now.textures;
        run('dab', state.next, cells, { u_water: water, u_carried: carried, u_settled: settled, u_paper: paper.textures[0] }, (at) => {
          gl.uniform1i(at('u_count'), batch.length);
          gl.uniform4fv(at('u_dabs'), batch.flatMap((e) => [...e.at, e.radius, e.amount * PARAMETERS.brushes[e.kind].water]));
          gl.uniform4fv(at('u_pigments'), batch.flatMap((e) => [0, 1, 2, 3].map((slot) => (slot === e.slot ? e.amount * PARAMETERS.brushes[e.kind].pigment : 0))));
        });
        swap(state);
      }
    },

    step(count) {
      if (!gpu || !painting) return;
      const { state, flow, level, across, gates, paper, cells, coarse, scale } = painting;
      const { flow: f, water: w, capillary: c, pigment: g } = scaled(PARAMETERS, scale);
      const reach = Math.max(0.5, w.edgeReach / f.cell);
      for (let i = 0; i < count; i++) {
        const [water, carried, settled] = state.now.textures;
        run('reduce', level, coarse, { u_water: water });
        run('across', across, coarse, { u_level: level.textures[0], u_gates: gates.textures[0] }, (at) => gl.uniform1f(at('u_reach'), reach));
        run('flow', flow.next, coarse, { u_level: across.textures[0], u_flow: flow.now.textures[0], u_gates: gates.textures[0] }, (at) => {
          gl.uniform1f(at('u_reach'), reach);
          gl.uniform1f(at('u_pressure'), f.pressure);
          gl.uniform1f(at('u_viscosity'), f.viscosity);
          gl.uniform1f(at('u_drag'), f.drag);
        });
        swap(flow);
        run('step', state.next, cells, { u_water: water, u_carried: carried, u_settled: settled, u_paper: paper.textures[0], u_flow: flow.now.textures[0] }, (at) => {
          gl.uniform1f(at('u_level'), f.level);
          gl.uniform1f(at('u_hold'), f.hold);
          gl.uniform1f(at('u_slope'), g.slope);
          gl.uniform1f(at('u_mixing'), g.mixing);
          gl.uniform1f(at('u_evaporation'), w.evaporation);
          gl.uniform1f(at('u_edgeEvaporation'), w.edgeEvaporation);
          gl.uniform1f(at('u_absorption'), c.absorption);
          gl.uniform1f(at('u_capillary'), c.spread);
          gl.uniform1f(at('u_minimum'), c.minimum);
          gl.uniform1f(at('u_threshold'), c.threshold);
          gl.uniform1f(at('u_settle'), g.settle);
          gl.uniform1f(at('u_lift'), g.lift);
          gl.uniform4fv(at('u_granulation'), slots((key) => pigmentOf(key).granulation, 0));
          gl.uniform4fv(at('u_staining'), slots((key) => pigmentOf(key).staining, 0));
          gl.uniform4fv(at('u_spread'), slots((key) => pigmentOf(key).spread, 0));
        });
        swap(state);
      }
    },

    wet() {
      if (!gpu || !painting) return false;
      const { state, level, coarse } = painting;
      run('reduce', level, coarse, { u_water: state.now.textures[0] });
      const texels = new Float32Array(4 * coarse[0] * coarse[1]);
      gl.readPixels(0, 0, ...coarse, gl.RGBA, gl.FLOAT, texels);
      return texels.some((v, i) => i % 4 === 1 && v > 0);
    },

    draw({ width, height }, { mode = 'picture', wetness = 0 } = {}) {
      if (!gpu || !painting) return false;
      const { state, paper, paint, cells } = painting;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const [water, carried, settled] = state.now.textures;
      run('fill', paint, cells, { u_carried: carried, u_settled: settled, u_paper: paper.textures[0] });
      run('show', null, [width, height], { u_paint: paint.textures[0], u_water: water, u_line: gpu.line }, (at) => {
        gl.uniform1i(at('u_opaqueLine'), opaqueLine ? 1 : 0);
        gl.uniform2f(at('u_size'), width, height);
        gl.uniform1i(at('u_mode'), mode === 'layer' ? 1 : 0);
        gl.uniform1f(at('u_wetness'), wetness);
        gl.uniform3fv(at('u_absorb'), slots((key) => pigmentOf(key).absorption, [0, 0, 0]).flat());
        gl.uniform3fv(at('u_scatter'), slots((key) => pigmentOf(key).scattering, [0, 0, 0]).flat());
      });
      return gl.drawingBufferWidth === width && gl.drawingBufferHeight === height;
    },

    snapshot() {
      const { cells, state } = painting!;
      const kept = createTarget(gl, cells, 3, gl.RGBA16F);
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

    read() {
      const { state, cells } = painting!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, state.now.framebuffer);
      const [water, carried, settled] = [0, 1, 2].map((i) => {
        const texels = new Float32Array(4 * cells[0] * cells[1]);
        gl.readBuffer(gl.COLOR_ATTACHMENT0 + i);
        gl.readPixels(0, 0, ...cells, gl.RGBA, gl.FLOAT, texels);
        return texels;
      });
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      return { water, carried, settled };
    },

    onLost: (cb) => void lost.push(cb),
    onRestored: (cb) => void restored.push(cb),
  };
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
