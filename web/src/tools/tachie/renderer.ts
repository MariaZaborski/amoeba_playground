// Draws Living Tachie on the GPU, in two steps: the drawing of the moment at its own size (compose.frag), made again
// only when an eye or the mouth changes, and then that drawing moved (warp.frag).
import type { Lid, TachieFrame, TachiePart } from '../../core/contract';
import composeSource from './compose.frag?raw';
import { RISE, SWAY, TILT, WIDEN, type Pose } from './motion';
import warpSource from './warp.frag?raw';

/** A variant of the base and where it differs. */
export interface Variant { picture: ImageBitmap; mask: Uint8Array; parts: TachiePart[] }
/** One expression: the base and what the artist drew of its eyes and mouth. All have the base's size. */
export interface Drawings { base: ImageBitmap; closed?: Variant; halfClosed?: Variant; open?: Variant; halfOpen?: Variant }

/** How the drawing moves and what part of it shows. */
export interface View {
  pose: Pose;
  wave: number;
  frame: { x: number; y: number; width: number; height: number };
}

export interface TachieRenderer {
  /** One byte per pixel at `width` × `height`: how freely each place sways. Null: nothing does. */
  setWeights(weights: { data: Uint8Array; width: number; height: number } | null): void;
  /** Draws into the canvas, which gets the size `width` × `height`. */
  draw(drawings: Drawings, moment: TachieFrame, view: View, width: number, height: number): void;
  /** Frees what is kept for an expression that is no longer open. */
  forget(drawings: Drawings): void;
  onLost(cb: () => void): void;
  onRestored(cb: () => void): void;
  dispose(): void;
}

const VERTEX = `#version 300 es
out vec2 vAt;
uniform bool uFlip;
void main() {
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
  vAt = vec2(p.x, uFlip ? 1.0 - p.y : p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/** How far a pressed eye or mouth closes. */
const PRESS = 0.5;
const MAX_PARTS = 8;

export function createRenderer(canvas: HTMLCanvasElement | OffscreenCanvas): TachieRenderer | null {
  const context = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true }) as WebGL2RenderingContext | null;
  if (!context) return null;
  const gl = context;

  type Program = { program: WebGLProgram; at: (name: string) => WebGLUniformLocation | null };
  let programs: { compose: Program; warp: Program };
  let textures = new Map<object, WebGLTexture>(); // by picture or mask
  let weights: WebGLTexture;
  let still: { data: Uint8Array; width: number; height: number } | null = null;
  let composed: { texture: WebGLTexture; target: WebGLFramebuffer; width: number; height: number; base: ImageBitmap; key: string } | null = null;

  function link(fragment: string): Program {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    const known = new Map<string, WebGLUniformLocation | null>();
    return { program, at: (name) => (known.has(name) || known.set(name, gl.getUniformLocation(program, name)), known.get(name)!) };
  }

  function texture(): WebGLTexture {
    const made = gl.createTexture();
    gl.activeTexture(gl.TEXTURE7); // away from the ones being bound for a drawing
    gl.bindTexture(gl.TEXTURE_2D, made);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    return made;
  }

  function start() {
    programs = { compose: link(composeSource), warp: link(warpSource) };
    textures = new Map();
    composed = null;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    weights = texture();
    setWeights(still);
  }

  function setWeights(next: typeof still) {
    still = next;
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, weights);
    const { data, width, height } = next ?? { data: new Uint8Array(1), width: 1, height: 1 };
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, data);
  }

  function pictureTexture(picture: ImageBitmap): WebGLTexture {
    let made = textures.get(picture);
    if (!made) {
      made = texture();
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, picture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      textures.set(picture, made);
    }
    return made;
  }

  function maskTexture(v: Variant): WebGLTexture {
    let made = textures.get(v.mask);
    if (!made) {
      made = texture();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, v.picture.width, v.picture.height, 0, gl.RED, gl.UNSIGNED_BYTE, v.mask);
      textures.set(v.mask, made);
    }
    return made;
  }

  function bind(p: Program, unit: number, name: string, value: WebGLTexture) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, value);
    gl.uniform1i(p.at(name), unit);
  }

  /** The drawing for a state of the eyes or mouth, and whether it has to be pressed to get there. */
  function choose(lid: Lid, half: Variant | undefined, full: Variant | undefined): { variant: Variant; pressed: boolean } | null {
    if (lid === 'rest') return null;
    if (lid === 'half' && half) return { variant: half, pressed: false };
    // An artist who drew only the half shape gets a smaller movement.
    return full ? { variant: full, pressed: lid === 'half' } : half ? { variant: half, pressed: false } : null;
  }

  function compose(d: Drawings, eyes: Lid, mouth: Lid) {
    const { width, height } = d.base;
    if (composed && (composed.width !== width || composed.height !== height)) {
      gl.deleteTexture(composed.texture);
      gl.deleteFramebuffer(composed.target);
      composed = null;
    }
    if (!composed) {
      const made = texture();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const target = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, made, 0);
      composed = { texture: made, target, width, height, base: d.base, key: '' };
    }
    const [e, m] = [choose(eyes, d.halfClosed, d.closed), choose(mouth, d.halfOpen, d.open)];
    const key = `${eyes} ${mouth}`;
    const variants = [d.closed, d.halfClosed, d.open, d.halfOpen];
    const drawn = `${key} ${variants.map((v) => (v ? 1 : 0)).join('')}`;
    if (composed.base === d.base && composed.key === drawn) return;
    Object.assign(composed, { base: d.base, key: drawn });

    const p = programs.compose;
    gl.useProgram(p.program);
    bind(p, 0, 'uBase', pictureTexture(d.base));
    for (const [name, chosen, unit] of [['Eye', e, 1], ['Mouth', m, 3]] as const) {
      const plural = name === 'Eye' ? 'Eyes' : name;
      gl.uniform1i(p.at(`u${plural}On`), chosen ? 1 : 0);
      bind(p, unit, `u${plural}`, chosen ? pictureTexture(chosen.variant.picture) : pictureTexture(d.base));
      bind(p, unit + 1, `u${plural}Mask`, chosen ? maskTexture(chosen.variant) : weights);
      const parts = chosen?.pressed ? chosen.variant.parts.slice(0, MAX_PARTS) : [];
      gl.uniform1i(p.at(`u${name}Parts`), parts.length);
      if (!parts.length) continue;
      gl.uniform4fv(p.at(`u${name}Box`), parts.flatMap(({ box }) => box));
      gl.uniform1fv(p.at(`u${name}Line`), parts.map(({ line }) => line));
    }
    gl.uniform2f(p.at('uSize'), width, height);
    gl.uniform1f(p.at('uPress'), PRESS);
    gl.uniform1i(p.at('uFlip'), 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, composed.target);
    gl.viewport(0, 0, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const free = (key: object | undefined) => {
    const made = key && textures.get(key);
    if (made) gl.deleteTexture(made);
    if (key) textures.delete(key);
  };

  start();
  const lost = new Set<() => void>();
  const restored = new Set<() => void>();
  const onLost = (e: Event) => (e.preventDefault(), lost.forEach((cb) => cb()));
  const onRestored = () => (start(), restored.forEach((cb) => cb()));
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  return {
    setWeights,
    draw(d, moment, { pose, wave, frame }, width, height) {
      if (gl.isContextLost()) return;
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
      compose(d, moment.eyes, moment.mouth);
      const p = programs.warp;
      gl.useProgram(p.program);
      bind(p, 0, 'uDrawing', composed!.texture);
      bind(p, 1, 'uWeights', weights);
      gl.uniform2f(p.at('uSize'), d.base.width, d.base.height);
      gl.uniform4f(p.at('uFrame'), frame.x, frame.y, frame.width, frame.height);
      gl.uniform2f(p.at('uStep'), frame.width / width, frame.height / height);
      gl.uniform1f(p.at('uHead'), pose.head);
      gl.uniform1f(p.at('uAxis'), pose.axis);
      gl.uniform1f(p.at('uShoulders'), pose.shoulders);
      gl.uniform1f(p.at('uWaist'), pose.waist);
      gl.uniform1f(p.at('uChestRise'), moment.breath * RISE * pose.unit);
      gl.uniform1f(p.at('uHeadRise'), moment.head * RISE * pose.unit);
      gl.uniform1f(p.at('uWiden'), moment.breath * WIDEN);
      gl.uniform1f(p.at('uTilt'), moment.lean * TILT);
      gl.uniform1f(p.at('uSway'), still ? wave * SWAY * pose.unit : 0);
      gl.uniform1f(p.at('uPhase'), moment.wave);
      gl.uniform1i(p.at('uFlip'), 1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    forget(d) {
      free(d.base);
      for (const v of [d.closed, d.halfClosed, d.open, d.halfOpen]) (free(v?.picture), free(v?.mask));
      if (composed) composed.key = '';
    },
    onLost: (cb) => void lost.add(cb),
    onRestored: (cb) => void restored.add(cb),
    dispose() {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
