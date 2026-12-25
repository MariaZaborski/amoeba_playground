// Smoke test of the Living Tachie page in a real browser, for a deployed address or `pnpm -C web preview`.
//
//   pnpm -C web smoke:tachie [URL]   (default: the public demo; use http://localhost:4173/tachie/ for a local build)
//
// Checks: the page opens with a demo that moves; `?blank` opens it empty; a character and its variants, opened together,
// go to their places and make it blink and talk; a variant from another canvas is refused with its size; a drawing
// without a telling name finds its place; painted hair sways; the files for a free CCFOLIA room are APNGs of one size
// under 1 MB, with a progress bar while they are written; a copied link brings its settings; WebP comes out animated;
// nothing is sent over the network once the page has loaded (the site's own code and demo drawings are the exception);
// no CSP errors.
//
// Needs Chromium for Playwright (`pnpm -C web exec playwright install chromium`). Exit code 0 when every check
// passes, 1 when one fails, 2 when Playwright cannot be loaded.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const url = process.argv[2] ?? process.env.SMOKE_URL ?? 'https://amoeba-playground-deploy.pages.dev/tachie/';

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
const requestsAfterLoad = [];
let loaded = false;
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
page.on('pageerror', (e) => consoleErrors.push(String(e)));
page.on('request', (r) => loaded && /^(https?|wss?):/.test(r.url()) && requestsAfterLoad.push({ method: r.method(), url: r.url() }));
page.on('websocket', (w) => loaded && requestsAfterLoad.push({ method: 'WS', url: w.url() }));

/** A plain character as a file for setInputFiles: eyes open or closed, mouth closed or open, on a canvas of a height. */
const drawing = async (name, { eyes = true, mouth = false, height = 1000 } = {}) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from(
    await page.evaluate(
      async ({ eyes, mouth, height }) => {
        const c = new OffscreenCanvas(500, height);
        const g = c.getContext('2d');
        const disk = (x, y, rx, ry, color) => {
          g.fillStyle = color;
          g.beginPath();
          g.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
          g.fill();
        };
        g.fillStyle = '#7a3b2e';
        g.fillRect(150, 100, 30, 330); // a lock of hair
        g.fillRect(320, 100, 30, 330);
        g.fillStyle = '#2e4c66';
        g.fillRect(170, 330, 160, 620);
        disk(250, 200, 100, 130, '#ffe4d2');
        for (const x of [210, 290]) disk(x, 210, 18, eyes ? 24 : 3, '#1d2733');
        disk(250, 285, 22, mouth ? 16 : 2, '#a5333c');
        return Array.from(new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()));
      },
      { eyes, mouth, height },
    ),
  ),
});

/** How many different pictures the preview shows over a while. */
const pictures = async (on, ms = 2000) => {
  const seen = new Set();
  for (const end = Date.now() + ms; Date.now() < end; await on.waitForTimeout(90))
    seen.add(
      await on.evaluate(async () => {
        const c = document.querySelector('canvas');
        const t = new OffscreenCanvas(c.width, c.height).getContext('2d');
        t.drawImage(c, 0, 0);
        const hash = await crypto.subtle.digest('SHA-256', t.getImageData(0, 0, c.width, c.height).data);
        return Array.from(new Uint8Array(hash), (b) => b.toString(16)).join('');
      }),
    );
  return seen.size;
};

const button = (name) => page.getByRole('button', { name });
const pick = async (by, files) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), by.click()]);
  await chooser.setFiles(files);
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.querySelector('.bar .status')?.textContent.includes('Opening'), null, { timeout: 30000 });
};
const slot = (name) => page.locator('button.slot', { hasText: name });
const status = () => page.locator('.bar .status').innerText();

const save = async () => {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 300000 }), page.getByRole('button', { name: /^Save/ }).click()]);
  const path = join(mkdtempSync(join(tmpdir(), 'tachie-smoke-')), 'file');
  await file.saveAs(path);
  return { name: file.suggestedFilename(), bytes: readFileSync(path) };
};

/** The files in a ZIP without compression, by name. */
function unzip(b) {
  const files = new Map();
  for (let at = b.readUInt32LE(b.length - 6); b.readUInt32LE(at) === 0x02014b50; ) {
    const [size, length, from] = [b.readUInt32LE(at + 24), b.readUInt16LE(at + 28), b.readUInt32LE(at + 42)];
    const data = from + 30 + b.readUInt16LE(from + 26) + b.readUInt16LE(from + 28);
    files.set(b.toString('utf8', at + 46, at + 46 + length), b.subarray(data, data + size));
    at += 46 + length + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return files;
}

try {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=This is a demo.', { timeout: 60000 });
  await page.waitForSelector('canvas:not([hidden])');
  loaded = true;
  check('the page opens with a demo that moves', (await pictures(page)) > 3);
  await button('Talking').click();
  check('the demo talks', (await pictures(page)) > 3 && (await button('Talking').getAttribute('aria-pressed')) === 'true');
  await button('Resting').click();

  // A character of one's own takes the demo's place.
  const [base, closed, open] = [await drawing('hero.png'), await drawing('hero_目閉じ.png', { eyes: false }), await drawing('hero_mouth_open.png', { mouth: true })];
  await pick(button('Open your character'), [open, base, closed]);
  check('a character of one\'s own replaces the demo', (await page.getByText('This is a demo.').count()) === 0);
  check('variants go to their places by name', (await slot('Eyes closed').innerText()).includes('目閉じ') && (await slot('Mouth open').innerText()).includes('mouth_open'), await status());

  await pick(slot('Eyes half closed'), [await drawing('half.png', { height: 700 })]);
  check('a variant from another canvas is refused, with both sizes', /500 × 700.*500 × 1000/.test(await status()), await status());

  await page.locator('button.slot', { hasText: 'Mouth open' }).locator('xpath=..').getByRole('button', { name: 'Remove' }).click();
  await page.evaluate(
    async (bytes) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], 'layer 12.png', { type: 'image/png' }));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, cancelable: true }));
    },
    [...open.buffer],
  );
  await page.waitForFunction(() => document.querySelector('.bar .status').textContent.includes('is in:'), null, { timeout: 30000 });
  check('a dropped drawing without a telling name finds its place', (await status()).includes('Mouth open'), await status());

  // Hair, painted.
  await button('Paint what sways').click();
  const paper = await page.locator('dialog.paint canvas').boundingBox();
  for (const x of [0.075, 0.925]) {
    await page.mouse.move(paper.x + x * paper.width, paper.y + 0.18 * paper.height);
    await page.mouse.down();
    await page.mouse.move(paper.x + x * paper.width, paper.y + 0.41 * paper.height, { steps: 8 });
    await page.mouse.up();
  }
  await page.locator('dialog.paint').getByRole('button', { name: 'Done' }).click();
  check('painted hair gets a sway of its own', await page.getByText('Change what sways').isVisible());
  await page.locator('label', { hasText: 'Breath' }).locator('input').fill('0');
  await page.locator('label', { hasText: 'Lean' }).locator('input').fill('0');
  await page.waitForTimeout(800);
  check('it moves with breath and lean at nothing', (await pictures(page)) > 3);
  await button('Undo').click();
  await button('Undo').click();
  check('Undo puts the sliders back', (await page.locator('label', { hasText: 'Breath' }).locator('input').inputValue()) === '0.5');

  // Files for a room.
  await button('Export for CCFOLIA…').click();
  await page.waitForFunction(() => /\d+ × \d+ px/.test(document.querySelector('dialog .files').textContent), null, { timeout: 120000 });
  const barSeen = page.waitForSelector('dialog [role=progressbar]', { timeout: 30000 }).then(() => true);
  const zip = await save();
  const files = unzip(zip.bytes);
  const pictures2 = [...files].filter(([name]) => name.endsWith('.png'));
  check('a progress bar shows while the files are written', await barSeen);
  check('the ZIP holds the resting and the talking portrait, and how to use them', ['通常.png', '発言.png', 'how-to-use.txt'].every((name) => files.has(name)), [...files.keys()].join(', '));
  check('both stay under 1 MB', pictures2.every(([, b]) => b.length < 1_000_000), pictures2.map(([, b]) => b.length).join(', '));
  const sizes = pictures2.map(([, b]) => `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`);
  check('both are APNGs of one size, 720 pixels tall', sizes[0] === sizes[1] && sizes[0].endsWith('x720') && pictures2.every(([, b]) => b.includes('acTL')), sizes.join(', '));

  await page.locator('dialog label', { hasText: 'WebP' }).click();
  const webp = [...unzip((await save()).bytes)].find(([name]) => name.endsWith('.webp'))?.[1];
  check('the WebP is animated', !!webp && webp.toString('latin1', 8, 12) === 'WEBP' && webp.includes('ANMF'));
  const plays = await page.evaluate(async (bytes) => {
    const decoder = new ImageDecoder({ data: new Uint8Array(bytes), type: 'image/webp' });
    await decoder.tracks.ready;
    await decoder.decode({ frameIndex: decoder.tracks.selectedTrack.frameCount - 1 });
    return decoder.tracks.selectedTrack.frameCount;
  }, [...webp]);
  check('and the browser plays it', plays > 10, `${plays} frames`);
  await page.locator('dialog').getByRole('button', { name: 'Close' }).click();

  // A link.
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
  await page.locator('label', { hasText: 'Breath' }).locator('input').fill('0.9');
  await button('Copy link').click();
  await page.waitForSelector('text=Link copied.');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const tab = await context.newPage();
  await tab.goto(link.replace('/tachie/', '/tachie/?blank'), { waitUntil: 'networkidle' });
  check('?blank opens an empty page', (await tab.getByRole('button', { name: 'Choose files' }).isVisible()) && (await tab.getByText('This is a demo.').count()) === 0);
  await tab.setInputFiles('input[type=file]', [base]);
  await tab.waitForSelector('canvas:not([hidden])', { timeout: 30000 });
  check('a link brings its settings', (await tab.locator('label', { hasText: 'Breath' }).locator('input').inputValue()) === '0.9');
  check('one drawing alone moves', (await pictures(tab)) > 3);
  await tab.close();

  const origin = new URL(url).origin;
  const own = (r) => r.method === 'GET' && r.url.startsWith(`${origin}/assets/`) && /\.(js|wasm)$/.test(r.url);
  const stray = requestsAfterLoad.filter((r) => !own(r));
  check("nothing was sent over the network after the page loaded, beyond fetching this site's own code", stray.length === 0, stray.map((r) => `${r.method} ${r.url}`).join(', '));
  check('no console errors (CSP included)', consoleErrors.length === 0, consoleErrors.join(' | '));
} catch (e) {
  check('the smoke test ran to its end', false, String(e));
}

await browser.close();
const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} of ${results.length} checks failed` : `\nAll ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
