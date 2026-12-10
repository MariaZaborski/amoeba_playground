// Smoke test of the Impact Frames page in a real browser, for a deployed address or `pnpm -C web preview`.
//
//   pnpm -C web smoke [URL]        (default: the public demo; use http://localhost:4173/impact/ for a local build)
//
// Checks: the Haskell timeline loads; an image opens; the sliders and center drag work; the frames ZIP holds
// 48 PNGs of which exactly frames 1 and 3 are flashes; nothing is sent over the network once the page has
// loaded (the MP4 encoder chunk, a script from the same site, is the one allowed exception); no CSP errors.
//
// Needs Playwright installed on the machine. It is deliberately not a dependency of this project, so
// this is not part of `pnpm test` or CI. Exit code 0 when every check passes, 1 when one fails, 2 when
// Playwright is missing.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const url = process.argv[2] ?? process.env.SMOKE_URL ?? 'https://amoeba-playground-deploy.pages.dev/impact/';
const EXPECTED_FRAMES = 48;
const EXPECTED_FLASHES = [1, 3]; // 1-based, from the punch preset (contract/presets/punch.json)

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  try {
    ({ chromium } = createRequire(import.meta.url)('playwright')); // also finds a global install through NODE_PATH
  } catch {
    chromium = undefined;
  }
}
if (!chromium) {
  console.error('Playwright is not installed. Install it (for example: npm i -g playwright && npx playwright install chromium) and run again.');
  process.exit(2);
}

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const browser = await chromium.launch();
const context = await browser.newContext({ acceptDownloads: true });
const page = await context.newPage();

const consoleErrors = [];
let loaded = false;
let phase = 'load';
const requestsAfterLoad = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
page.on('pageerror', (e) => consoleErrors.push(String(e)));
page.on('request', (r) => {
  if (loaded && /^(https?|wss?):/.test(r.url())) requestsAfterLoad.push({ phase, method: r.method(), url: r.url() });
});
page.on('websocket', (w) => loaded && requestsAfterLoad.push({ phase, method: 'WS', url: w.url() }));

try {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('.backend', { timeout: 30000 });
  loaded = true;

  check('the Haskell timeline runs', (await page.textContent('.backend')).includes('Haskell'), (await page.textContent('.backend')).trim());

  // A dark picture with a few lighter shapes, so an inverted flash frame is far from the others.
  const png = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 480;
    const g = c.getContext('2d');
    g.fillStyle = '#1c2434';
    g.fillRect(0, 0, 640, 480);
    g.fillStyle = '#c85a3c';
    g.beginPath();
    g.arc(320, 220, 100, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#e6d296';
    g.fillRect(60, 340, 200, 100);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  phase = 'open image and edit';
  await page.setInputFiles('input[type=file]', { name: 'smoke.png', mimeType: 'image/png', buffer: Buffer.from(png) });
  await page.waitForSelector('canvas:not([hidden])', { timeout: 30000 });
  check('an image opens and the controls appear', await page.isVisible('text=Download frames (PNG)'));

  await page.locator('input[type=range]').first().fill('0.9');
  await page.locator('input[type=range]').nth(1).fill('0.4');
  const box = await page.locator('canvas').boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  check('no error message after moving the sliders and the center', (await page.locator('[role=alert]').count()) === 0);

  phase = 'frames export';
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 180000 }), page.click('text=Download frames (PNG)')]);
  const zipPath = join(mkdtempSync(join(tmpdir(), 'amoeba-smoke-')), download.suggestedFilename());
  await download.saveAs(zipPath);
  const zipBytes = readFileSync(zipPath);
  check('the frames ZIP downloads', zipBytes.length > 0, `${download.suggestedFilename()}, ${zipBytes.length} bytes`);

  // Read the stored ZIP and decode every PNG in the page; a flash frame is one far from the typical frame.
  const analysis = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    const frames = [];
    for (let o = 0; view.getUint32(o, true) === 0x04034b50; ) {
      const size = view.getUint32(o + 18, true);
      const nameLength = view.getUint16(o + 26, true);
      const extraLength = view.getUint16(o + 28, true);
      const start = o + 30 + nameLength + extraLength;
      const bitmap = await createImageBitmap(new Blob([bytes.slice(start, start + size)], { type: 'image/png' }));
      const c = new OffscreenCanvas(bitmap.width, bitmap.height);
      const g = c.getContext('2d');
      g.drawImage(bitmap, 0, 0);
      frames.push(g.getImageData(0, 0, bitmap.width, bitmap.height).data);
      o = start + size;
    }
    const n = frames[0].length;
    const median = new Float32Array(n);
    const column = new Float32Array(frames.length);
    for (let i = 0; i < n; i++) {
      if (i % 4 === 3) continue; // alpha
      for (let f = 0; f < frames.length; f++) column[f] = frames[f][i];
      median[i] = Float32Array.from(column).sort()[frames.length >> 1];
    }
    const distance = frames.map((d) => {
      let sum = 0;
      for (let i = 0; i < n; i += 4) sum += Math.abs(d[i] - median[i]) + Math.abs(d[i + 1] - median[i + 1]) + Math.abs(d[i + 2] - median[i + 2]);
      return sum / (n / 4) / 3;
    });
    return { count: frames.length, distance };
  }, zipBytes.toString('base64'));

  check(`the ZIP holds ${EXPECTED_FRAMES} frames`, analysis.count === EXPECTED_FRAMES, `${analysis.count}`);
  const sorted = [...analysis.distance].sort((a, b) => a - b);
  const threshold = Math.max(40, 3 * sorted[sorted.length >> 1]);
  const flashes = analysis.distance.flatMap((d, i) => (d > threshold ? [i + 1] : []));
  check(`exactly frames ${EXPECTED_FLASHES.join(' and ')} are flashes`, JSON.stringify(flashes) === JSON.stringify(EXPECTED_FLASHES), `found ${JSON.stringify(flashes)}`);

  const duringFrames = requestsAfterLoad.filter((r) => r.phase !== 'mp4 export');
  check('nothing was sent over the network after the page loaded', duringFrames.length === 0, duringFrames.map((r) => r.url).join(', '));

  phase = 'mp4 export';
  await page.click('text=Download MP4');
  const mp4 = await Promise.race([
    page.waitForEvent('download', { timeout: 180000 }).then((d) => `downloaded ${d.suggestedFilename()}`),
    page.waitForSelector('[role=alert]', { timeout: 180000 }).then(async (el) => `this browser said: ${(await el.textContent()).trim()}`),
  ]);
  console.log(`INFO  MP4: ${mp4}`);
  const origin = new URL(url).origin;
  const stray = requestsAfterLoad.filter((r) => r.phase === 'mp4 export' && !(r.method === 'GET' && r.url.startsWith(`${origin}/assets/`) && r.url.endsWith('.js')));
  check('the MP4 export only fetched a script from this site', stray.length === 0, stray.map((r) => r.url).join(', '));

  const csp = consoleErrors.filter((m) => /content security policy|refused to/i.test(m));
  check('no Content-Security-Policy errors', csp.length === 0, csp.join(' | '));
  const other = consoleErrors.filter((m) => !csp.includes(m));
  check('no other console errors', other.length === 0, other.join(' | '));
} catch (e) {
  check('the run finished', false, String(e));
} finally {
  await browser.close();
}

const failed = results.filter((ok) => !ok).length;
console.log(failed === 0 ? `\nAll ${results.length} checks passed.` : `\n${failed} of ${results.length} checks failed.`);
process.exit(failed === 0 ? 0 : 1);
