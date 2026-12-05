// Still-image input: which files are accepted, how they are sized, and how they are decoded.

const STILL_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export const MAX_LONG_SIDE = 1920;

export function acceptStill(mimeType: string): boolean {
  return STILL_TYPES.has(mimeType);
}

const even = (x: number) => Math.max(2, Math.floor(x / 2) * 2);

/** Working size: never larger than maxLong on the longer side, aspect kept, both sides even (H.264 needs it) and at least 2. */
export function fitWithin(width: number, height: number, maxLong = MAX_LONG_SIDE): { width: number; height: number } {
  const scale = Math.min(1, maxLong / Math.max(width, height));
  return { width: even(Math.round(width * scale)), height: even(Math.round(height * scale)) };
}

/** The first file of a drop, a paste or a file input change, if any. */
export function fileFromEvent(e: DragEvent | ClipboardEvent | Event): File | null {
  if ('dataTransfer' in e && e.dataTransfer) return e.dataTransfer.files[0] ?? null;
  if ('clipboardData' in e && e.clipboardData) return e.clipboardData.files[0] ?? null;
  const input = e.target as HTMLInputElement | null;
  return input?.files?.[0] ?? null;
}

/** Decodes a still at its working size, keeping alpha. */
export async function decodeStill(file: File): Promise<ImageBitmap> {
  const full = await createImageBitmap(file);
  const size = fitWithin(full.width, full.height);
  if (size.width === full.width && size.height === full.height) return full;
  try {
    return await createImageBitmap(full, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' });
  } finally {
    full.close();
  }
}
