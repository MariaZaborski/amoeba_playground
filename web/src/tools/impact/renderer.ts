import type { FrameParams } from '../../core/contract';
import { lookUniforms, type Look } from './look';
import type { Paint } from './paint';
import fragmentSource from './impact.frag?raw';
import toneSource from './tone.frag?raw';

/** What one frame needs besides its timeline parameters: the look and impact point of the impact that owns it. */
export interface DrawOptions {
  look: Look;
  /** The point the light of a light or shadow frame comes from. */
  lightCenter: [number, number];
  showMask?: boolean;
  /** Only the lines, on a transparent background, for the lines-only PNG. */
  linesOnly?: boolean;
}

export interface Renderer {
  /** The longest side the graphics card can draw at. */
  readonly maxSide: number;
  /** A new picture: sizes the canvas to it. Transparent pixels are shown on white, or on the background. */
  setImage(image: TexImageSource & { width: number; height: number }): void;
  /**
   * What to draw behind a transparent picture, or null for white. With a background the lines pass behind the
   * picture's opaque pixels. For stills: a clip's frames replace the picture without it.
   */
  setBackground(paint: ((ctx: OffscreenCanvasRenderingContext2D, width: number, height: number) => void) | null): void;
  /** The next frame of a clip, the same size as the picture given to setImage. */
  setFrame(image: TexImageSource): void;
  /** The subject mask, one byte per pixel (any size; it is stretched over the picture). */
  setMask(mask: Uint8Array, width: number, height: number): void;
  setPaint(paint: Paint): void;
  draw(frame: FrameParams, options: DrawOptions): void;
  dispose(): void;
}

const VERTEX_SOURCE = `#version 300 es
out vec2 v_uv;
void main() {
  vec2 pos = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0; // one full-screen triangle
  v_uv = vec2(pos.x + 1.0, 1.0 - pos.y) * 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}`;

const FLASH_CODE = { none: 0, invert: 1, highContrast: 2, light: 3, shadow: 4 } as const;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader compile failed');
  return shader;
}

function link(gl: WebGL2RenderingContext, vertex: WebGLShader, fragment: string): WebGLProgram {
  const program = gl.createProgram()!;
  gl.attachShader(program, vertex);
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'link failed');
  return program;
}

function texture(gl: WebGL2RenderingContext, wrap: number): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return t;
}

export function createRenderer(canvas: HTMLCanvasElement | OffscreenCanvas): Renderer {
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, premultipliedAlpha: true }) as WebGL2RenderingContext | null;
  if (!gl) throw new Error('WebGL2 is not available');

  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX_SOURCE);
  const toneProgram = link(gl, vertex, toneSource);
  const finalProgram = link(gl, vertex, fragmentSource);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const uniforms = (program: WebGLProgram) => (name: string) => gl.getUniformLocation(program, name);
  const tu = uniforms(toneProgram);
  const fu = uniforms(finalProgram);

  // Texture units: 0 picture (flattened), 1 mask, 2 paint, 3 tone (pass 1 output), 4 the picture's own alpha.
  const imageTex = texture(gl, gl.MIRRORED_REPEAT);
  const maskTex = texture(gl, gl.CLAMP_TO_EDGE);
  const paintTex = texture(gl, gl.CLAMP_TO_EDGE);
  const toneTex = texture(gl, gl.MIRRORED_REPEAT);
  const cutoutTex = texture(gl, gl.MIRRORED_REPEAT);
  const toneFbo = gl.createFramebuffer();
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  // Until a mask and paint arrive: no subject, nothing painted.
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, maskTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, paintTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, imageTex);

  gl.useProgram(toneProgram);
  gl.uniform1i(tu('u_image'), 0);
  gl.uniform1i(tu('u_mask'), 1);
  gl.uniform1i(tu('u_paint'), 2);
  gl.useProgram(finalProgram);
  gl.uniform1i(fu('u_tone'), 3);
  gl.uniform1i(fu('u_mask'), 1);
  gl.uniform1i(fu('u_paint'), 2);
  gl.uniform1i(fu('u_cutout'), 4);

  let width = 0;
  let height = 0;
  let picture: (TexImageSource & { width: number; height: number }) | null = null;
  let background: ((ctx: OffscreenCanvasRenderingContext2D, width: number, height: number) => void) | null = null;

  /** The picture over the background (or white), into the picture texture; compositing here keeps it out of the shader. */
  function flatten() {
    if (!picture) return;
    const flat = new OffscreenCanvas(width, height);
    const ctx = flat.getContext('2d')!;
    if (background) background(ctx, width, height);
    else {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(picture as CanvasImageSource, 0, 0);
    upload(flat);
  }

  function upload(image: TexImageSource) {
    gl!.activeTexture(gl!.TEXTURE0);
    gl!.bindTexture(gl!.TEXTURE_2D, imageTex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, image);
  }

  const maxSide = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;

  return {
    maxSide,
    setImage(image) {
      if (image.width > maxSide || image.height > maxSide) throw new Error(`image is larger than this GPU's ${maxSide}px texture limit`);
      picture = image;
      width = canvas.width = image.width;
      height = canvas.height = image.height;
      // A browser short of memory may give less than it was asked for, which would cut the picture off.
      if (gl.drawingBufferWidth < width || gl.drawingBufferHeight < height) throw new Error('no room for a picture this large');
      flatten();
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, cutoutTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);

      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, toneTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, toneFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, toneTex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
    },
    setBackground(paint) {
      background = paint;
      flatten();
    },
    setFrame(image) {
      upload(image);
    },
    setMask(mask, w, h) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, maskTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, mask);
    },
    setPaint(paint) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, paintTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, paint.width, paint.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, paint.rgba);
    },
    draw(frame, options) {
      if (!width) return;
      const look = lookUniforms(options.look);
      const flash = FLASH_CODE[frame.flash];

      // Pass 1: the picture, or its light / shadow version, into the tone texture.
      gl.bindFramebuffer(gl.FRAMEBUFFER, toneFbo);
      gl.useProgram(toneProgram);
      gl.uniform2f(tu('u_size'), width, height);
      gl.uniform1i(tu('u_style'), flash);
      gl.uniform2f(tu('u_center'), options.lightCenter[0], options.lightCenter[1]);
      gl.uniform1ui(tu('u_seed'), frame.lines.seed >>> 0);
      gl.uniform1i(tu('u_cone'), look.cone);
      gl.uniform2f(tu('u_direction'), look.direction[0], look.direction[1]);
      gl.uniform1f(tu('u_halfSpreadCos'), look.halfSpreadCos);
      gl.uniform1f(tu('u_rim'), look.rim);
      gl.uniform1f(tu('u_reach'), look.reach);
      gl.uniform1f(tu('u_glow'), look.glow);
      gl.uniform1i(tu('u_castShadows'), look.castShadows);
      gl.uniform1f(tu('u_shade'), look.shade);
      gl.uniform1f(tu('u_lineDetail'), look.lineDetail);
      gl.uniform3f(tu('u_dark'), ...look.dark);
      gl.uniform3f(tu('u_light'), ...look.light);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Pass 2: camera, smear, lines and flashes onto the canvas.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, toneTex);
      gl.useProgram(finalProgram);
      gl.uniform2f(fu('u_size'), width, height);
      gl.uniform2f(fu('u_shake'), frame.shake[0], frame.shake[1]);
      gl.uniform1f(fu('u_zoom'), frame.zoom);
      gl.uniform1i(fu('u_flash'), flash);
      gl.uniform1f(fu('u_linesAmount'), frame.lines.kind === 'none' ? 0 : frame.lines.amount);
      gl.uniform2f(fu('u_linesCenter'), frame.lines.center[0], frame.lines.center[1]);
      gl.uniform1f(fu('u_linesPhase'), frame.lines.phase);
      gl.uniform1ui(fu('u_linesSeed'), frame.lines.seed >>> 0);
      gl.uniform1ui(fu('u_linesSteadySeed'), frame.lines.steadySeed >>> 0);
      gl.uniform1f(fu('u_linesTravel'), frame.lines.travel);
      gl.uniform1i(fu('u_linesShape'), look.lines);
      gl.uniform1f(fu('u_linesLength'), look.lineLength);
      gl.uniform1f(fu('u_smearAmount'), frame.smear.amount);
      gl.uniform2f(fu('u_smearCenter'), frame.smear.center[0], frame.smear.center[1]);
      gl.uniform1f(fu('u_smearScale'), look.smear);
      gl.uniform1i(fu('u_cone'), look.cone);
      gl.uniform2f(fu('u_direction'), look.direction[0], look.direction[1]);
      gl.uniform1f(fu('u_halfSpreadCos'), look.halfSpreadCos);
      gl.uniform3f(fu('u_dark'), ...look.dark);
      gl.uniform3f(fu('u_light'), ...look.light);
      gl.uniform1i(fu('u_showMask'), options.showMask ? 1 : 0);
      gl.uniform1i(fu('u_linesOnly'), options.linesOnly ? 1 : 0);
      gl.uniform1i(fu('u_behind'), background ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      for (const t of [imageTex, maskTex, paintTex, toneTex, cutoutTex]) gl.deleteTexture(t);
      gl.deleteFramebuffer(toneFbo);
      gl.deleteProgram(toneProgram);
      gl.deleteProgram(finalProgram);
      gl.deleteVertexArray(vao);
      gl.getExtension('WEBGL_lose_context')?.loseContext(); // free the context now; browsers cap how many exist
    },
  };
}
