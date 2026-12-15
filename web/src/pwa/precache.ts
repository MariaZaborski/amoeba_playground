// Which URLs the service worker caches at install, from the files a build writes. Used by vite.config.ts; no DOM here.

/** Files that are served but never fetched by the app. */
const SKIP = new Set(['_headers', 'sw.js']);

/** Site-relative file names (`impact/index.html`, `assets/x.js`) to the URLs the app requests (`/impact/`, `/assets/x.js`), sorted. */
export function precacheUrls(fileNames: string[]): string[] {
  const urls = fileNames
    .map((f) => f.replace(/\\/g, '/').replace(/^\/+/, ''))
    .filter((f) => !SKIP.has(f) && !f.endsWith('.map'))
    .map((f) => (f === 'index.html' ? '/' : f.endsWith('/index.html') ? `/${f.slice(0, -'index.html'.length)}` : `/${f}`));
  return [...new Set(urls)].sort();
}

/** The worker's source with its list of URLs and its version (a hash of everything it caches) filled in. */
export function serviceWorkerSource(template: string, urls: string[], version: string): string {
  return template.replace('self.__PRECACHE__', JSON.stringify(urls)).replace('self.__VERSION__', JSON.stringify(version));
}
