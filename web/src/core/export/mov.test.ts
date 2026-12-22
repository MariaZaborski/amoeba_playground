import { afterEach, expect, test, vi } from 'vitest';
import { ALL_FORMATS, BlobSource, EncodedPacket, EncodedPacketSink, Input } from 'mediabunny';
import { exportMov, renameCodec } from './mov';
import { MAX_ZIP_BYTES } from './frames';

afterEach(() => vi.unstubAllGlobals());

const latin1 = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');
const count = (text: string, part: string) => text.split(part).length - 1;

/** A canvas whose PNG is the text of the frame drawn last. */
function fakeCanvas(png: (index: number) => BlobPart = (i) => `<picture ${i}>`) {
  let at = -1;
  const canvas = { width: 64, height: 36, convertToBlob: async () => new Blob([png(at)]) } as unknown as OffscreenCanvas;
  return { canvas, draw: (i: number) => void (at = i) };
}

const pcm = (seconds: number) => ({
  codec: 'pcm-s16' as const,
  decoderConfig: { codec: 'pcm-s16', sampleRate: 8000, numberOfChannels: 1 },
  async *packets() {
    for (let i = 0; i < seconds * 10; i++) yield new EncodedPacket(new Uint8Array(1600).fill(7), 'key', i / 10, 0.1);
  },
});

test('exportMov keeps every PNG byte for byte, in order, under the png codec name, without WebCodecs', async () => {
  vi.stubGlobal('VideoEncoder', undefined);
  const r = await exportMov({ ...fakeCanvas(), frameCount: 3, frameTimes: [0, 40_000, 80_000], durationUs: 120_000 });
  if (!r.ok) throw new Error(r.detail);
  const text = latin1(new Uint8Array(await r.blob.arrayBuffer()));
  expect(r.blob.type).toBe('video/quicktime');
  expect(text.slice(4, 10)).toBe('ftypqt');
  expect(text).toContain('<picture 0><picture 1><picture 2>');
  expect(count(text, 'png ')).toBe(1);
  expect(text).not.toContain('apch');
});

test('exportMov keeps 23.976 fps frame times and the sound, even when the sound ends first', async () => {
  const frameTimes = Array.from({ length: 48 }, (_, i) => Math.round((i * 1001e6) / 24000));
  const r = await exportMov({ ...fakeCanvas(), frameCount: 48, frameTimes, durationUs: 2_002_000, audio: pcm(1) });
  if (!r.ok) throw new Error(r.detail);
  expect(r.audioDropped).toBe(false);
  // Read back under the name Mediabunny knows, since it has no reader for PNG in MOV.
  const input = new Input({ source: new BlobSource(await renameCodec(r.blob, 'png ', 'apch')), formats: ALL_FORMATS });
  const at: number[] = [];
  for await (const p of new EncodedPacketSink((await input.getPrimaryVideoTrack())!).packets()) at.push(p.timestamp * 1e6);
  expect(at).toHaveLength(48);
  at.forEach((t, i) => expect(Math.abs(t - frameTimes[i])).toBeLessThan(100));
  let sound = 0;
  for await (const p of new EncodedPacketSink((await input.getPrimaryAudioTrack())!).packets()) sound += p.byteLength;
  expect(sound).toBe(16000);
});

test('exportMov reports cancelled when the signal is already aborted', async () => {
  const r = await exportMov({ ...fakeCanvas(), frameCount: 1, frameTimes: [0], durationUs: 1, signal: AbortSignal.abort() });
  expect(r).toEqual({ ok: false, reason: 'cancelled' });
});

test('exportMov refuses a file past the limit, from its first frame or as it grows', async () => {
  // The size is all that is read before the refusal, so no real memory is needed.
  const sized = (size: number) => ({ size, arrayBuffer: async () => new ArrayBuffer(8) }) as Blob;
  const run = (sizeOf: (i: number) => number) => {
    let at = -1;
    const canvas = { width: 64, height: 36, convertToBlob: async () => sized(sizeOf(at)) } as unknown as OffscreenCanvas;
    return exportMov({ canvas, draw: (i) => void (at = i), frameCount: 4, frameTimes: [0, 1e5, 2e5, 3e5], durationUs: 4e5 });
  };
  expect(await run(() => MAX_ZIP_BYTES / 3)).toEqual({ ok: false, reason: 'tooLarge' });
  expect(await run((i) => (i === 0 ? 100 : MAX_ZIP_BYTES / 2))).toEqual({ ok: false, reason: 'tooLarge' });
});

test('renameCodec fails loudly when the name is not in the index', async () => {
  const r = await exportMov({ ...fakeCanvas(), frameCount: 1, frameTimes: [0], durationUs: 40_000 });
  if (!r.ok) throw new Error(r.detail);
  await expect(renameCodec(r.blob, 'avc1', 'png ')).rejects.toThrow();
});
