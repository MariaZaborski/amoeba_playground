// The drawing as the acrylic needs it: cropped to what is visible, with its alpha on the grid the plate is cut on.

/** Cells on the longer side of the plate's grid (contract/README.md, "Plate"). */
export const GRID_CELLS = 440;

/** Alpha from which a pixel is part of the drawing: 10%, so that soft shadows stay on the piece. */
const VISIBLE = 26;

export interface Drawing {
  /** The drawing cropped to its visible pixels, at the size it was opened. */
  art: OffscreenCanvas;
  /** One byte per cell, top row first. */
  alpha: Uint8Array;
  gridWidth: number;
  gridHeight: number;
  /** Nothing is transparent, so the piece is a rectangle. */
  opaque: boolean;
}

export function alphaBounds(rgba: Uint8ClampedArray, width: number, height: number): { x: number; y: number; width: number; height: number; opaque: boolean } | null {
  let [left, right, top, bottom] = [width, -1, height, -1];
  let opaque = true;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[4 * (y * width + x) + 3] < VISIBLE) {
        opaque = false;
        continue;
      }
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1, opaque };
}

/** The grid for a drawing whose longer side is `sizeMm`. */
export function gridSize(width: number, height: number, sizeMm: number): { width: number; height: number; mmPerCell: number } {
  const longer = Math.max(width, height);
  const cells = (side: number) => Math.max(1, Math.round((side / longer) * GRID_CELLS));
  return { width: cells(width), height: cells(height), mmPerCell: sizeMm / GRID_CELLS };
}

/** Crops the picture and samples its alpha; null when nothing in it is visible. */
export function prepareDrawing(image: ImageBitmap): Drawing | null {
  const whole = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true })!;
  whole.drawImage(image, 0, 0);
  const bounds = alphaBounds(whole.getImageData(0, 0, image.width, image.height).data, image.width, image.height);
  if (!bounds) return null;

  const { x, y, width, height, opaque } = bounds;
  const art = new OffscreenCanvas(width, height);
  art.getContext('2d')!.drawImage(image, x, y, width, height, 0, 0, width, height);

  const grid = gridSize(width, height, 100);
  const small = new OffscreenCanvas(grid.width, grid.height).getContext('2d', { willReadFrequently: true })!;
  small.imageSmoothingQuality = 'high';
  small.drawImage(art, 0, 0, grid.width, grid.height);
  const alpha = small.getImageData(0, 0, grid.width, grid.height).data.filter((_, i) => i % 4 === 3);
  return { art, alpha: new Uint8Array(alpha), gridWidth: grid.width, gridHeight: grid.height, opaque };
}
