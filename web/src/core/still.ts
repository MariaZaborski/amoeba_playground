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

/**
 * Reads an image's displayed size (EXIF orientation applied) from an <img>, which browsers load without
 * decoding the pixels until they are painted.
 */
export function probeSize(file: Blob): Promise<{ width: number; height: number }> {
  return new Promise((ok, fail) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      ok({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      fail(new Error('not a readable image'));
    };
    img.src = url;
  });
}

/** Decodes a still once, straight to its working size, keeping alpha, so a huge photo never exists at full size. */
export async function decodeStill(
  file: File,
  probe: (file: File) => Promise<{ width: number; height: number }> = probeSize,
): Promise<ImageBitmap> {
  const natural = await probe(file);
  const size = fitWithin(natural.width, natural.height);
  return createImageBitmap(file, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' });
}
