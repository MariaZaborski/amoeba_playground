// Smoke test of the Manga / Riso page in a real browser, for a deployed address or `pnpm -C web preview`.
//
//   pnpm -C web smoke:riso [URL]   (default: the public demo; use http://localhost:4173/riso/ for a local build)
//
// Checks: a colour picture opens and prints; cropped to the page, white cut-out art prints without a dark rim and a
// picture whose left half is transparent prints bare paper there; Light and New are the defaults; the boil changes
// the print between frames; the controls and Undo are locked while an export draws; the GIF and the frames ZIP
// come out as those formats; a copied link, opened again on the same picture, prints the same pixels; each tool
// points the other tool's link there; the print kit saves a file per ink, also for a folded sheet of four pages with an
// ink for lines only; a frame of a picture over 1920 pixels comes out as a PNG of its size; nothing is sent over the network once the page has loaded (fetching the site's own scripts and
// wasm modules is the one allowed exception); no CSP errors.
//
// Needs Chromium for Playwright (`pnpm -C web exec playwright install chromium`). Exit code 0 when every check
// passes, 1 when one fails, 2 when Playwright cannot be loaded.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const url = process.argv[2] ?? process.env.SMOKE_URL ?? 'https://amoeba-playground-deploy.pages.dev/riso/';
const PAPER_WHITE = [255, 255, 255];
const TOLERANCE = 6;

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

/** A test picture as PNG bytes: flat colours and black line art, with the left half transparent if asked. */
const picture = (transparentLeft) =>
  page.evaluate(async (transparentLeft) => {
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = 600;
    const g = c.getContext('2d');
    g.fillStyle = '#f2c9a8';
    g.fillRect(0, 0, 800, 600);
    g.fillStyle = '#e04a86';
    g.beginPath();
    g.arc(560, 300, 150, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#141414';
    g.lineWidth = 6;
    g.stroke();
    g.fillStyle = '#2f6fd0';
    g.fillRect(120, 120, 160, 360);
    g.strokeRect(120, 120, 160, 360);
    if (transparentLeft) g.clearRect(0, 0, 400, 600);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, transparentLeft);

/** A white disk on a transparent background, as PNG bytes: cut-out art with nothing to print. Larger than the
 * separation's 1024-pixel coverage texture, so the picture is sampled between its pixels. */
const whiteDisk = () =>
  page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 1600, height: 1200 });
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(800, 600, 400, 0, Math.PI * 2);
    g.fill();
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });

/** How many pixels within 4 canvas pixels of a circle (centre and radius as fractions of the width) are clearly
 * darker than the paper, and how many were looked at. */
const darkOnRing = (on, cx, cy, r) =>
  on.evaluate(
    ({ cx, cy, r, paper }) => {
      const c = document.querySelector('canvas');
      const t = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });
      const g = t.getContext('2d');
      g.drawImage(c, 0, 0);
      const d = g.getImageData(0, 0, t.width, t.height).data;
      const [x0, y0, radius] = [cx * t.width, cy * t.height, r * t.width];
      let ring = 0;
      let dark = 0;
      for (let y = 0; y < t.height; y++)
        for (let x = 0; x < t.width; x++) {
          if (Math.abs(Math.hypot(x + 0.5 - x0, y + 0.5 - y0) - radius) > 4) continue;
          ring++;
          const i = 4 * (y * t.width + x);
          if ([0, 1, 2].some((k) => d[i + k] < paper[k] - 40)) dark++;
        }
      return { dark, ring };
    },
    { cx, cy, r, paper: PAPER_WHITE },
  );

/** The names in a ZIP, from its central directory. */
function zipNames(b) {
  const names = [];
  for (let at = b.readUInt32LE(b.length - 6); b.readUInt32LE(at) === 0x02014b50; ) {
    const length = b.readUInt16LE(at + 28);
    names.push(b.toString('utf8', at + 46, at + 46 + length));
    at += 46 + length + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return names;
}

/** Mean colour of a square of the print, in canvas pixels, read from the preview canvas. */
const meanColour = (on, x, y, size = 15) =>
  on.evaluate(
    ({ x, y, size }) => {
      const c = document.querySelector('canvas');
      const t = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });
      const g = t.getContext('2d');
      g.drawImage(c, 0, 0);
      const d = g.getImageData(Math.round(x * c.width) - (size >> 1), Math.round(y * c.height) - (size >> 1), size, size).data;
      const sum = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
      return sum.map((s) => Math.round(s / (d.length / 4)));
    },
    { x, y, size },
  );

/** A digest of every pixel of the preview canvas. */
const canvasDigest = (on) =>
  on.evaluate(async () => {
    const c = document.querySelector('canvas');
    const t = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });
    const g = t.getContext('2d');
    g.drawImage(c, 0, 0);
    const hash = await crypto.subtle.digest('SHA-256', g.getImageData(0, 0, t.width, t.height).data);
    return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  });

const open = async (on, name, bytes) => {
  await on.setInputFiles('input[type=file]:not([multiple])', { name, mimeType: 'image/png', buffer: Buffer.from(bytes) });
  await on.waitForSelector('canvas:not([hidden])', { timeout: 30000 });
  await on.waitForTimeout(800);
};

const download = async (format, button) => {
  await page.getByRole('button', { name: 'Export…' }).click();
  await page.locator('dialog label.format', { hasText: format }).click();
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.getByRole('button', { name: button }).click()]);
  const path = join(mkdtempSync(join(tmpdir(), 'riso-smoke-')), file.suggestedFilename());
  await file.saveAs(path);
  return readFileSync(path);
};

/** A picture larger than the video's 1920 pixels, as a file for setInputFiles. */
const largePicture = async () => ({
  name: 'large.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    await page.evaluate(async () => {
      const g = new OffscreenCanvas(2401, 1800).getContext('2d');
      g.fillStyle = '#e8dcc0';
      g.fillRect(0, 0, 2401, 1800);
      g.fillStyle = '#c8372d';
      g.fillRect(800, 500, 800, 800);
      return Array.from(new Uint8Array(await (await g.canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()));
    }),
  ),
});
/** A PNG's width and height, from its header. */
const pngSize = (bytes) => `${bytes.readUInt32BE(16)} × ${bytes.readUInt32BE(20)}`;

try {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Choose a file', { timeout: 30000 });
  loaded = true;

  const pressed = (name) => page.getByRole('button', { name, exact: true }).getAttribute('aria-pressed');
  check('Light and New are the defaults', (await pressed('Light')) === 'true' && (await pressed('New')) === 'true');

  phase = 'open a colour picture';
  const colour = await picture(false);
  await open(page, 'colour.png', colour);
  const inked = await meanColour(page, 0.25, 0.5, 31);
  check('a colour picture opens and prints ink', inked.some((v) => v < 200), `mean ${inked}`);

  // Several samples, since two taken one loop (4 frames) apart would match.
  const samples = new Set();
  for (let i = 0; i < 6; i++) {
    samples.add(await canvasDigest(page));
    await page.waitForTimeout(110);
  }
  check('the boil changes the print between frames', samples.size > 1, `${samples.size} different prints in 6 samples`);

  phase = 'export';
  // Change a setting first so Undo has something to undo, then look at the controls as the export starts.
  await page.getByRole('button', { name: 'Zine', exact: true }).click();
  await page.getByRole('button', { name: 'Export…' }).click();
  await page.locator('dialog label.format', { hasText: 'GIF' }).click();
  const [frozenGif, frozen] = await Promise.all([
    page.waitForEvent('download', { timeout: 120000 }),
    page.evaluate(async () => {
      const byText = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
      byText('Download GIF').click();
      await new Promise((ok) => setTimeout(ok, 0));
      return { look: byText('Light').matches(':disabled'), undo: byText('Undo').matches(':disabled'), exporting: /Exporting/.test(document.body.textContent) };
    }),
  ]);
  await frozenGif.cancel();
  check('the controls and Undo are locked while an export draws', frozen.exporting && frozen.look && frozen.undo, JSON.stringify(frozen));
  await page.getByRole('button', { name: 'Light', exact: true }).click();

  const gif = await download('GIF', 'Download GIF');
  check('the GIF starts as a GIF does', gif.subarray(0, 6).toString('latin1') === 'GIF89a', `${gif.length} bytes`);
  const zip = await download('PNG frames', 'Download frames (ZIP)');
  const names = [...zip.toString('latin1').matchAll(/PK\x01\x02[\s\S]{42}([\w-]+\.png)/g)].map((m) => m[1]);
  check('the frames ZIP holds the 4 frames of the boil as PNGs', names.length === 4, names.join(', '));

  phase = 'transparent picture';
  await page.getByLabel('Behind the page').selectOption('crop');
  await open(page, 'disk.png', await whiteDisk());
  const rim = await darkOnRing(page, 0.5, 0.5, 0.25);
  check('white cut-out art has no dark rim at its edge', rim.dark === 0, `${rim.dark} of ${rim.ring} rim pixels are dark`);
  await open(page, 'half.png', await picture(true));
  const paper = await meanColour(page, 0.25, 0.5);
  check(
    'a transparent half prints as bare paper',
    paper.every((v, k) => Math.abs(v - PAPER_WHITE[k]) <= TOLERANCE),
    `mean ${paper}, paper ${PAPER_WHITE}`,
  );

  phase = 'link';
  // Freeze the print on frame 0 with settings that differ from the defaults, copy the link, open it again, open
  // the same picture: the print is the same, pixel for pixel.
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
  await page.getByRole('button', { name: 'Zine', exact: true }).click();
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await page.getByRole('button', { name: 'Boil: on' }).click();
  await page.waitForTimeout(500);
  const before = await canvasDigest(page);
  await page.getByRole('button', { name: 'Copy link' }).click();
  await page.waitForSelector('text=Link copied.', { timeout: 10000 });
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const half = await picture(true);
  const tab = await context.newPage(); // the page loaded again from the link
  tab.on('pageerror', (e) => consoleErrors.push(String(e)));
  await tab.goto(link, { waitUntil: 'networkidle' });
  await tab.waitForSelector('text=Open a picture to use them', { timeout: 30000 });
  await open(tab, 'half.png', half);
  await tab.waitForSelector('text=Settings from the link are in', { timeout: 30000 });
  await tab.waitForTimeout(500);
  const after = await canvasDigest(tab);
  check('a copied link prints the same pixels on the same picture', before === after, `link of ${link.length} characters`);
  await tab.close();

  const shop = await context.newPage();
  shop.on('pageerror', (e) => consoleErrors.push(String(e)));
  await shop.goto(url, { waitUntil: 'networkidle' });
  await open(shop, 'half.png', half);
  await shop.getByRole('button', { name: 'Print kit' }).click();
  await shop.getByText('Studio in Brazil').click();
  const save = shop.getByRole('button', { name: 'Save ZIP (4 files)' });
  await save.waitFor({ timeout: 60000 });
  const [kit] = await Promise.all([shop.waitForEvent('download', { timeout: 180000 }), save.click()]);
  const made = zipNames(readFileSync(await kit.path())).join(' ');
  check('the print kit has a file per ink, the proof and the sheet', made === 'half_1_fluorescent-pink.pdf half_2_blue.pdf half_proof.png half_info.txt', made);

  await shop.getByRole('button', { name: 'Close' }).click();
  await shop.locator('select').and(shop.getByLabel('Ink for lines only')).selectOption('black');
  await shop.getByRole('button', { name: 'Print kit' }).click();
  const [chooser] = await Promise.all([shop.waitForEvent('filechooser'), shop.getByRole('button', { name: 'Add pages…' }).click()]);
  await chooser.setFiles(['b', 'c', 'd'].map((n) => ({ name: `${n}.png`, mimeType: 'image/png', buffer: Buffer.from(half) })));
  await shop.getByLabel(/^Finished size/).and(shop.locator('select')).selectOption('a6');
  await shop.getByLabel('Color proof').uncheck();
  const zine = shop.getByRole('button', { name: 'Save ZIP (7 files)' });
  await zine.waitFor({ timeout: 60000 });
  const [booklet] = await Promise.all([shop.waitForEvent('download', { timeout: 180000 }), zine.click()]);
  const pages = zipNames(readFileSync(await booklet.path())).sort().join(' ');
  const inks = ['1_fluorescent-pink.pdf', '2_blue.pdf', '3_black.pdf'];
  check('four pages make both sides of one folded sheet', pages === [...inks.map((i) => `half_1back_${i}`), ...inks.map((i) => `half_1front_${i}`), 'half_info.txt'].join(' '), pages);
  await shop.close();

  phase = 'large picture';
  const large = await context.newPage();
  large.on('pageerror', (e) => consoleErrors.push(String(e)));
  await large.goto(url, { waitUntil: 'networkidle' });
  await large.setInputFiles('input[type=file]', await largePicture());
  await large.waitForFunction(() => document.querySelector('canvas')?.width >= 1920, null, { timeout: 30000 });
  await large.locator('select').and(large.getByLabel('Behind the page')).selectOption('crop');
  await large.getByRole('button', { name: 'Export…' }).click();
  await large.locator('.export-dialog .format', { hasText: 'This frame (PNG)' }).click();
  const [still] = await Promise.all([large.waitForEvent('download', { timeout: 120000 }), large.getByRole('button', { name: 'Download frame (PNG)' }).click()]);
  const size = pngSize(readFileSync(await still.path()));
  check("a frame as a PNG keeps the picture's own size", size === '2401 × 1800', size);
  await large.close();

  // Each tool sends the other tool's link there instead of calling it broken.
  const inImpact = await context.newPage();
  inImpact.on('pageerror', (e) => consoleErrors.push(String(e)));
  await inImpact.goto(link.replace('/riso/', '/impact/'), { waitUntil: 'networkidle' });
  const toRiso = inImpact.getByRole('link', { name: 'Open it there' });
  await toRiso.waitFor({ timeout: 10000 }).catch(() => {});
  const toRisoHref = (await toRiso.count()) ? await toRiso.getAttribute('href') : null;
  check('a riso link opened in Impact Frames points to Manga / Riso', toRisoHref === `/riso/${new URL(link).hash}`, String(toRisoHref));
  await inImpact.close();
  const impactLink = await page.evaluate(async () => {
    const json = JSON.stringify({ version: 1, intense: false, impacts: [], holds: [] });
    const packed = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
    return `#p=${btoa(String.fromCharCode(...new Uint8Array(packed))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
  });
  const inRiso = await context.newPage();
  inRiso.on('pageerror', (e) => consoleErrors.push(String(e)));
  await inRiso.goto(new URL(`/riso/${impactLink}`, url).href, { waitUntil: 'networkidle' });
  const toImpact = inRiso.getByRole('link', { name: 'Open it there' });
  await toImpact.waitFor({ timeout: 10000 }).catch(() => {});
  const toImpactHref = (await toImpact.count()) ? await toImpact.getAttribute('href') : null;
  check('an Impact Frames link opened in Manga / Riso points to Impact Frames', toImpactHref === `/impact/${impactLink}`, String(toImpactHref));
  await inRiso.close();

  const origin = new URL(url).origin;
  const ownCode = (r) => r.method === 'GET' && r.url.startsWith(`${origin}/assets/`) && /\.(js|wasm)$/.test(r.url);
  const stray = requestsAfterLoad.filter((r) => !ownCode(r));
  check("nothing was sent over the network after the page loaded, beyond fetching this site's own code", stray.length === 0, stray.map((r) => `${r.phase}: ${r.method} ${r.url}`).join(', '));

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
