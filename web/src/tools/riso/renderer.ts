// The riso preview: a separation pass into a coverage texture, then a print pass per frame. The shaders only
// draw; plate drift, grain seeds, creases and the torn corner come from risoFrames.
import type { PlateParams, RisoResult } from '../../core/contract';
import { inkHex, linearRgb, paperHex } from './inks';
import { activeInks, inksInUse, lastInk, linePlateIndex, screenAngles, type RisoProject } from './project';
import commonSource from './common.glsl?raw';
import separateSource from './separate.frag?raw';
import printSource from './print.frag?raw';

export type RisoFrames = Extract<RisoResult, { ok: true }>;

/** One print at a size of its own, with its lines from the picture at the picture's. */
export interface Still { size: { width: number; height: number }; picture: ImageBitmap }

export interface RisoRenderer {
  readonly canvas: HTMLCanvasElement;
  /** The longest side the graphics card can draw at. */
  readonly maxSide: number;
  /** Uploads a picture at the working size; call separate after it. */
  setPicture(source: TexImageSource, width: number, height: number): void;
  /** Splits the picture into the project's inks; again after an ink or line-plate change. */
  separate(p: RisoProject): void;
  draw(p: RisoProject, frames: RisoFrames, frame: number, view: 'print' | 'original', still?: Still): void;
  onLost(cb: () => void): void;
  onRestored(cb: () => void): void;
}

/** Drift and screen sizes are in reference pixels, for a picture whose long side is this. */
const REFERENCE_LONG_SIDE = 1200;
const COVERAGE_LONG_SIDE = 1024;

const BACKGROUNDS: Record<RisoProject['background'], { hex: string; alpha: number }> = {
  crop: { hex: '#000000', alpha: 0 },
  table: { hex: '#2b2a28', alpha: 1 },
  grey: { hex: '#d9d8d4', alpha: 1 },
  transparent: { hex: '#000000', alpha: 0 },
};

/** The canvas around a page: a margin of 5% of the long side, none when cropped. */
/**
 * Where the print pass samples plate i: a 3x2 matrix (column-major, for a GLSL mat3x2) taking a page point to the
 * plate point drawn there, both in canvas pixels, y-up. It undoes the contract's placement, which in page pixels,
 * y-down, is `centre + stretch · R(rotation) · (p - centre) + offset · scale`, R turning clockwise on the page.
 */
export function plateSampling(plate: PlateParams, scale: number, page: { width: number; height: number }): number[] {
  const [cx, cy] = [page.width / 2, page.height / 2];
  const [ox, oy] = [plate.offset[0] * scale, plate.offset[1] * scale];
  const c = Math.cos(plate.rotation) / plate.stretch;
  const s = Math.sin(plate.rotation) / plate.stretch;
  // y-down: p = A · (q - centre - offset) + centre, with A = R(-rotation) / stretch = [[c, s], [-s, c]].
  // Flipping y on both sides (y -> height - y) gives, y-up, the linear part [[c, -s], [s, c]].
  const [dx, dy] = [-cx - ox, -cy - oy]; // q - centre - offset, before the flip, for q = 0
  const tx = c * dx + s * dy + cx;
  const ty = -s * dx + c * dy + cy;
  // y-up q = (x, y) is y-down (x, height - y); the result's y is flipped back.
  return [c, s, -s, c, tx + s * page.height, page.height - (ty + c * page.height)];
}

export function outputSize(page: { width: number; height: number }, background: RisoProject['background']) {
  const pad = background === 'crop' ? 0 : Math.round(0.05 * Math.max(page.width, page.height));
  return { width: page.width + 2 * pad, height: page.height + 2 * pad, pad };
}

/** The coverage texture: the page fitted within 1024 px on the long side, each side at least 1. */
export function coverageSize(width: number, height: number) {
  const k = Math.min(1, COVERAGE_LONG_SIDE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

const VERTEX_SOURCE = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); // one full-screen triangle
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const fragment = (body: string) => `#version 300 es\n${commonSource}\n${body}`;

/** Corners of the contract (y-down: 0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left) in y-up page pixels. */
function cornerPoint(corner: number, w: number, h: number): [number, number] {
  return [[0, h], [w, h], [w, 0], [0, 0]][corner] as [number, number];
}

/**
 * The torn corner for the print pass: its corner point (page pixels, y-up) and size in pixels. With none, the size
 * puts the cut and its rim farther away than any point of the page.
 */
export function cornerTear(torn: { corner: number; size: number } | null, w: number, h: number): { point: [number, number]; size: number } {
  return torn ? { point: cornerPoint(torn.corner, w, h), size: torn.size * Math.min(w, h) } : { point: [0, 0], size: -2 * (w + h) };
}

interface Gpu {
  separateProgram: WebGLProgram;
  printProgram: WebGLProgram;
  pictureTex: WebGLTexture;
  coverageTex: WebGLTexture;
  framebuffer: WebGLFramebuffer;
}

export function createRenderer(canvas: HTMLCanvasElement): RisoRenderer | null {
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, premultipliedAlpha: true }) as WebGL2RenderingContext | null;
  if (!gl) return null;

  const lostCallbacks: (() => void)[] = [];
  const restoredCallbacks: (() => void)[] = [];
  let gpu: Gpu | null = tryBuild(gl);
  if (!gpu) return null; // a driver that cannot compile our shaders is treated like no WebGL2
  let lost = false;
  let page = { width: 0, height: 0 };
  let picture: OffscreenCanvas | null = null; // kept to rebuild the textures after a context loss
  let separated: RisoProject | null = null;

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); // allows the restore
    lost = true;
    gpu = null;
    lostCallbacks.forEach((cb) => cb());
  });
  canvas.addEventListener('webglcontextrestored', () => {
    gpu = tryBuild(gl);
    if (!gpu) return; // still lost: the page keeps showing the notice
    lost = false;
    if (picture) upload(gpu, picture);
    if (separated) runSeparation(gpu, separated);
    restoredCallbacks.forEach((cb) => cb());
  });

  function uploadPicture(g: Gpu, source: OffscreenCanvas) {
    gl!.pixelStorei(gl!.UNPACK_FLIP_Y_WEBGL, true); // y-up, like gl_FragCoord
    gl!.pixelStorei(gl!.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); // so filtering never blends in the colour of clear pixels
    gl!.bindTexture(gl!.TEXTURE_2D, g.pictureTex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, source);
  }

  function upload(g: Gpu, source: OffscreenCanvas) {
    uploadPicture(g, source);
    const c = coverageSize(page.width, page.height);
    gl!.bindTexture(gl!.TEXTURE_2D, g.coverageTex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA8, c.width, c.height, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, null);
  }

  function runSeparation(g: Gpu, p: RisoProject) {
    const c = coverageSize(page.width, page.height);
    const u = (name: string) => gl!.getUniformLocation(g.separateProgram, name);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, g.framebuffer);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, g.coverageTex, 0);
    gl!.viewport(0, 0, c.width, c.height);
    gl!.useProgram(g.separateProgram);
    gl!.activeTexture(gl!.TEXTURE0);
    gl!.bindTexture(gl!.TEXTURE_2D, g.pictureTex);
    gl!.uniform1i(u('u_picture'), 0);
    gl!.uniform2f(u('u_size'), c.width, c.height);
    setInks({ ...p, lineInk: null }, u); // the line ink has no part in the colours
    gl!.uniform1i(u('u_linePlate'), linePlateIndex(p));
    gl!.uniform1i(u('u_linesApart'), p.lineInk ? 1 : 0);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
  }

  function setInks(p: RisoProject, u: (name: string) => WebGLUniformLocation | null) {
    const inks = activeInks(p);
    const colours = new Float32Array(12);
    inks.forEach((id, i) => colours.set(linearRgb(inkHex(id)), i * 3));
    gl!.uniform3fv(u('u_ink'), colours);
    gl!.uniform1i(u('u_inks'), inks.length);
  }

  const maxSide = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;

  return {
    canvas,
    maxSide,
    setPicture(source, width, height) {
      page = { width, height };
      // WebGL2 guarantees 2048; the working size stays under 1920, but a device may report less than the page.
      const k = Math.min(1, maxSide / Math.max(width, height));
      picture = new OffscreenCanvas(Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k)));
      picture.getContext('2d')!.drawImage(source as CanvasImageSource, 0, 0, picture.width, picture.height);
      separated = null;
      if (gpu && !lost) upload(gpu, picture);
    },
    separate(p) {
      separated = p;
      if (gpu && !lost && picture) runSeparation(gpu, p);
    },
    draw(p, frames, frame, view, still) {
      if (!gpu || lost || !picture) return;
      const out = outputSize(page, p.background);
      const size = still?.size ?? out;
      if (canvas.width !== size.width) canvas.width = size.width;
      if (canvas.height !== size.height) canvas.height = size.height;
      const g = gpu;
      if (still) {
        // A browser short of memory may give less than it was asked for.
        if (gl.drawingBufferWidth < size.width || gl.drawingBufferHeight < size.height) throw new Error('no room for the full size');
        // The plates stay as they were split for the preview: only the lines are read from the picture here.
        const full = new OffscreenCanvas(still.picture.width, still.picture.height);
        full.getContext('2d')!.drawImage(still.picture, 0, 0);
        uploadPicture(g, full);
      }
      const u = (name: string) => gl.getUniformLocation(g.printProgram, name);
      const w = page.width;
      const h = page.height;
      const scale = Math.max(w, h) / REFERENCE_LONG_SIDE;

      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.useProgram(g.printProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, g.coverageTex);
      gl.uniform1i(u('u_coverage'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, g.pictureTex);
      gl.uniform1i(u('u_picture'), 1);

      gl.uniform2f(u('u_page'), w, h);
      gl.uniform1f(u('u_pad'), out.pad);
      gl.uniform2f(u('u_scale'), gl.drawingBufferWidth / out.width, gl.drawingBufferHeight / out.height);
      gl.uniform1i(u('u_view'), view === 'original' ? 1 : 0);
      setInks(p, u);
      const slots = inksInUse(p);
      gl.uniform1fv(u('u_density'), [0, 1, 2, 3].map((i) => (slots[i] ? p.density[slots[i].slot] : 0)));
      gl.uniform1i(u('u_linePlate'), linePlateIndex(p));
      gl.uniform3fv(u('u_paper'), linearRgb(paperHex(p.paper)));
      const bg = BACKGROUNDS[p.background];
      gl.uniform4f(u('u_background'), ...linearRgb(bg.hex), bg.alpha);
      gl.uniform1i(u('u_binding'), { none: 0, left: 1, right: 2 }[p.binding]);

      // Plates: reference pixels, y-down, into canvas pixels, y-up.
      const plates = frames.frames[frame % frames.frames.length]?.plates ?? [];
      const plate = (i: number) => plates[i] ?? { offset: [0, 0], rotation: 0, stretch: 1, grainSeed: 0 };
      gl.uniformMatrix3x2fv(u('u_plate'), false, [0, 1, 2, 3].flatMap((i) => plateSampling(plate(i), scale, page)));
      gl.uniform1uiv(u('u_grainSeed'), [0, 1, 2, 3].map((i) => plate(i).grainSeed));

      // Creases and the torn corner: page fractions, y-down, into page pixels, y-up.
      const creases = frames.creases.slice(0, 4);
      const points = new Float32Array(8);
      const normals = new Float32Array(8);
      const weights = new Float32Array(4);
      creases.forEach((c, k) => {
        points.set([c.point[0] * w, (1 - c.point[1]) * h], k * 2);
        normals.set([c.normal[0], -c.normal[1]], k * 2);
        weights[k] = c.weight;
      });
      gl.uniform1i(u('u_creases'), creases.length);
      gl.uniform2fv(u('u_creasePoint'), points);
      gl.uniform2fv(u('u_creaseNormal'), normals);
      gl.uniform1fv(u('u_creaseWeight'), weights);
      const tear = cornerTear(frames.tornCorner, w, h);
      gl.uniform2fv(u('u_cornerPoint'), tear.point);
      gl.uniform1f(u('u_cornerSize'), tear.size);

      gl.uniform1i(u('u_screen'), p.screen === 'dots' ? 1 : 0);
      gl.uniform1fv(u('u_screenAngle'), screenAngles(p).map((degrees) => (degrees * Math.PI) / 180));
      gl.uniform1f(u('u_cell'), p.screenSize * scale);
      gl.uniform1f(u('u_coverageScale'), p.coverage);
      gl.uniform1f(u('u_lineTexture'), p.lineTexture);
      gl.uniform1f(u('u_grain'), p.grain);
      gl.uniform1f(u('u_uneven'), p.uneven);
      gl.uniform1f(u('u_fibre'), p.fibre);
      gl.uniform1f(u('u_machine'), p.machine);
      gl.uniform1i(u('u_lastInk'), lastInk(p));
      gl.uniform1f(u('u_warp'), p.warp);
      gl.uniform1f(u('u_wrinkles'), p.wrinkles);
      gl.uniform1f(u('u_yellowing'), p.yellowing);
      gl.uniform1f(u('u_tears'), p.tears);
      gl.uniform1f(u('u_fade'), p.fade);
      gl.uniform1ui(u('u_seed'), p.seed >>> 0);
      gl.uniform1ui(u('u_wearSeed'), p.wearSeed >>> 0);

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (still) uploadPicture(g, picture);
    },
    onLost: (cb) => lostCallbacks.push(cb),
    onRestored: (cb) => restoredCallbacks.push(cb),
  };
}

function tryBuild(gl: WebGL2RenderingContext): Gpu | null {
  try {
    return build(gl);
  } catch {
    return null;
  }
}

function build(gl: WebGL2RenderingContext): Gpu {
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX_SOURCE);
  const program = (source: string) => {
    const p = gl.createProgram()!;
    gl.attachShader(p, vertex);
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fragment(source)));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link failed');
    return p;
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
  gl.bindVertexArray(gl.createVertexArray());
  return {
    separateProgram: program(separateSource),
    printProgram: program(printSource),
    pictureTex: texture(),
    coverageTex: texture(),
    framebuffer: gl.createFramebuffer()!,
  };
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader compile failed');
  return shader;
}
