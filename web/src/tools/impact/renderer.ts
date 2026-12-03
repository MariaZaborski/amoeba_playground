import type { FrameParams } from '../../core/contract';
import fragmentSource from './impact.frag?raw';

export interface Renderer {
  setImage(image: ImageBitmap): void;
  draw(frame: FrameParams): void;
  dispose(): void;
}

const VERTEX_SOURCE = `#version 300 es
out vec2 v_uv;
void main() {
  vec2 pos = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0; // one full-screen triangle
  v_uv = vec2(pos.x + 1.0, 1.0 - pos.y) * 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}`;

const FLASH_CODE = { none: 0, invert: 1, highContrast: 2 } as const;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader compile failed');
  return shader;
}

export function createRenderer(canvas: HTMLCanvasElement | OffscreenCanvas): Renderer {
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, premultipliedAlpha: true }) as WebGL2RenderingContext | null;
  if (!gl) throw new Error('WebGL2 is not available');

  const program = gl.createProgram()!;
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX_SOURCE));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'link failed');
  gl.useProgram(program);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const u = (name: string) => gl.getUniformLocation(program, name);
  const loc = {
    size: u('u_size'), shake: u('u_shake'), zoom: u('u_zoom'), flash: u('u_flash'),
    linesAmount: u('u_linesAmount'), linesCenter: u('u_linesCenter'), linesPhase: u('u_linesPhase'), linesSeed: u('u_linesSeed'),
  };

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
  let hasImage = false;

  return {
    setImage(image) {
      const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
      if (image.width > max || image.height > max) throw new Error(`image is larger than this GPU's ${max}px texture limit`);
      // The demo shows transparent pictures on white; compositing once here keeps alpha handling out of the shader.
      const flat = new OffscreenCanvas(image.width, image.height);
      const ctx = flat.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, image.width, image.height);
      ctx.drawImage(image, 0, 0);
      canvas.width = image.width;
      canvas.height = image.height;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, flat);
      gl.viewport(0, 0, image.width, image.height);
      gl.uniform2f(loc.size, image.width, image.height);
      hasImage = true;
    },
    draw(frame) {
      if (!hasImage) return;
      gl.uniform2f(loc.shake, frame.shake[0], frame.shake[1]);
      gl.uniform1f(loc.zoom, frame.zoom);
      gl.uniform1i(loc.flash, FLASH_CODE[frame.flash]);
      gl.uniform1f(loc.linesAmount, frame.lines.kind === 'none' ? 0 : frame.lines.amount);
      gl.uniform2f(loc.linesCenter, frame.lines.center[0], frame.lines.center[1]);
      gl.uniform1f(loc.linesPhase, frame.lines.phase);
      gl.uniform1ui(loc.linesSeed, frame.lines.seed >>> 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
      gl.deleteVertexArray(vao);
      gl.getExtension('WEBGL_lose_context')?.loseContext(); // free the context now; browsers cap how many exist
    },
  };
}
