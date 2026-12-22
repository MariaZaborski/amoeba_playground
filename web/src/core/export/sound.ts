// Copies a clip's own sound into an exported file, for the MP4 and the MOV. Packets are never decoded or re-encoded.
import type { EncodedPacket, Output } from 'mediabunny';
import { encodedSilence, withGaps, type AudioGap } from './audioGaps';
import type { AudioCopy } from './mp4';

export interface SoundCopy {
  /** Adds the sound up to `seconds`; called just ahead of each picture, so the file is written in time order. */
  until(seconds: number): Promise<void>;
  /** Whether there is sound that this kind of file cannot hold. */
  dropped: boolean;
}

/** Adds the sound's track to `output`, which must not have started yet. */
export function copySound(mb: typeof import('mediabunny'), output: Output, audio: AudioCopy | null | undefined, gaps: AudioGap[]): SoundCopy {
  if (!audio || !output.format.getSupportedAudioCodecs().includes(audio.codec)) return { until: async () => {}, dropped: !!audio };
  const track = new mb.EncodedAudioPacketSource(audio.codec);
  output.addAudioTrack(track);
  const copied = gaps.length ? withGaps(audio.packets(), gaps, encodedSilence(audio.decoderConfig)) : audio.packets();
  const packets = copied[Symbol.asyncIterator]();
  let pending: EncodedPacket | null = null;
  let first = true;
  let ended = false;
  return {
    dropped: false,
    async until(seconds) {
      while (!ended) {
        if (!pending) {
          const next = await packets.next();
          if (next.done) {
            ended = true;
            track.close(); // or the pictures after the sound's end would wait in memory for more of it
            return;
          }
          pending = next.value;
        }
        if (pending.timestamp >= seconds) return;
        await track.add(pending, first ? { decoderConfig: audio.decoderConfig } : undefined);
        first = false;
        pending = null;
      }
    },
  };
}
