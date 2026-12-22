// Clip input: MP4, MOV and WebM through Mediabunny (WebCodecs), GIF through the browser's ImageDecoder.
// Frames are decoded on demand at the working size, never all held in memory at once (GIFs, which are small,
// are the exception). Clips longer than MAX_CLIP_US are trimmed to a stretch the user picks; files larger than
// MAX_CLIP_BYTES are refused.
import type { AudioCopy, SourceVideo } from './export/mp4';
import { fitWithin } from './still';

export const MAX_CLIP_US = 60_000_000;
export const MAX_CLIP_BYTES = 500 * 1024 * 1024;

const VIDEO_TYPES = new Set(['video/mp4', 'video/quicktime', 'video/webm']);

export function acceptClip(mimeType: string): boolean {
  return VIDEO_TYPES.has(mimeType) || mimeType === 'image/gif';
}

/** True when a clip file is too large to open (MAX_CLIP_BYTES). */
export function clipTooLarge(bytes: number): boolean {
  return bytes > MAX_CLIP_BYTES;
}

export class ClipError extends Error {
  constructor(readonly reason: 'unsupported' | 'empty' | 'tooLarge') {
    super(reason);
  }
}

export interface Clip {
  width: number;
  height: number;
  /** Microseconds from the first kept frame, strictly increasing, first is 0. */
  frameTimes: number[];
  durationUs: number;
  /** How the clip's picture was encoded, or null for a GIF, which has no comparable bitrate. */
  sourceVideo: SourceVideo | null;
  /** The picture of frame `index`, valid until the next call. */
  frame(index: number): Promise<CanvasImageSource | null>;
  /** The frames from `from` to the end, in order, each valid until the next one is asked for. */
  frames(from: number): AsyncGenerator<{ index: number; image: CanvasImageSource }>;
  /** The clip's own sound for the kept stretch, ready to copy, or null when it has none. */
  audio(): Promise<AudioCopy | null>;
  dispose(): void;
}

/**
 * Frame times kept from `starts` (seconds, any order) for a stretch of at most `maxUs` from `startUs`: shifted so
 * the first is 0, in microseconds, strictly increasing. Also gives the first kept start, in seconds.
 */
export function keptFrameTimes(starts: number[], startUs: number, maxUs = MAX_CLIP_US): { times: number[]; first: number } {
  const sorted = [...starts].sort((a, b) => a - b);
  const kept = sorted.filter((t) => t * 1e6 >= startUs - 500 && t * 1e6 < startUs + maxUs);
  if (kept.length === 0) return { times: [], first: 0 };
  const first = kept[0];
  const times: number[] = [];
  for (const t of kept) {
    const us = Math.round((t - first) * 1e6);
    if (times.length === 0 || us > times[times.length - 1]) times.push(us);
  }
  return { times, first };
}

/** The end of the kept stretch: the last frame plus its own length (the typical gap when that is unknown). */
export function closingDurationUs(times: number[], lastFrameUs?: number): number {
  const n = times.length;
  const gap = n > 1 ? Math.round((times[n - 1] - times[0]) / (n - 1)) : 41667;
  const tail = lastFrameUs && lastFrameUs > 0 ? Math.round(lastFrameUs) : gap;
  return times[n - 1] + Math.max(1, Math.min(tail, 1_000_000));
}

/** Average bits per second of the packets shown in the kept stretch, which starts at `first` seconds. */
export function keptBitrate(packets: { timestamp: number; byteLength: number }[], first: number, durationUs: number): number {
  const end = first + durationUs / 1e6;
  const bytes = packets.reduce((sum, p) => (p.timestamp >= first && p.timestamp < end ? sum + p.byteLength : sum), 0);
  return (bytes * 8) / (durationUs / 1e6);
}

/** How long the clip runs, in microseconds, so the trim step knows whether it is needed. */
export async function clipLengthUs(file: File): Promise<number> {
  if (file.type === 'image/gif') return (await gifFrames(file, 0)).durationUs;
  const mb = await import('mediabunny');
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new ClipError('unsupported');
    return Math.round((await track.computeDuration()) * 1e6);
  } finally {
    input.dispose();
  }
}

export async function openClip(file: File, startUs = 0): Promise<Clip> {
  return file.type === 'image/gif' ? openGif(file, startUs) : openVideo(file, startUs);
}

async function openVideo(file: File, startUs: number): Promise<Clip> {
  const mb = await import('mediabunny');
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new ClipError('unsupported');

    const starts: number[] = [];
    const lengths = new Map<number, number>();
    const packets: { timestamp: number; byteLength: number }[] = [];
    for await (const packet of new mb.EncodedPacketSink(track).packets()) {
      starts.push(packet.timestamp);
      lengths.set(packet.timestamp, packet.duration);
      packets.push({ timestamp: packet.timestamp, byteLength: packet.byteLength });
    }
    const { times, first } = keptFrameTimes(starts, startUs);
    if (times.length === 0) throw new ClipError('empty');
    const lastStart = first + times[times.length - 1] / 1e6;
    const lastLength = [...lengths.entries()].find(([t]) => Math.abs(t - lastStart) < 1e-6)?.[1];
    const durationUs = closingDurationUs(times, lastLength === undefined ? undefined : lastLength * 1e6);

    const size = fitWithin(track.displayWidth, track.displayHeight);
    const sink = new mb.CanvasSink(track, { width: size.width, height: size.height, fit: 'fill', poolSize: 3 });
    const at = (index: number) => first + times[index] / 1e6 + 1e-6;
    const indexOf = (seconds: number) => {
      const us = (seconds - first) * 1e6;
      let best = 0;
      for (let i = 1; i < times.length && Math.abs(times[i] - us) <= Math.abs(times[best] - us); i++) best = i;
      return best;
    };

    return {
      ...size,
      frameTimes: times,
      durationUs,
      sourceVideo: track.codec && { codec: track.codec, bitrate: keptBitrate(packets, first, durationUs), width: track.displayWidth, height: track.displayHeight },
      async frame(index) {
        return (await sink.getCanvas(at(index)))?.canvas ?? null;
      },
      async *frames(from) {
        let last = from - 1;
        for await (const wrapped of sink.canvases(at(from) - 2e-6, first + durationUs / 1e6)) {
          const index = indexOf(wrapped.timestamp);
          if (index <= last) continue;
          last = index;
          yield { index, image: wrapped.canvas };
        }
      },
      async audio() {
        const audioTrack = await input.getPrimaryAudioTrack();
        if (!audioTrack || !audioTrack.codec) return null;
        const decoderConfig = await audioTrack.getDecoderConfig();
        if (!decoderConfig) return null;
        const end = first + durationUs / 1e6;
        return {
          codec: audioTrack.codec,
          decoderConfig,
          async *packets() {
            for await (const packet of new mb.EncodedPacketSink(audioTrack).packets()) {
              if (packet.timestamp < first) continue;
              if (packet.timestamp >= end) return;
              yield packet.clone({ timestamp: packet.timestamp - first });
            }
          },
        };
      },
      dispose() {
        input.dispose();
      },
    };
  } catch (e) {
    input.dispose();
    throw e;
  }
}

interface GifFrames {
  bitmaps: ImageBitmap[];
  starts: number[]; // seconds
  durationUs: number;
}

/** Every frame of a GIF from startUs, on white, at the working size. GIFs are small enough to keep in memory. */
async function gifFrames(file: File, startUs: number, keep = false): Promise<GifFrames> {
  if (typeof ImageDecoder === 'undefined') throw new ClipError('unsupported');
  const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: 'image/gif' });
  try {
    await decoder.tracks.ready;
    const count = decoder.tracks.selectedTrack?.frameCount ?? 0;
    const bitmaps: ImageBitmap[] = [];
    const starts: number[] = [];
    let t = 0;
    for (let i = 0; i < count; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      // Browsers show GIF frames shorter than 20 ms for 100 ms; so does this.
      const length = image.duration && image.duration >= 20_000 ? image.duration : 100_000;
      if (keep && t >= startUs && t < startUs + MAX_CLIP_US) {
        const size = fitWithin(image.displayWidth, image.displayHeight);
        const flat = new OffscreenCanvas(size.width, size.height);
        const ctx = flat.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, size.width, size.height);
        ctx.drawImage(image, 0, 0, size.width, size.height);
        bitmaps.push(flat.transferToImageBitmap());
        starts.push(t / 1e6);
      }
      image.close();
      t += length;
    }
    return { bitmaps, starts, durationUs: t };
  } finally {
    decoder.close();
  }
}

async function openGif(file: File, startUs: number): Promise<Clip> {
  const gif = await gifFrames(file, startUs, true);
  const { times } = keptFrameTimes(gif.starts, startUs);
  if (times.length === 0) throw new ClipError('empty');
  const end = Math.min(gif.durationUs - startUs, MAX_CLIP_US);
  const durationUs = end > times[times.length - 1] ? end : closingDurationUs(times);
  return {
    width: gif.bitmaps[0].width,
    height: gif.bitmaps[0].height,
    frameTimes: times,
    durationUs,
    sourceVideo: null,
    async frame(index) {
      return gif.bitmaps[index] ?? null;
    },
    async *frames(from) {
      for (let index = from; index < gif.bitmaps.length; index++) yield { index, image: gif.bitmaps[index] };
    },
    async audio() {
      return null;
    },
    dispose() {
      for (const b of gif.bitmaps) b.close();
    },
  };
}
