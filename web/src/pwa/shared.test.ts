import { afterEach, expect, test, vi } from 'vitest';
import { dropSharedFile, peekSharedFile, takeSharedFile } from './shared';

/** An in-memory stand-in for the Cache API, enough for the share cache. */
function fakeCaches(entries: Record<string, Response>) {
  const cache = {
    match: async (key: string) => entries[key]?.clone(),
    delete: async (key: string) => delete entries[key],
  };
  return { open: async () => cache };
}

afterEach(() => vi.unstubAllGlobals());

test('peeking gives the shared file and leaves it for the tool', async () => {
  const entries = { '/shared-file': new Response(new Blob(['png bytes']), { headers: { 'content-type': 'image/png', 'x-file-name': 'my%20art.png' } }) };
  vi.stubGlobal('caches', fakeCaches(entries));
  const file = await peekSharedFile();
  expect([file?.name, file?.type, await file?.text()]).toEqual(['my art.png', 'image/png', 'png bytes']);
  expect(Object.keys(entries)).toEqual(['/shared-file']);
});

test('peeking with nothing shared gives null', async () => {
  vi.stubGlobal('caches', fakeCaches({}));
  expect(await peekSharedFile()).toBeNull();
});

test('peeking without the Cache API gives null', async () => {
  vi.stubGlobal('caches', undefined);
  expect(await peekSharedFile()).toBeNull();
});

const shareOf = (bytes: number[], type: string) => ({ '/shared-file': new Response(new Uint8Array(bytes), { headers: { 'content-type': type, 'x-file-name': 'shared' } }) });
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

test.each([
  ['PNG', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0], 'image/png'],
  ['JPEG', [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0], 'image/jpeg'],
  ['WebP', [...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP')], 'image/webp'],
  ['GIF', [...ascii('GIF89a'), 0, 0, 0, 0, 0, 0], 'image/gif'],
  ['MP4', [0, 0, 0, 0x18, ...ascii('ftypisom'), 0, 0, 0, 0], 'video/mp4'],
  ['MOV', [0, 0, 0, 0x14, ...ascii('ftypqt  '), 0, 0, 0, 0], 'video/quicktime'],
  ['WebM', [0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0], 'video/webm'],
])('a shared %s that came without a type is read by its first bytes', async (_, bytes, type) => {
  for (const given of ['', 'application/octet-stream']) {
    vi.stubGlobal('caches', fakeCaches(shareOf(bytes, given)));
    expect((await peekSharedFile())?.type).toBe(type);
  }
});

test('a shared file of a type it already has keeps it', async () => {
  vi.stubGlobal('caches', fakeCaches(shareOf([0x89, 0x50, 0x4e, 0x47], 'image/jpeg')));
  expect((await peekSharedFile())?.type).toBe('image/jpeg');
});

test('a shared file without a type and with unknown bytes keeps no type', async () => {
  vi.stubGlobal('caches', fakeCaches(shareOf(ascii('hello, world'), 'application/octet-stream')));
  expect((await peekSharedFile())?.type).toBe('application/octet-stream');
});

test('a page opened without a share drops a file left from an earlier share', async () => {
  const entries = shareOf([1, 2, 3], 'image/png');
  vi.stubGlobal('caches', fakeCaches(entries));
  vi.stubGlobal('location', new URL('https://example.test/riso/'));
  expect(await takeSharedFile()).toBeNull();
  expect(Object.keys(entries)).toEqual([]);
});

test('the home page drops a file left from an earlier share', async () => {
  const entries = shareOf([1, 2, 3], 'image/png');
  vi.stubGlobal('caches', fakeCaches(entries));
  await dropSharedFile();
  expect(Object.keys(entries)).toEqual([]);
});
