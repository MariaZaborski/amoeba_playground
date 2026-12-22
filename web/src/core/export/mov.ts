// Lossless video: every frame as a PNG inside a MOV, with the clip's own sound, for editors built on FFmpeg such as
// Kdenlive. Uses no WebCodecs, so it also works where MP4 export does not.
//
// Mediabunny writes the file but has no PNG codec. ProRes is described in a MOV by its four-letter name alone, as
// PNG is, so the frames go in as a ProRes track and the name is changed once the file is complete.
import { canvasToPng, estimateZipBytes, MAX_ZIP_BYTES } from './frames';
import { frameDurationsUs, type ExportOptions, type ExportResult } from './mp4';
import { copySound } from './sound';

const STAND_IN = 'apch';
const PNG = 'png ';

/** Collects a file written in pieces, some of them over earlier ones, as Blobs the browser can keep off the heap. */
function blobTarget() {
  let file = new Blob();
  let tail: Blob[] = [];
  let size = 0;
  const settle = () => {
    file = new Blob([file, ...tail]);
    tail = [];
  };
  return {
    writable: new WritableStream<{ data: Uint8Array<ArrayBuffer>; position: number }>({
      write({ data, position }) {
        const end = position + data.byteLength;
        if (position === size) tail.push(new Blob([data]));
        else {
          settle();
          file = new Blob([file.slice(0, position), data, file.slice(end)]);
        }
        size = Math.max(size, end);
      },
    }),
    finish(): Blob {
      settle();
      return file;
    },
  };
}

/** Changes a track's codec name in the index of a MOV or MP4, leaving everything else as it is. */
export async function renameCodec(file: Blob, from: string, to: string): Promise<Blob> {
  const name = (view: DataView, at: number) => String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)));

  // The index (moov) is one of the file's outermost boxes; each starts with its size and name.
  for (let at = 0; at + 8 <= file.size; ) {
    const head = new DataView(await file.slice(at, at + 16).arrayBuffer());
    const long = head.getUint32(0) === 1; // the size did not fit in 32 bits and follows the name
    const size = long ? Number(head.getBigUint64(8)) : head.getUint32(0);
    if (size < 8) break;
    if (name(head, 4) !== 'moov') {
      at += size;
      continue;
    }
    const index = new DataView(await file.slice(at, at + size).arrayBuffer());
    let renamed = false;
    const walk = (start: number, end: number) => {
      for (let p = start; p + 8 <= end; ) {
        const length = index.getUint32(p);
        if (length < 8) return;
        const box = name(index, p + 4);
        if (['trak', 'mdia', 'minf', 'stbl'].includes(box)) walk(p + 8, p + length);
        // stsd: version and entry count, then the description, which again starts with its size and name.
        else if (box === 'stsd' && name(index, p + 20) === from) {
          [...to].forEach((c, i) => index.setUint8(p + 20 + i, c.charCodeAt(0)));
          renamed = true;
        }
        p += length;
      }
    };
    walk(8, size);
    if (!renamed) break;
    return new Blob([file.slice(0, at), index.buffer as ArrayBuffer, file.slice(at + size)], { type: file.type });
  }
  throw new Error(`no ${from} track in the file's index`);
}

export async function exportMov(options: Omit<ExportOptions, 'codec' | 'quality' | 'source'>): Promise<ExportResult> {
  const { canvas, frameCount, frameTimes, durationUs, draw, audio, audioGaps = [], onProgress, signal } = options;
  if (signal?.aborted) return { ok: false, reason: 'cancelled' };
  try {
    const mb = await import('mediabunny');
    const target = blobTarget();
    const output = new mb.Output({ format: new mb.MovOutputFormat({ fastStart: false }), target: new mb.StreamTarget(target.writable) });
    const pictures = new mb.EncodedVideoPacketSource('prores');
    output.addVideoTrack(pictures); // no frame rate given: Mediabunny would round the frame times to it
    const sound = copySound(mb, output, audio, audioGaps);
    await output.start();

    const decoderConfig = { codec: STAND_IN, codedWidth: canvas.width, codedHeight: canvas.height };
    const durations = frameDurationsUs(frameTimes, durationUs);
    let bytes = 0;
    for (let i = 0; i < frameCount; i++) {
      if (signal?.aborted) {
        await output.cancel();
        return { ok: false, reason: 'cancelled' };
      }
      await draw(i);
      const png = await canvasToPng(canvas);
      bytes += png.size;
      if (bytes > MAX_ZIP_BYTES || (i === 0 && estimateZipBytes(png.size, frameCount) > MAX_ZIP_BYTES)) {
        await output.cancel();
        return { ok: false, reason: 'tooLarge' };
      }
      await sound.until((frameTimes[i] + durations[i]) / 1e6);
      const packet = new mb.EncodedPacket(new Uint8Array(await png.arrayBuffer()), 'key', frameTimes[i] / 1e6, durations[i] / 1e6);
      await pictures.add(packet, i === 0 ? { decoderConfig } : undefined);
      onProgress?.(i + 1, frameCount);
    }
    await sound.until(durationUs / 1e6);
    await output.finalize();
    const file = await renameCodec(target.finish(), STAND_IN, PNG);
    return { ok: true, blob: new Blob([file], { type: 'video/quicktime' }), audioDropped: sound.dropped };
  } catch (e) {
    return { ok: false, reason: 'failed', detail: e instanceof Error ? e.message : String(e) };
  }
}
