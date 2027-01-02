// The drawings of the character: opened several at a time, in the order their names give, all from one canvas.
import { acceptStill, decodeStill, probeSize } from '../../core/still';
import { MAX_DRAWINGS, type Size } from './project';

export interface Drawing { id: number; file: File; name: string; natural: Size; image: ImageBitmap; clear: boolean;
  /** Where light was painted on it, as alpha at any size; missing where the key color says it. */
  light?: OffscreenCanvas }

/** Why a file was left out; `found` and `wanted` for one from another canvas. */
export interface LeftOut { name: string; reason: 'type' | 'unreadable' | 'size' | 'many'; found?: Size; wanted?: Size }

/** By name, with numbers in order: 2 before 10. */
export function byName<T extends { name: string }>(files: T[]): T[] {
  const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  return [...files].sort((a, b) => order.compare(a.name, b.name));
}

/** Whether any of the picture is see-through, from a small copy. */
function hasClear(image: ImageBitmap): boolean {
  const side = 64;
  const g = new OffscreenCanvas(side, side).getContext('2d', { willReadFrequently: true })!;
  g.drawImage(image, 0, 0, side, side);
  const { data } = g.getImageData(0, 0, side, side);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
  return false;
}

let lastId = 0;

/** Opens files to go after `open`, whose canvas they must share. */
export async function openDrawings(files: File[], open: Drawing[], decode: (file: File) => Promise<{ natural: Size; image: ImageBitmap }> = read): Promise<{ drawings: Drawing[]; left: LeftOut[] }> {
  const drawings: Drawing[] = [];
  const left: LeftOut[] = [];
  let wanted = open[0]?.natural;
  for (const file of byName(files)) {
    const { name } = file;
    if (!acceptStill(file.type)) left.push({ name, reason: 'type' });
    else if (open.length + drawings.length >= MAX_DRAWINGS) left.push({ name, reason: 'many' });
    else {
      try {
        const { natural, image } = await decode(file);
        wanted ??= natural;
        if (natural.width !== wanted.width || natural.height !== wanted.height) {
          image.close();
          left.push({ name, reason: 'size', found: natural, wanted });
        } else drawings.push({ id: ++lastId, file, name, natural, image, clear: hasClear(image) });
      } catch {
        left.push({ name, reason: 'unreadable' });
      }
    }
  }
  return { drawings, left };
}

async function read(file: File) {
  const natural = await probeSize(file);
  return { natural, image: await decodeStill(file, async () => natural) };
}
