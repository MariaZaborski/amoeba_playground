import { afterEach, expect, test, vi } from 'vitest';
import { peekSharedFile } from './shared';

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
