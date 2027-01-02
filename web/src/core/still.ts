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

const LONGEST_STILL = 4096;
/** iPhones refuse canvases with more pixels than this. */
const MOST_PIXELS = 16_000_000;

/** The size a single picture is drawn at: its own, or the largest the page can draw at, with maxSide the graphics card's. */
export function fullSize({ width, height }: { width: number; height: number }, maxSide: number): { width: number; height: number; reduced: boolean } {
  const scale = Math.min(1, Math.min(LONGEST_STILL, maxSide) / Math.max(width, height), Math.sqrt(MOST_PIXELS / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)), reduced: scale < 1 };
}

/** Whether a is larger than b by more than the pixel that even sides can cost. */
export const larger = (a: { width: number; height: number }, b: { width: number; height: number }): boolean =>
  a.width > b.width + 1 || a.height > b.height + 1;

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

/** Decodes a still once, straight to the size `fit` gives (its working size), keeping alpha, so a huge photo never exists at full size. */
export async function decodeStill(
  file: File,
  probe: (file: File) => Promise<{ width: number; height: number }> = probeSize,
  fit: (width: number, height: number) => { width: number; height: number } = (width, height) => fitWithin(width, height),
): Promise<ImageBitmap> {
  const natural = await probe(file);
  const size = fit(natural.width, natural.height);
  return createImageBitmap(file, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' });
}
