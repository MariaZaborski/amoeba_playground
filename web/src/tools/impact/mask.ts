// The subject mask: which pixels belong to the things the impact light falls on. Computed on the CPU at a small
// size (MASK_LONG_SIDE), once per still or once per clip frame, and drawn by the shader with linear filtering.
// 255 is subject, 0 is background.

export type MaskSource = 'auto' | 'background' | 'luma' | 'alpha' | 'all';

export interface MaskSettings {
  /** auto: alpha if the picture has transparency, else background. */
  source: MaskSource;
  /** background: how far (0..1) a colour may be from the border colour and still count as background. */
  tolerance: number;
  /** background: gaps in the line art up to this many mask pixels are closed before filling. */
  closeGaps: number;
  /** luma: pixels darker than this (0..1) are the subject; brighter ones with `lumaInvert`. */
  luma: number;
  lumaInvert: boolean;
}

export const DEFAULT_MASK: MaskSettings = { source: 'auto', tolerance: 0.15, closeGaps: 2, luma: 0.5, lumaInvert: false };

export const MASK_LONG_SIDE = 512;

export function maskSize(width: number, height: number, maxLong = MASK_LONG_SIDE): { width: number; height: number } {
  const scale = Math.min(1, maxLong / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** True if any pixel is noticeably transparent. */
export function hasTransparency(rgba: Uint8ClampedArray | Uint8Array): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 250) return true;
  return false;
}

const luminance = (rgba: ArrayLike<number>, i: number) => (0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]) / 255;

export function computeMask(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, s: MaskSettings): Uint8Array {
  const n = width * height;
  const out = new Uint8Array(n);
  const source = s.source === 'auto' ? (hasTransparency(rgba) ? 'alpha' : 'background') : s.source;
  switch (source) {
    case 'all':
      out.fill(255);
      return out;
    case 'alpha':
      for (let p = 0; p < n; p++) out[p] = rgba[p * 4 + 3] >= 128 ? 255 : 0;
      return out;
    case 'luma':
      for (let p = 0; p < n; p++) {
        const dark = luminance(rgba, p * 4) < s.luma;
        out[p] = rgba[p * 4 + 3] >= 128 && dark !== s.lumaInvert ? 255 : 0;
      }
      return out;
    case 'background':
      return backgroundMask(rgba, width, height, s.tolerance, Math.max(0, Math.round(s.closeGaps)));
  }
}

/** The median colour of the opaque border pixels; white when the border is all transparent. */
export function borderColor(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): [number, number, number] {
  const channels: number[][] = [[], [], []];
  const take = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    if (rgba[i + 3] < 128) return;
    for (let c = 0; c < 3; c++) channels[c].push(rgba[i + c]);
  };
  for (let x = 0; x < width; x++) {
    take(x, 0);
    take(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    take(0, y);
    take(width - 1, y);
  }
  if (channels[0].length === 0) return [255, 255, 255];
  return channels.map((v) => v.sort((a, b) => a - b)[v.length >> 1]) as [number, number, number];
}

/**
 * Background is what connects to the picture's border through pixels close to the border colour (transparent pixels
 * always count). Everything it cannot reach, including the inside of closed line art, is the subject.
 */
function backgroundMask(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, tolerance: number, gap: number): Uint8Array {
  const n = width * height;
  const bg = borderColor(rgba, width, height);
  const limit = tolerance * 255;
  const passable = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    const near =
      Math.abs(rgba[i] - bg[0]) <= limit && Math.abs(rgba[i + 1] - bg[1]) <= limit && Math.abs(rgba[i + 2] - bg[2]) <= limit;
    passable[p] = rgba[i + 3] < 128 || near ? 1 : 0;
  }

  // Closing gaps: grow the lines by `gap`, fill, then grow the filled background back by `gap` (never into lines).
  const walls = gap > 0 ? dilate(invert(passable), width, height, gap) : invert(passable);
  const reached = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  const seed = (p: number) => {
    if (!walls[p] && !reached[p]) {
      reached[p] = 1;
      queue[tail++] = p;
    }
  };
  for (let x = 0; x < width; x++) {
    seed(x);
    seed((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    seed(y * width);
    seed(y * width + width - 1);
  }
  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    if (x > 0) seed(p - 1);
    if (x < width - 1) seed(p + 1);
    if (p >= width) seed(p - width);
    if (p < n - width) seed(p + width);
  }

  const background = gap > 0 ? dilate(reached, width, height, gap) : reached;
  const out = new Uint8Array(n);
  for (let p = 0; p < n; p++) out[p] = background[p] && passable[p] ? 0 : 255;
  return out;
}

function invert(a: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] ? 0 : 1;
  return out;
}

/** Square dilation of a 0/1 grid by radius r, as two running-max passes. */
function dilate(a: Uint8Array, width: number, height: number, r: number): Uint8Array {
  const tmp = new Uint8Array(a.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let v = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(width - 1, x + r) && !v; k++) v = a[row + k];
      tmp[row + x] = v;
    }
  }
  const out = new Uint8Array(a.length);
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      let v = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(height - 1, y + r) && !v; k++) v = tmp[k * width + x];
      out[y * width + x] = v;
    }
  }
  return out;
}
