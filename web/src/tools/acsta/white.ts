// The picture of where white may go behind a drawing: alpha 255 where it may, 0 where the brush took it away.

/** Its longer side. A brush needs no more, and the files scale it up. */
export const MASK_SIDE = 1024;

export function maskSize(art: { width: number; height: number }): { width: number; height: number } {
  const k = Math.min(1, MASK_SIDE / Math.max(art.width, art.height));
  return { width: Math.max(1, Math.round(art.width * k)), height: Math.max(1, Math.round(art.height * k)) };
}

/** White everywhere, for a drawing. */
export function emptyMask(art: { width: number; height: number }): OffscreenCanvas {
  const { width, height } = maskSize(art);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  return canvas;
}

/** The mask as the print module takes it, one byte per pixel, top row first. */
export function maskBytes(mask: OffscreenCanvas): Uint8Array {
  const { data } = mask.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, mask.width, mask.height);
  return Uint8Array.from({ length: mask.width * mask.height }, (_, i) => data[4 * i + 3]);
}
