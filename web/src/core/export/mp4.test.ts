import { afterEach, expect, test, vi } from 'vitest';
import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input } from 'mediabunny';
import { exportMp4, frameDurationsUs } from './mp4';

afterEach(() => vi.unstubAllGlobals());

test('frameDurationsUs spans to the next frame and closes at the duration', () => {
  expect(frameDurationsUs([0, 41667, 83333], 125000)).toEqual([41667, 41666, 41667]);
});

test('exportMp4 reports unsupported when VideoEncoder is missing', async () => {
  vi.stubGlobal('VideoEncoder', undefined);
  const r = await exportMp4({ canvas: {} as OffscreenCanvas, frameCount: 0, frameTimes: [], durationUs: 1, draw: () => {} });
  expect(r).toEqual({ ok: false, reason: 'unsupported' });
});

test('exportMp4 reports cancelled when the signal is already aborted', async () => {
  vi.stubGlobal('VideoEncoder', class {});
  const r = await exportMp4({
    canvas: {} as OffscreenCanvas, frameCount: 0, frameTimes: [], durationUs: 1, draw: () => {}, signal: AbortSignal.abort(),
  });
  expect(r).toEqual({ ok: false, reason: 'cancelled' });
});

/** Just enough of WebCodecs for Mediabunny to write a VP9 file here: every frame becomes a one-byte packet. */
function stubWebCodecs() {
  const configs: VideoEncoderConfig[] = [];
  class Canvas {
    width = 64;
    height = 36;
  }
  class Frame {
    codedWidth = 64;
    codedHeight = 36;
    displayWidth = 64;
    displayHeight = 36;
    visibleRect = { x: 0, y: 0, width: 64, height: 36 };
    format = 'RGBA';
    colorSpace = {};
    timestamp: number;
    duration: number;
    constructor(_: unknown, init: { timestamp: number; duration: number }) {
      this.timestamp = init.timestamp;
      this.duration = init.duration;
    }
    clone() {
      return new Frame(null, this);
    }
    close() {}
  }
  class Chunk {
    type = 'key';
    byteLength = 1;
    timestamp: number;
    duration: number;
    constructor(frame: Frame) {
      this.timestamp = frame.timestamp;
      this.duration = frame.duration;
    }
    copyTo(to: Uint8Array) {
      to.set([0]);
    }
  }
  class Encoder {
    static isConfigSupported = async () => ({ supported: true });
    encodeQueueSize = 0;
    state = 'configured';
    private init: VideoEncoderInit;
    constructor(init: VideoEncoderInit) {
      this.init = init;
    }
    configure(config: VideoEncoderConfig) {
      configs.push(config);
    }
    encode(frame: Frame) {
      this.init.output(new Chunk(frame) as unknown as EncodedVideoChunk, { decoderConfig: { codec: 'vp09.00.10.08', codedWidth: 64, codedHeight: 36 } });
    }
    async flush() {}
    close() {}
    addEventListener() {}
    removeEventListener() {}
  }
  vi.stubGlobal('OffscreenCanvas', Canvas);
  vi.stubGlobal('VideoFrame', Frame);
  vi.stubGlobal('EncodedVideoChunk', Chunk);
  vi.stubGlobal('VideoEncoder', Encoder);
  return { canvas: new Canvas() as unknown as OffscreenCanvas, configs };
}

const even = (count: number, fps: number) => Array.from({ length: count }, (_, i) => Math.round((i * 1e6) / fps));

test.each([
  ['24 fps', even(48, 24), 2_000_000],
  ['23.976 fps, past the frame where rounding to 24 fps skips one', even(600, 24000 / 1001), 25_025_000],
  ['29.97 fps', even(120, 30000 / 1001), 4_004_000],
  ['a variable frame rate', [0, 33_333, 66_667, 166_667, 200_000, 216_667, 400_000], 433_333],
])('exportMp4 keeps the frame times of %s', async (_, frameTimes, durationUs) => {
  const { canvas, configs } = stubWebCodecs();
  const r = await exportMp4({ canvas, frameCount: frameTimes.length, frameTimes, durationUs, draw: () => {}, codec: 'vp9' });
  if (!r.ok) throw new Error(r.detail);
  const track = (await new Input({ source: new BlobSource(r.blob), formats: ALL_FORMATS }).getPrimaryVideoTrack())!;
  const at: number[] = [];
  for await (const p of new EncodedPacketSink(track).packets()) at.push(p.timestamp * 1e6);
  expect(at).toHaveLength(frameTimes.length);
  expect(Math.max(...at.map((t, i) => Math.abs(t - frameTimes[i])))).toBeLessThan(20);
  expect(Math.abs((await track.computeDuration()) * 1e6 - durationUs)).toBeLessThan(20);
  // The encoder spends its bits per frame, so it must still know how many frames a second to expect.
  expect(configs.at(-1)!.framerate).toBeCloseTo(frameTimes.length / (durationUs / 1e6), 3);
});
