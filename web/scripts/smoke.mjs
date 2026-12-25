// Smoke test of the Impact Frames page in a real browser, for a deployed address or `pnpm -C web preview`.
//
//   pnpm -C web smoke [URL]        (default: the public demo; use http://localhost:4173/impact/ for a local build)
//
// Checks: the Haskell timeline loads; an image opens; the sliders and impact point drag work; dragging an impact's pin
// along the ruler moves its flashes and undo puts them back; the frames ZIP holds
// 48 PNGs of which exactly frames 1 to 6 are light or shadow frames; the GIF, APNG and lossless MOV start as those formats do;
// the PNG of the frame on screen is opaque and the lines-only PNG is mostly transparent with some lines; a transparent
// picture offers a background, and a colour chosen there fills behind it;
// nothing is sent over the network once the page has loaded (fetching the site's own scripts and wasm modules, such
// as the MP4 encoder or the GIF/APNG writer, is the one allowed exception); no CSP errors.
//
// Needs Chromium for Playwright (`pnpm -C web exec playwright install chromium`). CI runs it on the built
// site. Exit code 0 when every check passes, 1 when one fails, 2 when Playwright cannot be loaded.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const address = process.argv[2] ?? process.env.SMOKE_URL ?? 'https://amoeba-playground-deploy.pages.dev/impact/';
const url = new URL('?blank', address).href; // without the demo, which has a check of its own
const EXPECTED_FRAMES = 48;
const EXPECTED_FLASHES = [1, 2, 3, 4]; // 1-based, from the default sakuga preset (contract/presets/sakuga.json)

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error('Playwright could not be loaded. Run: pnpm -C web install && pnpm -C web exec playwright install chromium');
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

  // A mid-grey picture with a few shapes, so both a light frame (on black) and a shadow frame (on white) are far
  // from the others.
  const png = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 480;
    const g = c.getContext('2d');
    g.fillStyle = '#7c8494';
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
  await page.waitForSelector('.frame:not([hidden]) canvas', { timeout: 30000 });
  check('an image opens and the controls appear', await page.isVisible('text=Export…'));

  await page.getByLabel('Intensity', { exact: true }).fill('0.9');
  await page.getByLabel('Length', { exact: true }).fill('0.4');
  const box = await page.locator('canvas').boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  check('no error message after moving the sliders and the impact point', (await page.locator('[role=alert]').count()) === 0);

  const intensity = page.getByLabel('Intensity', { exact: true });
  await intensity.fill('0.2');
  await page.keyboard.press('Control+z');
  const undone = await intensity.inputValue();
  await page.keyboard.press('Control+Shift+z');
  const redone = await intensity.inputValue();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  check('undo and redo move the intensity back and forth', undone === '0.9' && redone === '0.2' && (await intensity.inputValue()) === '0.9', `${undone}, ${redone}`);

  phase = 'move an impact';
  // Where the light and shadow cells sit on the ruler, as frame numbers (0-based).
  const flashCells = () => page.evaluate(() => {
    const row = document.querySelector('.cells').getBoundingClientRect();
    const count = Number(document.querySelector('.scrub').max) + 1;
    return [...document.querySelectorAll('.cells .cell')].map((el) => Math.round(((el.getBoundingClientRect().left - row.left) / row.width) * count));
  });
  const before = await flashCells();
  const pin = await page.locator('.pin').first().boundingBox();
  const pinRow = await page.locator('.pins').boundingBox();
  await page.mouse.move(pin.x + pin.width / 2, pin.y + pin.height / 2);
  await page.mouse.down();
  await page.mouse.move(pinRow.x + pinRow.width * ((before[0] + 20.5) / EXPECTED_FRAMES), pin.y + pin.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const moved = await flashCells();
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  const back = await flashCells();
  check(
    'dragging the pin 20 frames later moves its flashes, and undo puts them back',
    JSON.stringify(moved) === JSON.stringify(before.map((c) => c + 20)) && JSON.stringify(back) === JSON.stringify(before),
    `${JSON.stringify(before)} → ${JSON.stringify(moved)} → ${JSON.stringify(back)}`,
  );

  phase = 'frames export';
  const exportAs = async (format, button) => {
    await page.getByRole('button', { name: 'Export…' }).click();
    await page.locator('.export-dialog .format', { hasText: format }).click();
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 300000 }), page.getByRole('button', { name: button }).click()]);
    return file;
  };
  const download = await exportAs('PNG frames (ZIP)', 'Download frames (ZIP)');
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

  phase = 'gif and apng export';
  const startsWith = async (file, bytes) => {
    const path = join(mkdtempSync(join(tmpdir(), 'amoeba-smoke-')), file.suggestedFilename());
    await file.saveAs(path);
    const head = readFileSync(path).subarray(0, bytes.length);
    return bytes.every((b, i) => head[i] === b);
  };
  check('the GIF downloads and starts with GIF89a', await startsWith(await exportAs('GIF', 'Download GIF'), [...Buffer.from('GIF89a')]));
  check('the APNG downloads and starts with the PNG signature', await startsWith(await exportAs('APNG', 'Download APNG'), [137, 80, 78, 71, 13, 10, 26, 10]));
  check('the lossless MOV downloads and starts as a QuickTime file', await startsWith(await exportAs('Lossless video (MOV)', 'Download MOV'), [0, 0, 0, 20, ...Buffer.from('ftypqt  ')]));

  phase = 'single png export';
  // Count transparent, partly covered and opaque pixels of a downloaded PNG.
  const alphaOf = async (file) => {
    const path = join(mkdtempSync(join(tmpdir(), 'amoeba-smoke-')), file.suggestedFilename());
    await file.saveAs(path);
    return page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { premultiplyAlpha: 'none' });
      const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
      g.drawImage(bitmap, 0, 0);
      const d = g.getImageData(0, 0, bitmap.width, bitmap.height).data;
      const counts = { width: bitmap.width, height: bitmap.height, clear: 0, partial: 0, opaque: 0 };
      for (let i = 3; i < d.length; i += 4) counts[d[i] === 0 ? 'clear' : d[i] === 255 ? 'opaque' : 'partial']++;
      return counts;
    }, readFileSync(path).toString('base64'));
  };
  const shown = await exportAs('This frame (PNG)', 'Download frame (PNG)');
  const frameAlpha = await alphaOf(shown);
  check('the PNG of the frame on screen is full size and opaque', frameAlpha.width === 640 && frameAlpha.height === 480 && frameAlpha.opaque === 640 * 480, `${shown.suggestedFilename()}, ${JSON.stringify(frameAlpha)}`);
  // Opening the dialog paused the loop; frame 1 is a light frame with its burst.
  await page.getByLabel('Frame', { exact: true }).fill('0');
  const lines = await exportAs('Lines only (PNG)', 'Download lines (PNG)');
  const linesAlpha = await alphaOf(lines);
  const linePixels = linesAlpha.opaque + linesAlpha.partial;
  check('the lines-only PNG is mostly transparent and holds some lines', linesAlpha.width === 640 && linesAlpha.clear > linePixels && linePixels > 500, `${lines.suggestedFilename()}, ${JSON.stringify(linesAlpha)}`);

  phase = 'mp4 export';
  await page.getByRole('button', { name: 'Export…' }).click();
  await page.locator('.export-dialog .format', { hasText: 'MP4 video' }).click();
  await page.getByRole('button', { name: 'Download MP4' }).click();
  const mp4 = await Promise.race([
    page.waitForEvent('download', { timeout: 180000 }).then((d) => `downloaded ${d.suggestedFilename()}`),
    page.waitForSelector('[role=alert]', { timeout: 180000 }).then(async (el) => `this browser said: ${(await el.textContent()).trim()}`),
  ]);
  console.log(`INFO  MP4: ${mp4}`);

  phase = 'background';
  // A transparent picture with an opaque bar down the middle; behind it, the default background colour.
  const cutout = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 400;
    const g = c.getContext('2d');
    g.fillStyle = '#2b6f9e';
    g.fillRect(280, 0, 80, 400);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await page.setInputFiles('input[type=file]', { name: 'cutout.png', mimeType: 'image/png', buffer: Buffer.from(cutout) });
  await page.waitForSelector('legend:text-is("Background")', { timeout: 30000 });
  await page.getByLabel('Color', { exact: true }).check();
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.waitForTimeout(500);
  // Share of pixels within reach of the default colour #f2e6c9 (lines and the bar cover the rest).
  const filled = await page.evaluate(() => {
    const canvas = document.querySelector('.frame canvas');
    const g = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d');
    g.drawImage(canvas, 0, 0);
    const d = g.getImageData(0, 0, canvas.width, canvas.height).data;
    let near = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 0xf2) + Math.abs(d[i + 1] - 0xe6) + Math.abs(d[i + 2] - 0xc9) < 30) near++;
    return near / (d.length / 4);
  });
  check('a transparent picture offers a background, and the chosen colour fills behind it', filled > 0.3, `${Math.round(filled * 100)}% of pixels`);

  phase = 'link';
  // Copy a preset link, open it in a new tab, open the same picture there: the settings come back, intense mode waits
  // for a yes, and the link leaves the address bar.
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
  await page.getByLabel('Intensity', { exact: true }).fill('0.35');
  await page.getByLabel(/Intense mode:/).check();
  await page.getByRole('button', { name: 'Copy link' }).click();
  await page.waitForSelector('text=Link copied.', { timeout: 10000 });
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const tab = await context.newPage();
  tab.on('pageerror', (e) => consoleErrors.push(String(e)));
  await tab.goto(link.replace('#', '?blank#'), { waitUntil: 'networkidle' });
  await tab.waitForSelector('text=Open a picture or clip to use them', { timeout: 30000 });
  await tab.setInputFiles('input[type=file]', { name: 'cutout.png', mimeType: 'image/png', buffer: Buffer.from(cutout) });
  await tab.waitForSelector('text=Settings from the link are in', { timeout: 30000 });
  const got = {
    intensity: await tab.getByLabel('Intensity', { exact: true }).inputValue(),
    color: await tab.getByLabel('Color', { exact: true }).isChecked(),
    intense: await tab.getByLabel(/Intense mode:/).isChecked(),
    asked: await tab.isVisible('text=Turn on intense mode'),
    hash: await tab.evaluate(() => location.hash),
  };
  check(
    'a copied link brings the settings to a new tab, asks before intense mode and leaves the address',
    got.intensity === '0.35' && got.color && !got.intense && got.asked && got.hash === '',
    `${JSON.stringify(got)}, link of ${link.length} characters`,
  );
  await tab.close();

  phase = 'demo';
  // Opened plainly, the tool shows a demo until a picture of one's own takes its place.
  const demo = await context.newPage();
  demo.on('pageerror', (e) => consoleErrors.push(String(e)));
  await demo.goto(address, { waitUntil: 'networkidle' });
  const strip = demo.getByText('This is a demo.');
  const greeted = await strip.waitFor({ timeout: 60000 }).then(() => demo.locator('.frame canvas').waitFor({ timeout: 60000 })).then(() => true, () => false);
  const canExport = await demo.getByRole('button', { name: 'Export…' }).isEnabled({ timeout: 5000 }).catch(() => false);
  await demo.setInputFiles('input[type=file][accept*=video]', { name: 'own.png', mimeType: 'image/png', buffer: Buffer.from(cutout) });
  const replaced = await strip.waitFor({ state: 'detached', timeout: 60000 }).then(() => true, () => false);
  check("the page opens with a demo that can be exported, until one's own picture replaces it", greeted && canExport && replaced, JSON.stringify({ greeted, canExport, replaced }));
  await demo.close();

  // A link opened on the demo shows there at once, and stays for the picture that follows.
  const linked = await context.newPage();
  linked.on('pageerror', (e) => consoleErrors.push(String(e)));
  await linked.goto(link, { waitUntil: 'networkidle' });
  await linked.waitForSelector('text=Settings from the link are in', { timeout: 30000 });
  const onDemo = await linked.getByLabel('Intensity', { exact: true }).inputValue();
  await linked.setInputFiles('input[type=file][accept*=video]', { name: 'cutout.png', mimeType: 'image/png', buffer: Buffer.from(cutout) });
  await linked.getByText('This is a demo.').waitFor({ state: 'detached', timeout: 30000 });
  await linked.waitForSelector('text=Settings from the link are in', { timeout: 30000 });
  const onOwn = await linked.getByLabel('Intensity', { exact: true }).inputValue();
  check("a link opened on the demo goes on to one's own picture", onDemo === '0.35' && onOwn === '0.35', `${onDemo}, then ${onOwn}`);
  await linked.close();

  const origin = new URL(url).origin;
  const ownCode = (r) => r.method === 'GET' && r.url.startsWith(`${origin}/assets/`) && /\.(js|wasm)$/.test(r.url);
  const stray = requestsAfterLoad.filter((r) => !ownCode(r));
  check('nothing was sent over the network after the page loaded, beyond fetching this site\'s own code', stray.length === 0, stray.map((r) => `${r.phase}: ${r.method} ${r.url}`).join(', '));

  phase = 'app';
  // The installable app: a manifest with a share target, a service worker that receives a shared file without sending
  // it anywhere, and a tool that opens offline. Checked after the network check, since a share is a POST.
  const manifest = await page.evaluate(async () => {
    const m = await (await fetch(document.querySelector('link[rel=manifest]').href)).json();
    return { share: m.share_target?.action, icons: m.icons?.length ?? 0, start: m.start_url };
  });
  check('the app has a manifest with icons and a share target', manifest.share === '/share-target' && manifest.icons >= 2, JSON.stringify(manifest));
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 30000 });
  const share = await page.evaluate(async (bytes) => {
    const form = new FormData();
    form.append('file', new File([new Uint8Array(bytes)], 'shared.png', { type: 'image/png' }));
    const r = await fetch('/share-target', { method: 'POST', body: form, redirect: 'manual' });
    return r.type;
  }, cutout);
  await page.goto(new URL('/impact/?shared', url).href, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Export…', { timeout: 30000 });
  check('a file shared to the app opens in Impact Frames, and the address drops ?shared', share === 'opaqueredirect' && new URL(page.url()).search === '', `${share}, ${page.url()}`);
  await context.setOffline(true);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.backend', { timeout: 30000 });
  await page.setInputFiles('input[type=file]', { name: 'offline.png', mimeType: 'image/png', buffer: Buffer.from(cutout) });
  await page.waitForSelector('text=Export…', { timeout: 30000 });
  check('offline, the tool still opens and runs the Haskell timeline', (await page.textContent('.backend')).includes('Haskell'), (await page.textContent('.backend')).trim());
  await context.setOffline(false);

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
