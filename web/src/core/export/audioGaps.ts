// Sound during holds: the clip's sound stops while a frame is held and goes on afterwards. Packets before a hold
// are copied as they are, silence of the hold's length goes in between, and the packets after are copied later by
// that length. The silence is encoded in the clip's own codec; when the browser cannot encode it, the later packets
// are only moved, which leaves a gap that players fill with silence.
import type { EncodedPacket } from 'mediabunny';

/** Where sound stops (clip time, microseconds) and for how long. */
export interface AudioGap {
  atUs: number;
  lengthUs: number;
}

/** Encoded silence starting at 0 s and lasting about `lengthUs`, or null when the codec cannot be encoded here. */
export type Silence = (lengthUs: number) => Promise<EncodedPacket[] | null>;

/** Moves sound packets past the gaps before them and puts silence into each gap. */
export async function* withGaps(packets: AsyncIterable<EncodedPacket>, gaps: AudioGap[], silence: Silence): AsyncGenerator<EncodedPacket> {
  const sorted = [...gaps].sort((a, b) => a.atUs - b.atUs);
  let next = 0;
  let shiftUs = 0;
  for await (const packet of packets) {
    while (next < sorted.length && packet.timestamp * 1e6 >= sorted[next].atUs) {
      const gap = sorted[next++];
      const start = (gap.atUs + shiftUs) / 1e6;
      const end = start + gap.lengthUs / 1e6;
      for (const quiet of (await silence(gap.lengthUs)) ?? []) {
        const at = start + Math.max(0, quiet.timestamp);
        if (at >= end) break;
        yield quiet.clone({ timestamp: at, duration: Math.min(quiet.duration, end - at) });
      }
      shiftUs += gap.lengthUs;
    }
    yield shiftUs ? packet.clone({ timestamp: packet.timestamp + shiftUs / 1e6 }) : packet;
  }
}

/** Silence encoded with WebCodecs in the codec the sound already uses. */
export function encodedSilence(config: AudioDecoderConfig): Silence {
  return async (lengthUs) => {
    if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return null;
    const encoderConfig: AudioEncoderConfig = {
      codec: config.codec,
      sampleRate: config.sampleRate,
      numberOfChannels: config.numberOfChannels,
      bitrate: 64_000,
    };
    try {
      if (!(await AudioEncoder.isConfigSupported(encoderConfig)).supported) return null;
      const mb = await import('mediabunny');
      const chunks: EncodedAudioChunk[] = [];
      const encoder = new AudioEncoder({ output: (chunk) => chunks.push(chunk), error: () => {} });
      encoder.configure(encoderConfig);
      const frames = Math.ceil((lengthUs / 1e6) * config.sampleRate);
      const data = new AudioData({
        format: 'f32-planar',
        sampleRate: config.sampleRate,
        numberOfChannels: config.numberOfChannels,
        numberOfFrames: frames,
        timestamp: 0,
        data: new Float32Array(frames * config.numberOfChannels),
      });
      encoder.encode(data);
      data.close();
      await encoder.flush();
      encoder.close();
      return chunks.length ? chunks.map((chunk) => mb.EncodedPacket.fromEncodedChunk(chunk)) : null;
    } catch {
      return null;
    }
  };
}
