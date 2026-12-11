// Hand-painted corrections to the subject mask, at mask size. Three layers: add (always subject), remove (never
// subject) and protect (the impact leaves these pixels as they are). Packed into RGBA for the shader: r add,
// g remove, b protect.

export type Brush = 'add' | 'remove' | 'protect' | 'erase';

export interface Paint {
  readonly width: number;
  readonly height: number;
  /** r add, g remove, b protect, a 255; ready for texImage2D. */
  readonly rgba: Uint8Array;
  /** Stamps a round brush along the segment from (x0, y0) to (x1, y1), in 0..1 picture coordinates. */
  stroke(brush: Brush, x0: number, y0: number, x1: number, y1: number, radius: number): void;
  clear(): void;
  isEmpty(): boolean;
}

const CHANNEL: Record<Exclude<Brush, 'erase'>, number> = { add: 0, remove: 1, protect: 2 };

export function createPaint(width: number, height: number): Paint {
  const rgba = new Uint8Array(width * height * 4);
  const clear = () => {
    rgba.fill(0);
    for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  };
  clear();

  /** radius is a fraction of the picture's longer side. */
  function stamp(brush: Brush, cx: number, cy: number, radius: number) {
    const r = radius * Math.max(width, height);
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(width - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(height - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if (dx * dx + dy * dy > r * r) continue;
        const i = (y * width + x) * 4;
        if (brush === 'erase') {
          rgba[i] = rgba[i + 1] = rgba[i + 2] = 0;
        } else {
          rgba[i + CHANNEL[brush]] = 255;
          if (brush === 'add') rgba[i + 1] = 0; // add and remove undo each other
          if (brush === 'remove') rgba[i] = 0;
        }
      }
    }
  }

  return {
    width,
    height,
    rgba,
    stroke(brush, ax, ay, bx, by, radius) {
      const x0 = ax * width;
      const y0 = ay * height;
      const x1 = bx * width;
      const y1 = by * height;
      const step = Math.max(1, (radius * Math.max(width, height)) / 3);
      const count = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step));
      for (let k = 0; k <= count; k++) stamp(brush, x0 + ((x1 - x0) * k) / count, y0 + ((y1 - y0) * k) / count, radius);
    },
    clear,
    isEmpty() {
      for (let i = 0; i < rgba.length; i += 4) if (rgba[i] || rgba[i + 1] || rgba[i + 2]) return false;
      return true;
    },
  };
}
