// The artist's drawings: the base of each expression and its variants, compared with the base by diffMask.
import type { PortraitSize, TachieClient } from '../../core/contract';
import { decodeStill, probeSize } from '../../core/still';
import { visibleBounds, type Bounds } from './motion';
import type { Slot } from './names';
import type { Drawings, Variant } from './renderer';

export type VariantSlot = Exclude<Slot, 'base'>;
export const VARIANT_SLOTS: VariantSlot[] = ['closed', 'halfClosed', 'open', 'halfOpen'];

export interface LoadedVariant extends Variant {
  file: File;
  /** The share of the drawing that differs from the base. */
  changed: number;
  /** Where the artist lets it differ, as alpha; null is everywhere. */
  allowed: OffscreenCanvas | null;
}

export interface Expression {
  id: number;
  /** The label it gets in CCFOLIA, and its file's name. */
  name: string;
  file: File;
  size: PortraitSize;
  /** The file's own size, before it was made to fit. */
  natural: { width: number; height: number };
  base: ImageBitmap;
  bounds: Bounds;
  variants: Partial<Record<VariantSlot, LoadedVariant>>;
}

/** A drawing that cannot be used, and why: `size` when its shape is not the base's. */
export class DrawingError extends Error {
  constructor(readonly reason: 'unreadable' | 'size', readonly file: File, readonly found: { width: number; height: number } | null = null) {
    super(reason);
  }
}

export const drawingsOf = ({ base, variants }: Expression): Drawings => ({ base, ...variants });

export function pixelsOf(picture: CanvasImageSource & { width: number; height: number }, width = picture.width, height = picture.height): Uint8ClampedArray {
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
}

export const alphaOf = (pixels: Uint8ClampedArray): Uint8Array => Uint8Array.from({ length: pixels.length / 4 }, (_, i) => pixels[4 * i + 3]);

let lastId = 0;

/** The base of a new expression. With `like`, its shape has to be that expression's, and it gets the same size. */
export async function openBase(file: File, name: string, like: Expression | null): Promise<Expression> {
  const { picture, natural } = await open(file, like);
  const { width, height } = picture;
  return { id: ++lastId, name, file, size: { version: 1, width, height }, natural, base: picture, bounds: visibleBounds(alphaOf(pixelsOf(picture)), width, height), variants: {} };
}

/** A variant of an expression's base. */
export async function openVariant(client: TachieClient, of: Expression, file: File): Promise<LoadedVariant> {
  const { picture } = await open(file, of);
  return compare(client, of, file, picture, null);
}

/** The same variant, differing from the base only where `allowed` is painted. */
export const limitVariant = (client: TachieClient, of: Expression, v: LoadedVariant, allowed: OffscreenCanvas | null) => compare(client, of, v.file, v.picture, allowed);

async function compare(client: TachieClient, of: Expression, file: File, picture: ImageBitmap, allowed: OffscreenCanvas | null): Promise<LoadedVariant> {
  const base = pixelsOf(of.base);
  const variant = pixelsOf(picture);
  if (allowed) {
    const where = pixelsOf(allowed, picture.width, picture.height);
    for (let i = 0; i < variant.length; i += 4) if (where[i + 3] < 128) variant.set(base.subarray(i, i + 4), i);
  }
  const { result, mask } = await client.diffMask(of.size, base, variant);
  if (!result.ok || !mask) throw new DrawingError('unreadable', file);
  return { file, picture, mask, parts: result.parts, changed: result.changed, allowed };
}

async function open(file: File, like: Expression | null): Promise<{ picture: ImageBitmap; natural: { width: number; height: number } }> {
  let natural;
  try {
    natural = await probeSize(file);
  } catch {
    throw new DrawingError('unreadable', file);
  }
  // The same canvas saved at another scale still lies over the base; another shape does not.
  if (like && Math.abs(natural.width / natural.height - like.natural.width / like.natural.height) > 0.004) throw new DrawingError('size', file, natural);
  try {
    const picture = like
      ? await createImageBitmap(file, { resizeWidth: like.size.width, resizeHeight: like.size.height, resizeQuality: 'high' })
      : await decodeStill(file, async () => natural);
    return { picture, natural };
  } catch {
    throw new DrawingError('unreadable', file);
  }
}
