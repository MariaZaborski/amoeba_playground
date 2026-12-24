// The print kit's worker: plans kits, and makes one from the picture's own file at its full size.
import { zipStore } from '../export/zip';
import type { PrintJob } from '../contract';
import type { Ask, Reply } from './maker';
import { loadPrintModule, makeFiles, planKit, type PrintModule } from './module';

const reply = (message: Reply) => self.postMessage(message);
const loading = loadPrintModule();
loading.catch(() => {}); // told to whoever asks

/** The pixels of the part of a picture the job is about, a strip at a time so that no canvas gets too large. */
async function pixelsOf(file: Blob, crop: { x: number; y: number }, size: { width: number; height: number }) {
  const image = await createImageBitmap(file); // whole: Chromium cuts a turned photo in the wrong place
  const strip = new OffscreenCanvas(size.width, Math.min(256, size.height)).getContext('2d', { willReadFrequently: true })!;
  return (pixels: Uint8Array) => {
    for (let y = 0; y < size.height; y += 256) {
      const rows = Math.min(256, size.height - y);
      strip.clearRect(0, 0, size.width, rows);
      strip.drawImage(image, -crop.x, -crop.y - y);
      pixels.set(strip.getImageData(0, 0, size.width, rows).data, 4 * size.width * y);
    }
    image.close();
  };
}

const pictureSize = (job: PrintJob) => (job.tool === 'acsta' ? job.art : job.picture);

async function make(m: PrintModule, { id, job, small, source }: Extract<Ask, { source: unknown }>) {
  const plan = planKit(m, job, small);
  if (!plan.ok) throw new Error(plan.error.message);
  const size = pictureSize(job);
  const fill = await pixelsOf(source.file, source.crop, size);
  const files: { name: string; data: Blob }[] = [];
  reply({ id, progress: { done: 0, total: plan.files.length } });
  for (const file of makeFiles(m, plan.files, 4 * size.width * size.height, fill)) {
    files.push(file);
    reply({ id, progress: { done: files.length, total: plan.files.length } });
  }
  reply({ id, zip: await zipStore(files) });
}

self.onmessage = async ({ data }: MessageEvent<Ask>) => {
  try {
    const m = await loading;
    if ('source' in data) await make(m, data);
    else reply({ id: data.id, plan: planKit(m, data.job, data.small) });
  } catch (e) {
    reply({ id: data.id, error: String(e) });
  }
};
