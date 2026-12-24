// The drawing as the acrylic needs it: cropped to what is visible, with its alpha on the grid the plate is cut on.

/** Cells on the longer side of the plate's grid (contract/README.md, "Plate"). */
export const GRID_CELLS = 440;
/** The same while a slider moves: the plate comes in half the time. */
export const QUICK_CELLS = 300;

/** Alpha from which a pixel is part of the drawing: 10%, so that soft shadows stay on the piece. */
const VISIBLE = 26;

export interface AlphaGrid {
  /** One byte per cell, top row first. */
  alpha: Uint8Array;
  gridWidth: number;
  gridHeight: number;
}

export interface Drawing {
  /** The drawing cropped to its visible pixels, at the size it was opened. */
  art: OffscreenCanvas;
  grid: AlphaGrid;
  quickGrid: AlphaGrid;
  /** Where the art was in the picture, as fractions of its sides. */
  crop: { x: number; y: number; width: number; height: number };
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

/** The grid of a drawing, with this many cells on its longer side. */
export function gridSize(width: number, height: number, cells: number): { width: number; height: number } {
  const longer = Math.max(width, height);
  const along = (side: number) => Math.max(1, Math.round((side / longer) * cells));
  return { width: along(width), height: along(height) };
}

/** A drawing's alpha on the grid. Each cell takes the most opaque pixel it covers, so that no speck gets lost. */
export function gridAlpha(rgba: Uint8ClampedArray, width: number, height: number, cells: number): AlphaGrid {
  const { width: gridWidth, height: gridHeight } = gridSize(width, height, cells);
  const alpha = new Uint8Array(gridWidth * gridHeight);
  const covered = (cell: number, side: number, along: number) => [Math.floor((cell * side) / along), Math.ceil(((cell + 1) * side) / along)];
  const columns = Array.from({ length: gridWidth }, (_, i) => covered(i, width, gridWidth));
  for (let j = 0; j < gridHeight; j++) {
    const [top, bottom] = covered(j, height, gridHeight);
    for (let i = 0; i < gridWidth; i++) {
      const [left, right] = columns[i];
      let most = 0;
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) most = Math.max(most, rgba[4 * (y * width + x) + 3]);
      }
      alpha[j * gridWidth + i] = most;
    }
  }
  return { alpha, gridWidth, gridHeight };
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
  const { data } = whole.getImageData(x, y, width, height);
  return { art, grid: gridAlpha(data, width, height, GRID_CELLS), quickGrid: gridAlpha(data, width, height, QUICK_CELLS), crop: { x: x / image.width, y: y / image.height, width: width / image.width, height: height / image.height }, opaque };
}
