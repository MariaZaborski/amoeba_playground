// The service worker of the installed app. Plain JavaScript, outside src/ so the page typecheck leaves it alone. The
// build copies it to /sw.js with the site's files in place of PRECACHE and a hash of their contents in place of
// VERSION (vite.config.ts, `serviceWorker`).
//
// - Offline: every file of the site is cached at install. Pages are fetched from the network first and from the
//   cache when offline; everything else comes from the cache first (file names carry a content hash).
// - Share target: Android's Share menu POSTs the shared file to /share-target. It is kept in a local cache, never
//   sent anywhere. The home page shows it and lets the person pick a tool, which takes it out of there as it opens
//   (web/src/pwa/shared.ts).
// - Updates: a new version waits until every tab of the old one is closed, so an open page never loses the files it
//   still needs (such as the export module, loaded only when someone exports).

const PRECACHE = self.__PRECACHE__;
const CACHE = `amoeba-${self.__VERSION__}`;
const SHARE_CACHE = 'amoeba-share';
const SHARED_FILE = '/shared-file';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('amoeba-') && k !== CACHE && k !== SHARE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(receiveShare(request));
    return;
  }
  if (request.method !== 'GET') return;
  event.respondWith(request.mode === 'navigate' ? networkFirst(request) : cacheFirst(request));
});

async function receiveShare(request) {
  const cache = await caches.open(SHARE_CACHE);
  await cache.delete(SHARED_FILE);
  try {
    const file = (await request.formData()).getAll('file').find((f) => f instanceof File);
    if (file) {
      const headers = { 'content-type': file.type || 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name) };
      await cache.put(SHARED_FILE, new Response(file, { headers }));
    }
  } catch {
    // Not a form: the home page says there is no file.
  }
  return Response.redirect('/?shared', 303);
}

async function networkFirst(request) {
  try {
    return await fetch(request);
  } catch (e) {
    const cached = await caches.match(request, { ignoreSearch: true, ignoreVary: true });
    if (cached) return cached;
    throw e;
  }
}

// ignoreVary: scripts are requested with an Origin header that the install did not send, and some servers vary on it.
async function cacheFirst(request) {
  return (await caches.match(request, { ignoreVary: true })) ?? fetch(request);
}
