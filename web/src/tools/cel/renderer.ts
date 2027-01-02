// Anime Cel's picture, in the order it was made: a backdrop, the camera stand, the lens, the film. The first three are
// drawn only when something in them changes, the film for every frame. The shaders only draw; where each mark is, how a
// cel lands and how the film weaves come from celFrames.
import type { CelMark, CelResult, FilmScratch } from '../../core/contract';
import { coverRect } from '../impact/background';
import commonSource from './common.glsl?raw';
import backdropSource from './backdrop.frag?raw';
import blurSource from './blur.frag?raw';
import filmSource from './film.frag?raw';
import { lightMask } from './light';
import lightSource from './light.frag?raw';
import marksFragment from './marks.frag?raw';
import marksVertex from './marks.vert?raw';
import standSource from './stand.frag?raw';
import { REFERENCE_LONG_SIDE, outputSize, placement, type CelProject, type Size } from './project';

export type CelLoop = Extract<CelResult, { ok: true }>;

/** 'cel': only the drawing on its backdrop, with nothing done to them. */
export type View = 'film' | 'cel';

/** One picture at a size of its own, from the drawing and the background at theirs. */
export interface Still { size: Size; drawing: ImageBitmap; background: ImageBitmap | null }

export interface CelRenderer {
  readonly canvas: HTMLCanvasElement;
  /** The longest side the graphics card can draw at. */
  readonly maxSide: number;
  /** The drawings, all of one size, in the order they play, and where light was painted on each. */
  setDrawings(drawings: ImageBitmap[], painted?: (OffscreenCanvas | null)[]): void;
  setBackground(image: ImageBitmap | null): void;
  draw(p: CelProject, loop: CelLoop, frame: number, options?: { view?: View; grain?: boolean; still?: Still }): void;
  onLost(cb: () => void): void;
  onRestored(cb: () => void): void;
}

/** The glow is wide and soft, so a quarter of the size is enough for it. */
const GLOW_SHRINK = 4;
const GLOW_SIGMA = 12; // reference pixels
/** The transmitted light's glow, and a wider one on a smaller target still. */
const LIGHT_SIGMA = 16;
const WIDE_SHRINK = 16;
const WIDE_SIGMA = 70;
/** blur.frag takes 24 samples to a side: enough for this many pixels of sigma. */
const MAX_SIGMA = 9;

/** How many times smaller a blur's target is: as asked, or more where sigma (in the picture's pixels) would be too wide. */
export const blurShrink = (shrink: number, sigma: number): number => Math.max(shrink, sigma / MAX_SIGMA);

const FULL_SCREEN = `void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); // one full-screen triangle
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const KINDS: Record<CelMark['kind'], number> = { speck: 0, hair: 1, scratch: 2 };
const FLOATS = 8;

/** Marks as marks.vert reads them: pixels, y-up. */
export function markData(marks: CelMark[], scratches: FilmScratch[], out: Size): Float32Array {
  const scale = Math.max(out.width, out.height) / REFERENCE_LONG_SIDE;
  const rows = marks.map((m) => [
    m.at[0] * out.width, (1 - m.at[1]) * out.height, m.size * scale, -m.angle,
    KINDS[m.kind], -m.bend, m.light ? m.strength : -m.strength, m.seed % 65536,
  ]);
  for (const s of scratches) rows.push([s.x * out.width, out.height / 2, out.height * 1.1, Math.PI / 2, 3, 0, s.light ? s.strength : -s.strength, Math.floor(s.x * 65536)]);
  return new Float32Array(rows.flat());
}

/**
 * Where a cel lies: a 3x2 matrix (column-major, for a GLSL mat3x2) taking a point of the sheet to the picture, both in
 * pixels, y-up. In the contract, y-down, the sheet turns clockwise about the picture's middle and then moves.
 */
export function celPlace(cel: { offset: [number, number]; rotation: number }, out: Size, scale: number): number[] {
  const [cx, cy] = [out.width / 2, out.height / 2];
  const [c, s] = [Math.cos(cel.rotation), Math.sin(cel.rotation)];
  // Clockwise, y-up: x' = c x + s y, y' = -s x + c y.
  return [c, -s, s, c, cx - c * cx - s * cy + cel.offset[0] * scale, cy + s * cx - c * cy - cel.offset[1] * scale];
}

/** The way back: from the picture to the sheet. */
export function inverse([a, b, c, d, x, y]: number[]): number[] {
  const det = a * d - b * c;
  const [ia, ib, ic, id] = [d / det, -b / det, -c / det, a / det];
  return [ia, ib, ic, id, -(ia * x + ic * y), -(ib * x + id * y)];
}

const PROGRAMS = ['backdrop', 'stand', 'light', 'blur', 'film', 'marks'] as const;
const TARGETS = ['backdrop', 'stand', 'between', 'photo', 'glowBetween', 'glow', 'hole', 'lit', 'litGlow', 'wideBetween', 'litWide'] as const;
type ProgramName = (typeof PROGRAMS)[number];
type TargetName = (typeof TARGETS)[number];
interface Program { program: WebGLProgram; at: (name: string) => WebGLUniformLocation | null }
interface Target { texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number }
interface Gpu {
  programs: Record<ProgramName, Program>;
  targets: Record<TargetName, Target>;
  cel: WebGLTexture;
  mask: WebGLTexture;
  marks: { array: WebGLVertexArrayObject; buffer: WebGLBuffer };
  empty: WebGLVertexArrayObject;
}

export function createRenderer(canvas: HTMLCanvasElement): CelRenderer | null {
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, alpha: false }) as WebGL2RenderingContext | null;
  if (!gl) return null;
  let gpu = tryBuild(gl);
  if (!gpu) return null; // a driver that cannot compile our shaders is treated like no WebGL2

  const lostCallbacks: (() => void)[] = [];
  const restoredCallbacks: (() => void)[] = [];
  let drawings: ImageBitmap[] = [];
  let painted: (OffscreenCanvas | null)[] = [];
  let background: ImageBitmap | null = null;
  let version = 0; // of the drawings and the background
  const nothing = () => ({ backdrop: '', sheet: '', stand: '', photo: '', mask: '', light: '' });
  let made = nothing();
  const forget = () => (made = nothing());

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); // allows the restore
    gpu = null;
    lostCallbacks.forEach((cb) => cb());
  });
  canvas.addEventListener('webglcontextrestored', () => {
    gpu = tryBuild(gl);
    forget();
    if (gpu) restoredCallbacks.forEach((cb) => cb());
  });

  /** Draws on the CPU's canvas and puts the result into a texture, y-up and with colors times alpha. */
  function upload(texture: WebGLTexture, out: Size, paint: (g: OffscreenCanvasRenderingContext2D) => void) {
    const sheet = new OffscreenCanvas(out.width, out.height);
    const g = sheet.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    paint(g);
    gl!.pixelStorei(gl!.UNPACK_FLIP_Y_WEBGL, true);
    gl!.pixelStorei(gl!.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl!.bindTexture(gl!.TEXTURE_2D, texture);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, sheet);
  }

  function resize(target: Target, width: number, height: number) {
    if (target.width === width && target.height === height) return;
    [target.width, target.height] = [width, height];
    gl!.bindTexture(gl!.TEXTURE_2D, target.texture);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA8, width, height, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, null);
  }

  /** Runs a full-screen stage into a target, or onto the canvas. */
  function run(g: Gpu, name: ProgramName, to: Target | null, out: Size, inputs: [string, WebGLTexture][], set: (at: Program['at']) => void) {
    const { program, at } = g.programs[name];
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, to ? to.framebuffer : null);
    gl!.viewport(0, 0, to ? to.width : out.width, to ? to.height : out.height);
    gl!.useProgram(program);
    inputs.forEach(([uniform, texture], unit) => {
      gl!.activeTexture(gl!.TEXTURE0 + unit);
      gl!.bindTexture(gl!.TEXTURE_2D, texture);
      gl!.uniform1i(at(uniform), unit);
    });
    gl!.activeTexture(gl!.TEXTURE0);
    gl!.uniform2f(at('u_size'), to ? to.width : out.width, to ? to.height : out.height);
    set(at);
    gl!.bindVertexArray(g.empty);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
  }

  function drawMarks(g: Gpu, to: Target | null, out: Size, scale: number, data: Float32Array, surface: number[], opacity: number) {
    if (!data.length) return;
    const { program, at } = g.programs.marks;
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, to ? to.framebuffer : null);
    gl!.viewport(0, 0, out.width, out.height);
    gl!.useProgram(program);
    gl!.uniform2f(at('u_size'), out.width, out.height);
    gl!.uniform1f(at('u_scale'), scale);
    gl!.uniform1f(at('u_opacity'), opacity);
    gl!.uniformMatrix3x2fv(at('u_surface'), false, surface);
    gl!.bindVertexArray(g.marks.array);
    gl!.bindBuffer(gl!.ARRAY_BUFFER, g.marks.buffer);
    gl!.bufferData(gl!.ARRAY_BUFFER, data, gl!.DYNAMIC_DRAW);
    gl!.enable(gl!.BLEND);
    gl!.blendFunc(gl!.SRC_ALPHA, gl!.ONE_MINUS_SRC_ALPHA);
    gl!.colorMask(true, true, true, false); // pictures stay opaque
    gl!.drawArraysInstanced(gl!.TRIANGLE_STRIP, 0, 4, data.length / FLOATS);
    gl!.colorMask(true, true, true, true);
    gl!.disable(gl!.BLEND);
  }

  const STILL = [1, 0, 0, 1, 0, 0];

  return {
    canvas,
    maxSide: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    setDrawings(next, paint = []) {
      drawings = next;
      painted = paint;
      version++;
    },
    setBackground(image) {
      background = image;
      version++;
    },
    draw(p, loop, index, { view = 'film', grain = true, still } = {}) {
      if (!gpu || !drawings.length) return;
      const g = gpu;
      const out = still?.size ?? outputSize(p.frame, drawings[0]);
      const behind = still?.background ?? background;
      const scale = Math.max(out.width, out.height) / REFERENCE_LONG_SIDE;
      if (canvas.width !== out.width) canvas.width = out.width;
      if (canvas.height !== out.height) canvas.height = out.height;
      // A browser short of memory may give less than it was asked for, which would cut the picture off.
      if (still && (gl.drawingBufferWidth < out.width || gl.drawingBufferHeight < out.height)) throw new Error('no room for the full size');
      const frame = loop.frames[index % loop.frames.length];
      const on = view === 'film';
      const { targets } = g;
      /** Blurs both ways into a target at least `least` times smaller than the picture. Sigma is in the picture's pixels. */
      const blur = (from: Target, between: Target, to: Target, least: number, sigma: number, bright = false) => {
        const shrink = blurShrink(least, sigma);
        const [w, h] = [Math.ceil(out.width / shrink), Math.ceil(out.height / shrink)];
        resize(between, w, h);
        resize(to, w, h);
        const pass = (source: Target, target: Target, step: [number, number], only: boolean) =>
          run(g, 'blur', target, out, [['u_source', source.texture]], (at) => {
            gl.uniform2f(at('u_step'), ...step);
            gl.uniform1f(at('u_sigma'), sigma / shrink);
            gl.uniform1i(at('u_bright'), only ? 1 : 0);
          });
        pass(from, between, [1 / w, 0], bright);
        pass(between, to, [0, 1 / h], false);
      };

      // The backdrop, for the whole cut.
      const kind = p.backdrop === 'image' && !background ? 'painted' : p.backdrop;
      const dirt = on ? loop.background : [];
      const backdropKey = JSON.stringify([version, out, kind, p.color, p.skyTop, p.skyLow, p.clouds, p.brush, p.seed, dirt.length]);
      if (backdropKey !== made.backdrop) {
        resize(targets.backdrop, out.width, out.height);
        if (kind === 'image') {
          const r = coverRect(behind!.width, behind!.height, out.width, out.height);
          upload(targets.backdrop.texture, out, (c) => c.drawImage(behind!, r.x, r.y, r.width, r.height));
        } else {
          run(g, 'backdrop', targets.backdrop, out, [], (at) => {
            gl.uniform1f(at('u_scale'), scale);
            gl.uniform1i(at('u_flat'), kind === 'color' ? 1 : 0);
            gl.uniform3fv(at('u_top'), rgb(kind === 'color' ? p.color : p.skyTop));
            gl.uniform3fv(at('u_low'), rgb(p.skyLow));
            gl.uniform1f(at('u_clouds'), p.clouds);
            gl.uniform1f(at('u_brush'), kind === 'color' ? 0 : p.brush);
            gl.uniform1ui(at('u_seed'), p.seed >>> 0);
          });
        }
        drawMarks(g, targets.backdrop, out, scale, markData(dirt, [], out), STILL, 0.55);
        made.backdrop = backdropKey;
      }

      // The sheet with its drawing, and the stand, for as long as the drawing is held.
      const drawing = frame.drawing % drawings.length;
      const sheetKey = JSON.stringify([version, out, drawing, p.size, p.x, p.y]);
      if (sheetKey !== made.sheet) {
        const image = still?.drawing ?? drawings[drawing];
        const r = placement(p, image, out);
        upload(g.cel, out, (c) => c.drawImage(image, r.x, r.y, r.width, r.height));
        made.sheet = sheetKey;
      }
      const cel = on ? loop.cels[drawing] : { offset: [0, 0] as [number, number], rotation: 0, marks: [] };
      const [shadow, trace] = on ? [p.shadow, p.trace] : [0, 0];
      const place = celPlace(cel, out, scale);
      const standKey = JSON.stringify([backdropKey, sheetKey, cel.offset, cel.rotation, cel.marks.length, shadow, p.shadowDepth, p.lamps, trace]);
      if (standKey !== made.stand) {
        resize(targets.stand, out.width, out.height);
        run(g, 'stand', targets.stand, out, [['u_backdrop', targets.backdrop.texture], ['u_cel', g.cel]], (at) => {
          gl.uniform1f(at('u_scale'), scale);
          gl.uniformMatrix3x2fv(at('u_place'), false, inverse(place));
          gl.uniform1f(at('u_shadow'), shadow * scale);
          gl.uniform1f(at('u_depth'), p.shadowDepth);
          gl.uniform1i(at('u_oneLamp'), p.lamps === 'one' ? 1 : 0);
          gl.uniform1f(at('u_trace'), trace);
          gl.uniform1ui(at('u_seed'), (p.seed + drawing * 7919) >>> 0);
        });
        drawMarks(g, targets.stand, out, scale, markData(cel.marks, [], out), place, 0.75);
        made.stand = standKey;
      }

      // The lens: softness, and the light that will glow.
      const [softness, halation] = on ? [p.softness, p.halation] : [0, 0];
      const photoKey = JSON.stringify([standKey, softness, halation > 0]);
      if (photoKey !== made.photo) {
        if (softness > 0) blur(targets.stand, targets.between, targets.photo, 1, softness * scale);
        if (halation > 0) blur(targets.stand, targets.glowBetween, targets.glow, GLOW_SHRINK, GLOW_SIGMA * scale, true);
        made.photo = photoKey;
      }

      // The second exposure: light through a part of the drawing, everything else masked in black.
      const light = on && p.light && loop.light.allowed;
      if (light) {
        const maskKey = JSON.stringify([sheetKey, p.lightKey, p.lightRange]);
        if (maskKey !== made.mask) {
          const r = placement(p, drawings[drawing], out);
          const mask = lightMask(drawings[drawing], p, painted[drawing] ?? null);
          upload(g.mask, out, (c) => c.drawImage(mask, r.x, r.y, r.width, r.height));
          made.mask = maskKey;
        }
        const lightKey = JSON.stringify([maskKey, cel.offset, cel.rotation, softness]);
        if (lightKey !== made.light) {
          resize(targets.hole, out.width, out.height);
          run(g, 'light', targets.hole, out, [['u_mask', g.mask]], (at) => gl.uniformMatrix3x2fv(at('u_place'), false, inverse(place)));
          // The diffuser under the hole softens its edge a little, whatever the lens does.
          blur(targets.hole, targets.between, targets.lit, 1, Math.max(1, softness) * scale);
          blur(targets.lit, targets.glowBetween, targets.litGlow, GLOW_SHRINK, LIGHT_SIGMA * scale);
          blur(targets.litGlow, targets.wideBetween, targets.litWide, WIDE_SHRINK, WIDE_SIGMA * scale);
          made.light = lightKey;
        }
      }

      // The film, for one frame.
      run(g, 'film', null, out, [['u_photo', (softness > 0 ? targets.photo : targets.stand).texture], ['u_glow', targets.glow.texture], ['u_lit', targets.lit.texture], ['u_litGlow', targets.litGlow.texture], ['u_litWide', targets.litWide.texture]], (at) => {
        gl.uniform1i(at('u_light'), light ? 1 : 0);
        gl.uniform3fv(at('u_gel'), rgb(p.lightColor));
        gl.uniform1f(at('u_lightStrength'), p.lightStrength);
        gl.uniform1f(at('u_lightGlow'), p.lightGlow);
        gl.uniform2f(at('u_weave'), on ? frame.weave[0] * scale : 0, on ? -frame.weave[1] * scale : 0);
        gl.uniform1f(at('u_margin'), on ? 3 * p.weave * scale : 0);
        gl.uniform1f(at('u_halation'), halation);
        gl.uniform1f(at('u_film'), on ? p.film : 0);
        gl.uniform1f(at('u_fade'), on ? p.fade : 0);
        gl.uniform1f(at('u_grain'), on && grain ? p.grain / 255 : 0);
        gl.uniform1f(at('u_grainSize'), p.grainSize * scale);
        gl.uniform1ui(at('u_grainSeed'), frame.grainSeed);
      });
      if (on) drawMarks(g, null, out, scale, markData(frame.marks, frame.scratches, out), STILL, 0.85);
    },
    onLost: (cb) => lostCallbacks.push(cb),
    onRestored: (cb) => restoredCallbacks.push(cb),
  };
}

const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

function tryBuild(gl: WebGL2RenderingContext): Gpu | null {
  try {
    return build(gl);
  } catch (e) {
    console.warn('Anime Cel could not set up its drawing.', e);
    return null;
  }
}

function build(gl: WebGL2RenderingContext): Gpu {
  const program = (vertex: string, fragment: string): Program => {
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, `#version 300 es\n${vertex}`));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, `#version 300 es\n${commonSource}\n${fragment}`));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link failed');
    const places = new Map<string, WebGLUniformLocation | null>();
    return {
      program: p,
      at: (name) => {
        if (!places.has(name)) places.set(name, gl.getUniformLocation(p, name));
        return places.get(name)!;
      },
    };
  };
  const texture = () => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const target = (): Target => {
    const t = texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const framebuffer = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { texture: t, framebuffer, width: 1, height: 1 };
  };
  const array = gl.createVertexArray()!;
  const buffer = gl.createBuffer()!;
  gl.bindVertexArray(array);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (const [location, offset] of [[0, 0], [1, 16]]) {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 4, gl.FLOAT, false, FLOATS * 4, offset);
    gl.vertexAttribDivisor(location, 1);
  }
  const sources: Record<ProgramName, [string, string]> = {
    backdrop: [FULL_SCREEN, backdropSource],
    stand: [FULL_SCREEN, standSource],
    light: [FULL_SCREEN, lightSource],
    blur: [FULL_SCREEN, blurSource],
    film: [FULL_SCREEN, filmSource],
    marks: [marksVertex, marksFragment],
  };
  return {
    programs: Object.fromEntries(PROGRAMS.map((name) => [name, program(...sources[name])])) as Gpu['programs'],
    targets: Object.fromEntries(TARGETS.map((name) => [name, target()])) as Gpu['targets'],
    cel: texture(),
    mask: texture(),
    marks: { array, buffer },
    empty: gl.createVertexArray()!,
  };
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader compile failed');
  return shader;
}
