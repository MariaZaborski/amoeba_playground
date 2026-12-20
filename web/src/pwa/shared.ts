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
 * and the query from the address, so a reload does not open it again.
 */
export async function takeSharedFile(): Promise<File | null> {
  const params = new URLSearchParams(location.search);
  if (!params.has('shared')) return null;
  params.delete('shared');
  const query = params.toString();
  window.history.replaceState(window.history.state, '', location.pathname + (query ? `?${query}` : '') + location.hash);
  return readSharedFile(true);
}

/** The file shared to the app, left in the cache for the tool the person picks; null when there is none. */
export function peekSharedFile(): Promise<File | null> {
  return readSharedFile(false);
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
    return new File([blob], name, { type: blob.type || response.headers.get('content-type') || '' });
  } catch {
    return null;
  }
}
