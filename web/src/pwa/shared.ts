// The installed app's side of Android sharing: registering the service worker (web/service-worker/sw.js), and taking the file it
// kept for the tool. The file only ever moves between this device's cache and the page.

const SHARE_CACHE = 'amoeba-share';
const SHARED_FILE = '/shared-file';

/** Registers the service worker in production builds; the dev server runs without one. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch(() => {}); // without it the site still works, only not offline
}

/**
 * The file shared to the app, when this page was opened by a share (`?shared`), or null. It is removed from the cache
 * and the query from the address, so a reload does not open it again. Opened without a share, the page removes a file
 * left by an earlier share that no tool took.
 */
export async function takeSharedFile(): Promise<File | null> {
  const params = new URLSearchParams(location.search);
  if (!params.has('shared')) {
    await dropSharedFile();
    return null;
  }
  params.delete('shared');
  const query = params.toString();
  window.history.replaceState(window.history.state, '', location.pathname + (query ? `?${query}` : '') + location.hash);
  return readSharedFile(true);
}

/** The file shared to the app, left in the cache for the tool the person picks; null when there is none. */
export function peekSharedFile(): Promise<File | null> {
  return readSharedFile(false);
}

/** Removes a file left in the cache by a share that no tool took. */
export async function dropSharedFile(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    await (await caches.open(SHARE_CACHE)).delete(SHARED_FILE);
  } catch {
    // Nothing to remove, or no cache: either way nothing is left behind.
  }
}

const ascii = (bytes: Uint8Array, at: number, text: string) => [...text].every((c, i) => bytes[at + i] === c.charCodeAt(0));

/** The type of a still or clip the tools take, read from its first bytes; '' when it is none of them. */
function sniffType(bytes: Uint8Array): string {
  if (bytes[0] === 0x89 && ascii(bytes, 1, 'PNG')) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')) return 'image/webp';
  if (ascii(bytes, 0, 'GIF8')) return 'image/gif';
  if (ascii(bytes, 4, 'ftyp')) return ascii(bytes, 8, 'qt  ') ? 'video/quicktime' : 'video/mp4';
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'video/webm';
  return '';
}

async function readSharedFile(remove: boolean): Promise<File | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(SHARE_CACHE);
    const response = await cache.match(SHARED_FILE);
    if (!response) return null;
    if (remove) await cache.delete(SHARED_FILE);
    const blob = await response.blob();
    const name = decodeURIComponent(response.headers.get('x-file-name') ?? '') || 'shared';
    let type = blob.type || response.headers.get('content-type') || '';
    // Some apps share without a type, which the service worker stores as application/octet-stream.
    if (type === '' || type === 'application/octet-stream') type = sniffType(new Uint8Array(await blob.slice(0, 12).arrayBuffer())) || type;
    return new File([blob], name, { type });
  } catch {
    return null;
  }
}
