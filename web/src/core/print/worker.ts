// The print kit's worker: plans kits, and makes one from the pictures' own files at their full size.
import { zipStore } from '../export/zip';
import type { Ask, KitSource, Reply } from './maker';
import { joined, loadPrintModule, makeFiles, partsOf, planKit, planParts, type PrintModule } from './module';

const reply = (message: Reply) => self.postMessage(message);
const loading = loadPrintModule();
loading.catch(() => {}); // told to whoever asks

interface Pixels { bytes: number; fill: (pixels: Uint8Array) => void }

/** The pixels of the part of a picture the job is about, a strip at a time so that no canvas gets too large. */
async function pixelsOf(source: KitSource): Promise<Pixels> {
  if ('pixels' in source) return { bytes: source.pixels.length, fill: (pixels) => pixels.set(source.pixels) };
  const { x, y: top, width, height } = source.crop;
  const image = await createImageBitmap(source.file); // whole: Chromium cuts a turned photo in the wrong place
  return {
    bytes: 4 * width * height,
    fill(pixels) {
      const strip = new OffscreenCanvas(width, Math.min(256, height)).getContext('2d', { willReadFrequently: true })!;
      for (let y = 0; y < height; y += 256) {
        const rows = Math.min(256, height - y);
        strip.clearRect(0, 0, width, rows);
        strip.setTransform(source.mirrored ? -1 : 1, 0, 0, 1, source.mirrored ? width : 0, 0);
        strip.drawImage(image, -x, -top - y);
        pixels.set(strip.getImageData(0, 0, width, rows).data, 4 * width * y);
      }
      image.close();
    },
  };
}

async function make(m: PrintModule, { id, job, smalls, sources, total }: Extract<Ask, { sources: unknown }>) {
  const files: { name: string; data: Blob }[] = [];
  reply({ id, progress: { done: 0, total } });
  for (const part of partsOf(m, job)) {
    const plan = planKit(m, part.job, joined(part.pick(smalls)));
    if (!plan.ok) throw new Error(plan.error.message);
    if (!plan.files.length) continue;
    const pictures: Pixels[] = [];
    for (const source of part.pick(sources)) pictures.push(await pixelsOf(source));
    const fill = (pixels: Uint8Array) => void pictures.reduce((at, p) => (p.fill(pixels.subarray(at, at + p.bytes)), at + p.bytes), 0);
    for (const file of makeFiles(m, plan.files, pictures.reduce((sum, p) => sum + p.bytes, 0), fill)) {
      files.push(file);
      reply({ id, progress: { done: files.length, total } });
    }
  }
  reply({ id, zip: await zipStore(files) });
}

self.onmessage = async ({ data }: MessageEvent<Ask>) => {
  try {
    const m = await loading;
    if ('sources' in data) await make(m, data);
    else reply({ id: data.id, plan: planParts(m, data.job, data.smalls) });
  } catch (e) {
    reply({ id: data.id, error: String(e) });
  }
};
