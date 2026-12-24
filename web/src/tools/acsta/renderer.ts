// The Acsta preview. Every picture is a mean of samples. A sample first draws the light on the table, straight
// light in one pass and light bent by the cut edges in another, and then follows one ray per pixel through the
// acrylic. The shaders only draw; the plate comes from cutPlate.
import type { PlateResult } from '../../core/contract';
import type { AcstaProject } from './project';
import plateSource from './plate.glsl?raw';
import shadeSource from './shade.frag?raw';
import photonSource from './photon.vert?raw';
import viewSource from './view.frag?raw';
import showSource from './show.frag?raw';

export interface PieceData {
  /** The drawing, which lies in the plate's `drawing` box. */
  art: OffscreenCanvas;
  field: Float32Array;
  plate: Extract<PlateResult, { ok: true }>;
  /** The back's own drawing, in the front's place and turned over, if it has one. */
  back: OffscreenCanvas | null;
}

/** Pictures that change nothing about the cut. */
export interface Extras {
  /** Where white may go, as alpha, laid over the drawing; null is everywhere. */
  mask: OffscreenCanvas | null;
  /** The drawing on the base. */
  baseArt: OffscreenCanvas | null;
}

type Size = { width: number; height: number };

export interface AcstaRenderer {
  setPiece(piece: PieceData): void;
  setExtras(extras: Extras): void;
  /** Starts the picture over with `samples` samples, at `scale` of `size`. */
  draw(p: AcstaProject, size: Size, opts?: { samples?: number; scale?: number }): void;
  /** Adds one sample to the last picture; false once it has 48. */
  refine(): boolean;
  /** draw with many samples, yielding to the browser before every 4. Once `signal` is aborted it draws nothing more. */
  drawClean(p: AcstaProject, size: Size, samples: number, signal?: AbortSignal): Promise<void>;
  onLost(cb: () => void): void;
  onRestored(cb: () => void): void;
  dispose(): void;
}

const FULL_SAMPLES = 48;
const MAP_SIZE = 512;
const LIGHT_POINTS = 280 * 280;
const RIM_POINTS = 1024;
const KEYCHAIN_LIFT = 15;
const RING_RADIUS = 7;
const WIRE_RADIUS = 0.7;
/** Clear pixels around the drawing in its texture: two of the pixels of mip level 5, the smallest the shaders read,
 * so that the drawing ends at its box instead of smearing past it. */
const ART_BORDER = 64;
/** The base's texture, on its longer side, and the clear acrylic along its edge and slot in millimetres, as in the
 * print files. */
const BASE_SIDE = 1024;
const BASE_RIM = 1;

// The scene for a piece of size 100, in millimetres. It scales with the size.
const EYE_DISTANCE = 320;
const TABLE_HALF = 130;
const HALF_VIEW = Math.tan((14 * Math.PI) / 180);
const LIGHT_HEIGHT = 0.76;
/** Room left at the sides of a wide piece. */
const EDGE_ROOM = 1.05;

export interface Ring {
  center: [number, number];
  /** From the hole to the ring's centre. */
  away: [number, number];
  radius: number;
  wire: number;
}

/**
 * The ring through a keychain's hole, at right angles to the plate and pointing where its edge is closest. A thick
 * plate gets a larger ring, whose wire stays straight enough to pass.
 */
export function ringThrough(hole: { center: [number, number]; diameter: number }, outline: [number, number][], thickness: number): Ring {
  const [x, y] = hole.center;
  const gap = hole.diameter / 2 - WIRE_RADIUS;
  const half = thickness / 2;
  const radius = Math.min(16, Math.max(RING_RADIUS, (half * half + 4 * gap * gap) / (4 * gap)));
  const bend = radius - Math.sqrt(radius * radius - half * half); // of the wire, from the middle of the hole to its ends

  // The tab's own edge is an arc around the hole, on the side away from the drawing.
  const nearest = Math.min(...outline.map(([u, v]) => Math.hypot(u - x, v - y)));
  let [ax, ay] = [0, 0];
  for (const [u, v] of outline) {
    if (Math.hypot(u - x, v - y) > nearest * 1.1) continue;
    ax += u - x;
    ay += v - y;
  }
  const length = Math.hypot(ax, ay);
  const away: [number, number] = length > 1e-6 ? [ax / length, ay / length] : [0, 1];
  const out = radius - bend / 2;
  return { center: [x + away[0] * out, y + away[1] * out], away, radius, wire: WIRE_RADIUS };
}

/**
 * How far the eye must be from the point it looks at for these points to stay in the picture through a whole turn.
 * Each is its distance from the axis and its height over that point; `across` is the tangent of half the view's width.
 */
export function eyeDistance(points: [number, number][], pitch: number, across: number): number {
  const [low, level] = [Math.sin(pitch), Math.cos(pitch)];
  return Math.max(...points.map(([out, up]) => up * low + Math.hypot(out * level, (EDGE_ROOM * out) / across)));
}

/** The next frame's resolution, as a part of the full one, from how long the last frame took. */
export function nextScale(scale: number, frameMs: number): number {
  if (frameMs > 36) return Math.max(0.5, scale * 0.85);
  return frameMs < 20 ? Math.min(1, scale * 1.1) : scale;
}

function halton(i: number, base: number): number {
  let [f, r] = [1, 0];
  for (let n = i; n > 0; n = Math.floor(n / base)) {
    f /= base;
    r += f * (n % base);
  }
  return r;
}

/** Where within the pixel sample i is taken. */
export function sampleOffset(i: number): [number, number] {
  return i === 0 ? [0, 0] : [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5];
}

/** `count` points at equal steps along a closed loop, as x, y pairs, and the loop's length. */
export function evenlySpaced(loop: [number, number][], count: number): { points: Float32Array; length: number } {
  const at = [0];
  loop.forEach(([x, y], i) => {
    const [u, v] = loop[(i + 1) % loop.length];
    at.push(at[i] + Math.hypot(u - x, v - y));
  });
  const length = at[loop.length];
  const points = new Float32Array(2 * count);
  for (let i = 0, j = 0; i < count; i++) {
    const want = (i / count) * length;
    while (at[j + 1] <= want) j++;
    const [x, y] = loop[j];
    const [u, v] = loop[(j + 1) % loop.length];
    const f = (want - at[j]) / (at[j + 1] - at[j]);
    points.set([x + (u - x) * f, y + (v - y) * f], 2 * i);
  }
  return { points, length };
}

/** The base's outline, to aim light at. Rounded corners are left square: the light is spread over a band anyway. */
function baseOutline(shape: AcstaProject['base'], { width, depth }: { width: number; depth: number }): [number, number][] {
  const [x, y] = [width / 2, depth / 2];
  if (shape !== 'oval') return [[-x, -y], [x, -y], [x, y], [-x, y]];
  return Array.from({ length: 256 }, (_, i) => [x * Math.cos((i * Math.PI) / 128), y * Math.sin((i * Math.PI) / 128)]);
}

const VERTEX_SOURCE = `#version 300 es
out vec2 v_uv;
void main() {
  v_uv = vec2(gl_VertexID == 1 ? 2.0 : 0.0, gl_VertexID == 2 ? 2.0 : 0.0); // one full-screen triangle
  gl_Position = vec4(v_uv * 2.0 - 1.0, 0.0, 1.0);
}`;
const PHOTON_FRAGMENT = `#version 300 es
precision highp float;
in vec3 v_light;
out vec4 o_light;
void main() { o_light = vec4(v_light, 1.0); }`;
const versioned = (...sources: string[]) => ['#version 300 es', ...sources].join('\n');

interface Program {
  program: WebGLProgram;
  at(name: string): WebGLUniformLocation | null;
}

interface Gpu {
  shade: Program;
  photon: Program;
  view: Program;
  show: Program;
  field: WebGLTexture;
  art: WebGLTexture;
  back: WebGLTexture;
  mask: WebGLTexture;
  baseArt: WebGLTexture;
  none: WebGLTexture;
  rims: WebGLTexture;
  table: WebGLTexture;
  tableTarget: WebGLFramebuffer;
  sum: WebGLTexture;
  sumTarget: WebGLFramebuffer;
  sumSize: Size;
}

/** Null when the browser has no WebGL2, cannot draw to half floats or cannot compile the shaders. */
export function createRenderer(canvas: HTMLCanvasElement): AcstaRenderer | null {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  if (!context) return null;
  const gl: WebGL2RenderingContext = context;

  let gpu = tryBuild(gl);
  if (!gpu) return null;
  let piece: PieceData | null = null; // kept to rebuild the textures after a context loss
  let rimLengths: [number, number] = [0, 0];
  let rimsFor = '';
  let extras: Extras = { mask: null, baseArt: null };
  let baseFor = '';
  let current: { project: AcstaProject; width: number; height: number } | null = null;
  let samples = 0;

  const lostCallbacks: (() => void)[] = [];
  const restoredCallbacks: (() => void)[] = [];
  const onContextLost = (e: Event) => {
    e.preventDefault(); // allows the restore
    gpu = null;
    lostCallbacks.forEach((cb) => cb());
  };
  const onContextRestored = () => {
    gpu = tryBuild(gl);
    if (!gpu) return; // still lost: the page keeps showing the notice
    if (piece) upload(gpu, piece);
    uploadMask(gpu);
    restoredCallbacks.forEach((cb) => cb());
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  /** A picture to a texture, with clear pixels around it. */
  function uploadPicture(texture: WebGLTexture, picture: OffscreenCanvas | null, border: number, around: string | null = null) {
    const max = (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) - 2 * border;
    const k = picture ? Math.min(1, max / Math.max(picture.width, picture.height)) : 1;
    const [w, h] = picture ? [picture.width, picture.height].map((side) => Math.max(1, Math.round(side * k))) : [1, 1];
    const canvas = picture ? new OffscreenCanvas(w + 2 * border, h + 2 * border) : new OffscreenCanvas(1, 1);
    const context = canvas.getContext('2d')!;
    if (around) {
      context.fillStyle = around;
      context.fillRect(0, 0, canvas.width, canvas.height);
      if (picture) context.clearRect(border, border, w, h);
    }
    if (picture) context.drawImage(picture, border, border, w, h);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); // so filtering never blends in the colour of clear pixels
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** The mask has its own size, so its border is the art's share of it. */
  function uploadMask(g: Gpu) {
    baseFor = '';
    if (!extras.mask || !piece) return uploadPicture(g.mask, null, 0, '#fff');
    const { width, height } = piece.art;
    const fitted = new OffscreenCanvas(width, height);
    fitted.getContext('2d')!.drawImage(extras.mask, 0, 0, width, height);
    uploadPicture(g.mask, fitted, ART_BORDER, '#fff');
  }

  /** The base's drawing: it covers the base, but for clear acrylic along the edge and around the slot. */
  function uploadBase(g: Gpu, p: AcstaProject, base: { width: number; depth: number; corner: number }, tab: number) {
    if (!extras.baseArt) return uploadPicture(g.baseArt, null, 0);
    const k = BASE_SIDE / Math.max(base.width, base.depth);
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(base.width * k)), Math.max(1, Math.round(base.depth * k)));
    const { width, height } = canvas;
    const context = canvas.getContext('2d')!;
    const rim = BASE_RIM * k;
    context.beginPath();
    if (p.base === 'oval') context.ellipse(width / 2, height / 2, width / 2 - rim, height / 2 - rim, 0, 0, 2 * Math.PI);
    else context.roundRect(rim, rim, width - 2 * rim, height - 2 * rim, p.base === 'rounded' ? Math.max(0, base.corner * k - rim) : 0);
    const [slotWide, slotDeep] = [tab * k + 2 * rim, p.thickness * k + 2 * rim];
    context.rect((width - slotWide) / 2, (height - slotDeep) / 2, slotWide, slotDeep);
    context.clip('evenodd');
    const { baseArt: art } = extras;
    const cover = Math.max(width / art.width, height / art.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(art, (width - art.width * cover) / 2, (height - art.height * cover) / 2, art.width * cover, art.height * cover);
    uploadPicture(g.baseArt, canvas, 0);
  }

  function upload(g: Gpu, { art, field, plate, back }: PieceData) {
    rimsFor = '';
    gl.bindTexture(gl.TEXTURE_2D, g.field);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, plate.grid[0], plate.grid[1], 0, gl.RED, gl.FLOAT, field);

    uploadPicture(g.art, art, ART_BORDER);
    uploadPicture(g.back, back, ART_BORDER);
  }

  /** Everything about the scene that follows from the project and the piece. */
  function sceneFor(p: AcstaProject, { plate, art }: PieceData, size: Size) {
    const { hole, stand } = plate;
    const ring = hole && ringThrough(hole, plate.outline, p.thickness);
    // A keychain's ring may be on any side of it: leave room all around, so that moving the hole moves nothing else.
    const reach = ring && hole ? p.size / 2 + p.margin + hole.diameter + 2 * ring.radius : 0;
    const lift = ring ? KEYCHAIN_LIFT - Math.min(...plate.outline.map(([, v]) => v)) : p.thickness; // the foot stands on its base, cut from the same sheet
    const base = stand?.base ?? { width: 1, depth: 1, corner: 0 }; // a keychain has none, and nothing draws it
    const [x, y, w, h] = plate.drawing;
    const [bx, by] = [(w / art.width) * ART_BORDER, (h / art.height) * ART_BORDER];
    const angle = (p.lightTurn * Math.PI) / 180;
    const across = Math.sqrt(1 - LIGHT_HEIGHT * LIGHT_HEIGHT);
    const pitch = (p.pitch * Math.PI) / 180;
    // Aim a little under the middle of the drawing, but never at the table: a wide, flat piece stays in the picture.
    const aim = ring ? lift : Math.max(0.44 * h, 0.2 * p.size);
    const aspect = size.width / size.height;
    const tan = HALF_VIEW * Math.max(1, 0.92 / aspect);
    // A standee turns about the middle of its foot, which may be far from the middle of the drawing.
    const ends: [number, number][] = [...plate.outline.map(([u, v]): [number, number] => [Math.abs(u), v + lift - aim]), [Math.hypot(base.width, base.depth) / 2, -aim]];
    const needed = ring ? (1.1 * reach) / HALF_VIEW : eyeDistance(ends, pitch, tan * Math.min(1, aspect));
    const unit = Math.max(p.size / 100, needed / EYE_DISTANCE);
    return {
      ring,
      lift,
      base,
      tab: stand?.tab ?? 0,
      artBox: [x - bx, y - by, w + 2 * bx, h + 2 * by],
      artPerMm: (art.width + 2 * ART_BORDER) / (w + 2 * bx),
      light: [Math.sin(angle) * across, LIGHT_HEIGHT, -Math.cos(angle) * across],
      eye: [0, aim + Math.sin(pitch) * EYE_DISTANCE * unit, Math.cos(pitch) * EYE_DISTANCE * unit],
      target: [0, aim, 0],
      distance: EYE_DISTANCE * unit,
      table: TABLE_HALF * unit,
      aspect,
      tan,
      pixel: (2 * tan) / size.height,
    };
  }

  function sample(g: Gpu) {
    if (!piece || !current) return;
    const { project: p, width, height } = current;
    const scene = sceneFor(p, piece, { width, height });
    const { plate } = piece;
    const offset = sampleOffset(samples);
    if (g.sumSize.width !== width || g.sumSize.height !== height) {
      allocate(gl, g.sum, width, height);
      g.sumSize = { width, height };
    }
    const wantedRims = JSON.stringify([p.base, scene.base]);
    if (wantedRims !== rimsFor) {
      const rims = [plate.outline, baseOutline(p.base, scene.base)].map((loop) => evenlySpaced(loop, RIM_POINTS));
      const both = new Float32Array(4 * RIM_POINTS);
      rims.forEach(({ points }, row) => both.set(points, 2 * RIM_POINTS * row));
      gl.bindTexture(gl.TEXTURE_2D, g.rims);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, RIM_POINTS, 2, 0, gl.RG, gl.FLOAT, both);
      rimLengths = [rims[0].length, rims[1].length];
      rimsFor = wantedRims;
    }

    const wantedBase = JSON.stringify([p.base, p.thickness, scene.base, scene.tab]);
    if (wantedBase !== baseFor) {
      uploadBase(g, p, scene.base, scene.tab);
      baseFor = wantedBase;
    }
    const own = p.back === 'own' && piece.back !== null;

    const use: Use = (program, texelMm) => {
      const { at } = program;
      gl.useProgram(program.program);
      bind(0, g.field, at('u_field'));
      bind(1, g.art, at('u_art'));
      bind(3, own ? g.back : p.back === 'white' ? g.none : g.art, at('u_back'));
      bind(4, g.mask, at('u_mask'));
      bind(5, g.baseArt, at('u_baseArt'));
      gl.uniform1i(at('u_ownBack'), own ? 1 : 0);
      gl.uniform1f(at('u_baseLod'), Math.max(0, Math.log2((BASE_SIDE / Math.max(scene.base.width, scene.base.depth)) * texelMm)));
      gl.uniform4fv(at('u_box'), plate.box);
      gl.uniform4fv(at('u_artBox'), scene.artBox);
      gl.uniform1f(at('u_artLod'), Math.max(0, Math.log2(scene.artPerMm * texelMm)));
      gl.uniform1f(at('u_half'), p.thickness / 2);
      gl.uniform1f(at('u_lift'), scene.lift);
      gl.uniform1i(at('u_keychain'), scene.ring ? 1 : 0);
      if (scene.ring) {
        gl.uniform2fv(at('u_ringCenter'), scene.ring.center);
        gl.uniform2fv(at('u_ringAway'), scene.ring.away);
        gl.uniform2f(at('u_ringSize'), scene.ring.radius, scene.ring.wire);
      }
      gl.uniform2f(at('u_base'), scene.base.width / 2, scene.base.depth / 2);
      gl.uniform1f(at('u_baseHalf'), p.thickness / 2);
      gl.uniform1f(at('u_baseCorner'), scene.base.corner);
      gl.uniform1f(at('u_tab'), scene.tab / 2);
      gl.uniform1i(at('u_baseShape'), { oval: 0, rectangle: 1, rounded: 2 }[p.base]);
      gl.uniform1f(at('u_turn'), p.turn % (2 * Math.PI)); // as links read it, so that they give the same picture
      gl.uniform1f(at('u_white'), p.white);
      gl.uniform3fv(at('u_light'), scene.light);
      gl.uniform1f(at('u_power'), p.lightStrength);
      gl.uniform1f(at('u_table'), scene.table);
      gl.uniform2fv(at('u_offset'), offset);
      return at;
    };
    if (p.background !== 'transparent') lightTable(g, p, use, (2 * scene.table) / MAP_SIZE);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.sumTarget);
    gl.viewport(0, 0, width, height);
    if (samples === 0) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    const at = use(g.view, scene.pixel * scene.distance);
    bind(2, g.table, at('u_tableLight'));
    gl.uniform3fv(at('u_eye'), scene.eye);
    gl.uniform3fv(at('u_target'), scene.target);
    gl.uniform1f(at('u_tan'), scene.tan);
    gl.uniform1f(at('u_aspect'), scene.aspect);
    gl.uniform1f(at('u_pixel'), scene.pixel);
    gl.uniform2f(at('u_resolution'), width, height);
    gl.uniform1i(at('u_background'), { mat: 0, color: 1, transparent: 2 }[p.background]);
    gl.uniform3fv(at('u_color'), [1, 3, 5].map((i) => parseInt(p.backgroundColor.slice(i, i + 2), 16) / 255));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    samples++;
  }

  type Use = (program: Program, texelMm: number) => Program['at'];

  /** This sample's light on the table: straight light, then the light the cut edges bend. */
  function lightTable(g: Gpu, p: AcstaProject, use: Use, texelMm: number) {
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.tableTarget);
    gl.viewport(0, 0, MAP_SIZE, MAP_SIZE);
    use(g.shade, texelMm);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (p.tableLight > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      const at = use(g.photon, texelMm);
      bind(2, g.rims, at('u_rims'));
      gl.uniform2fv(at('u_rimLengths'), rimLengths);
      gl.uniform1f(at('u_glow'), p.tableLight);
      gl.uniform1f(at('u_mapSize'), MAP_SIZE);
      gl.uniform1ui(at('u_sample'), samples);
      gl.uniform1i(at('u_count'), LIGHT_POINTS);
      gl.drawArrays(gl.POINTS, 0, LIGHT_POINTS);
    }
    gl.bindTexture(gl.TEXTURE_2D, g.table);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  function bind(unit: number, texture: WebGLTexture, uniform: WebGLUniformLocation | null) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(uniform, unit);
  }

  function show(g: Gpu) {
    if (!current || !samples) return;
    if (canvas.width !== current.width) canvas.width = current.width;
    if (canvas.height !== current.height) canvas.height = current.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, current.width, current.height);
    gl.useProgram(g.show.program);
    bind(0, g.sum, g.show.at('u_sum'));
    gl.uniform1f(g.show.at('u_samples'), samples);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function start(project: AcstaProject, size: Size, scale: number) {
    current = { project, width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
    samples = 0;
  }

  return {
    setPiece(next) {
      piece = next;
      samples = 0;
      current = null;
      if (!gpu) return;
      upload(gpu, next);
      if (extras.mask) uploadMask(gpu);
    },
    setExtras(next) {
      extras = next;
      if (gpu) uploadMask(gpu);
    },
    draw(p, size, { samples: count = 2, scale = 1 } = {}) {
      if (!gpu || !piece) return;
      start(p, size, scale);
      for (let i = 0; i < count; i++) sample(gpu);
      show(gpu);
    },
    refine() {
      if (!gpu || !piece || !current || samples >= FULL_SAMPLES) return false;
      sample(gpu);
      show(gpu);
      return samples < FULL_SAMPLES;
    },
    async drawClean(p, size, count, signal) {
      if (signal?.aborted) return;
      if (!gpu || !piece) throw new Error('the graphics are not available');
      start(p, size, 1);
      for (let i = 0; i < count; i++) {
        if (i % 4 === 0) {
          gl.flush();
          await new Promise((ok) => setTimeout(ok, 0));
          if (signal?.aborted) return;
        }
        if (!gpu) throw new Error('the graphics were lost');
        sample(gpu);
      }
      show(gpu);
    },
    onLost: (cb) => lostCallbacks.push(cb),
    onRestored: (cb) => restoredCallbacks.push(cb),
    dispose() {
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      gpu = null;
    },
  };
}

function tryBuild(gl: WebGL2RenderingContext): Gpu | null {
  try {
    return build(gl);
  } catch (e) {
    console.warn('The acrylic renderer could not start.', e);
    return null;
  }
}

function build(gl: WebGL2RenderingContext): Gpu {
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('cannot draw to half floats');
  gl.bindVertexArray(gl.createVertexArray());
  const program = (vertex: string, fragment: string): Program => {
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vertex));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link failed');
    const locations = new Map<string, WebGLUniformLocation | null>();
    return {
      program: p,
      at(name) {
        if (!locations.has(name)) locations.set(name, gl.getUniformLocation(p, name));
        return locations.get(name)!;
      },
    };
  };
  const texture = (min: number, mag: number) => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  /** One pixel, white or clear. */
  const whole = (value: number) => {
    const t = texture(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4).fill(value));
    return t;
  };
  const target = (t: WebGLTexture) => {
    const f = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('cannot draw to half floats');
    return f;
  };
  const table = texture(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR);
  allocate(gl, table, MAP_SIZE, MAP_SIZE);
  const sum = texture(gl.NEAREST, gl.NEAREST);
  allocate(gl, sum, 1, 1);
  return {
    shade: program(VERTEX_SOURCE, versioned(plateSource, shadeSource)),
    photon: program(versioned(plateSource, photonSource), PHOTON_FRAGMENT),
    view: program(VERTEX_SOURCE, versioned(plateSource, viewSource)),
    show: program(VERTEX_SOURCE, versioned(showSource)),
    field: texture(gl.LINEAR, gl.LINEAR),
    art: texture(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR),
    back: texture(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR),
    mask: whole(255),
    baseArt: whole(0),
    none: whole(0),
    rims: texture(gl.NEAREST, gl.NEAREST),
    table,
    tableTarget: target(table),
    sum,
    sumTarget: target(sum),
    sumSize: { width: 1, height: 1 },
  };
}

function allocate(gl: WebGL2RenderingContext, texture: WebGLTexture, width: number, height: number) {
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader compile failed');
  return shader;
}
