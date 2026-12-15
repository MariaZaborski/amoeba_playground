// What sits behind a transparent character: nothing (white, as before), a solid colour, a gradient or the user's
// own image. The renderer puts the character over it, and the lines pass between the two.

export type BackgroundKind = 'none' | 'color' | 'gradient' | 'image';
export type GradientShape = 'vertical' | 'horizontal' | 'radial';

export interface BackgroundSettings {
  kind: BackgroundKind;
  /** color: the fill, as #rrggbb. */
  color: string;
  /** gradient: from the top, the left or the center, to the bottom, the right or the corners. */
  from: string;
  to: string;
  shape: GradientShape;
}

export const DEFAULT_BACKGROUND: BackgroundSettings = { kind: 'none', color: '#f2e6c9', from: '#fff4d6', to: '#e8433a', shape: 'radial' };

/** Whether anything is drawn behind the character. An image background needs its image loaded. */
export function backgroundActive(s: BackgroundSettings, hasImage: boolean): boolean {
  return s.kind !== 'none' && (s.kind !== 'image' || hasImage);
}

/** Where an image goes to cover a frame: scaled to fill it, centered, the overflow cropped evenly. */
export function coverRect(srcW: number, srcH: number, dstW: number, dstH: number): { x: number; y: number; width: number; height: number } {
  const scale = Math.max(dstW / srcW, dstH / srcH);
  const width = srcW * scale;
  const height = srcH * scale;
  return { x: (dstW - width) / 2, y: (dstH - height) / 2, width, height };
}

export type GradientGeometry = { kind: 'linear'; x0: number; y0: number; x1: number; y1: number } | { kind: 'radial'; x: number; y: number; r: number };

export function gradientGeometry(shape: GradientShape, width: number, height: number): GradientGeometry {
  if (shape === 'vertical') return { kind: 'linear', x0: 0, y0: 0, x1: 0, y1: height };
  if (shape === 'horizontal') return { kind: 'linear', x0: 0, y0: 0, x1: width, y1: 0 };
  return { kind: 'radial', x: width / 2, y: height / 2, r: Math.hypot(width / 2, height / 2) };
}

/** Draws the background over the whole of a 2D context. Assumes backgroundActive. */
export function paintBackground(
  ctx: OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  s: BackgroundSettings,
  image: (CanvasImageSource & { width: number; height: number }) | null,
): void {
  if (s.kind === 'image' && image) {
    const r = coverRect(image.width, image.height, width, height);
    ctx.drawImage(image, r.x, r.y, r.width, r.height);
    return;
  }
  if (s.kind === 'gradient') {
    const g = gradientGeometry(s.shape, width, height);
    const fill = g.kind === 'linear' ? ctx.createLinearGradient(g.x0, g.y0, g.x1, g.y1) : ctx.createRadialGradient(g.x, g.y, 0, g.x, g.y, g.r);
    fill.addColorStop(0, s.from);
    fill.addColorStop(1, s.to);
    ctx.fillStyle = fill;
  } else {
    ctx.fillStyle = s.color;
  }
  ctx.fillRect(0, 0, width, height);
}
