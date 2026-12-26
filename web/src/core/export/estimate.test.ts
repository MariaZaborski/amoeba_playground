import { expect, test } from 'vitest';
import { animatedBytes, defaultSettings, formatBytes, mp4Bytes } from './estimate';
import { videoBitrate } from './mp4';

test('defaults keep today\'s MP4 and halve GIF, APNG and WebP past 720p', () => {
  const small = defaultSettings(1280, 720);
  expect(small.format).toBe('mp4');
  expect(small.mp4).toEqual({ sound: true, codec: 'avc', quality: 'high' });
  expect(small.gif.scale).toBe(1);
  expect(defaultSettings(1920, 1080).apng.scale).toBe(0.5);
  expect(defaultSettings(1920, 1080).webp).toEqual({ quality: 0.8, scale: 0.5 });
});

test('the video bitrate follows size, codec and quality', () => {
  expect(videoBitrate('avc', 1920, 1080, 'medium')).toBe(3_000_000);
  expect(videoBitrate('avc', 1920, 1080, 'high')).toBe(6_000_000);
  expect(videoBitrate('av1', 1920, 1080, 'high')).toBe(2_400_000);
  expect(videoBitrate('avc', 960, 540, 'medium')).toBeLessThan(1_000_000);
});

const source = { codec: 'avc', bitrate: 5_000_000, width: 1920, height: 1080 };

test('"like the original" keeps the bitrate of a clip in the same codec and size', () => {
  expect(videoBitrate('avc', 1920, 1080, 'source', source)).toBe(5_000_000);
});

test('"like the original" makes up for a source codec that packs tighter, and the other way round', () => {
  expect(videoBitrate('avc', 1920, 1080, 'source', { ...source, codec: 'hevc', bitrate: 3_000_000 })).toBe(5_000_000);
  expect(videoBitrate('av1', 1920, 1080, 'source', source)).toBe(2_000_000);
});

test('"like the original" shrinks with a clip scaled down on import, and stops at 100 Mbps', () => {
  const uhd = videoBitrate('avc', 1920, 1080, 'source', { ...source, bitrate: 40_000_000, width: 3840, height: 2160 });
  expect(uhd).toBeGreaterThan(10_000_000);
  expect(uhd).toBeLessThan(11_000_000);
  expect(videoBitrate('avc', 1920, 1080, 'source', { ...source, bitrate: 800_000_000 })).toBe(100_000_000);
});

test('without an original, "like the original" is High', () => {
  expect(videoBitrate('avc', 1920, 1080, 'source', null)).toBe(videoBitrate('avc', 1920, 1080, 'high'));
});

test('a clip starts at "like the original"; anything else starts at High', () => {
  expect(defaultSettings(1920, 1080, source).mp4.quality).toBe('source');
  expect(defaultSettings(1920, 1080, null).mp4.quality).toBe('high');
});

test('MP4 size is bitrate over the length plus the sound', () => {
  expect(mp4Bytes({ codec: 'avc', quality: 'medium', width: 1920, height: 1080, durationUs: 2_000_000, soundBytes: 50_000 })).toBe(Math.round((750_000 + 50_000) * 1.01));
});

test('GIF and APNG size is one whole frame plus average changes', () => {
  expect(animatedBytes([{ whole: 1000, change: 100 }, { whole: 3000, change: 300 }], 11)).toBe(2000 + 200 * 10);
  expect(animatedBytes([], 10)).toBe(0);
});

test('formatBytes', () => {
  expect(formatBytes(860_400)).toBe('860 KB');
  expect(formatBytes(4_230_000)).toBe('4.2 MB');
  expect(formatBytes(12)).toBe('1 KB');
  expect(formatBytes(2_500_000_000)).toBe('2.5 GB');
});
