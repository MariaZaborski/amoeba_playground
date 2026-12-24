// Smoke test of the Acsta studio page in a real browser, for a deployed address or `pnpm -C web preview`.
//
//   pnpm -C web smoke:acsta [URL] [part]   (default: the public demo; use http://localhost:4173/acsta/ for a local
//   build)
//
// Without a GPU it takes some minutes, so it can also run one part at a time: piece, scenes or links.
//
// Checks: a flat disc opens as an acrylic standee in its own colour; dragging turns the piece; the same view drawn
// twice gives the same pixels; undo takes back a slider and a drag, one step each; a fully transparent PNG and a JPEG
// get their messages; a very wide and a one-pixel picture draw; plain and transparent backgrounds; a keychain's hole
// is open with the ring through it; a copied link gives the same pixels on the same drawing, and each tool points
// another tool's link there; nothing is sent over the network once the page has loaded (fetching the site's own
// scripts and wasm modules is the one allowed exception); no CSP or console errors.
//
// Needs Chromium for Playwright (`pnpm -C web exec playwright install chromium`). Exit code 0 when every check
// passes, 1 when one fails, 2 when Playwright cannot be loaded.
const url = process.argv[2] ?? process.env.SMOKE_URL ?? 'https://amoeba-playground-deploy.pages.dev/acsta/';
const part = process.argv[3];
const PARTS = ['piece', 'scenes', 'links'];
if (part && !PARTS.includes(part)) throw new Error(`no part ${part}: use ${PARTS.join(', ')}`);
const runs = (name) => !part || part === name;
const DISC = [255, 125, 134];
const TOLERANCE = 12;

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

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
// Reduced motion: the piece starts still. A small window keeps software drawing quick.
const context = await browser.newContext({ acceptDownloads: true, reducedMotion: 'reduce', viewport: { width: 860, height: 420 } });
const page = await context.newPage();

const consoleErrors = [];
let loaded = false;
let phase = 'load';
const requestsAfterLoad = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(`${phase}: ${m.text()}`));
page.on('pageerror', (e) => consoleErrors.push(`${phase}: ${e}`));
page.on('request', (r) => {
  if (loaded && /^(https?|wss?):/.test(r.url())) requestsAfterLoad.push({ phase, method: r.method(), url: r.url() });
});
page.on('websocket', (w) => loaded && requestsAfterLoad.push({ phase, method: 'WS', url: w.url() }));

/** A picture as bytes: a disc or a filled box in the disc's colour, or nothing at all. */
const picture = (width, height, shape, type = 'image/png') =>
  page.evaluate(
    async ({ width, height, shape, type, colour }) => {
      const c = Object.assign(document.createElement('canvas'), { width, height });
      const g = c.getContext('2d');
      g.fillStyle = `rgb(${colour})`;
      if (shape === 'box') g.fillRect(0, 0, width, height);
      if (shape === 'disc') {
        g.arc(width / 2, height / 2, width / 2, 0, Math.PI * 2);
        g.fill();
      }
      const blob = await new Promise((ok) => c.toBlob(ok, type));
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },
    { width, height, shape, type, colour: DISC },
  );

/** Waits until the preview stops changing: it has all its samples. */
async function settle(on) {
  for (let before = '', tries = 0; tries < 40; tries++) {
    await on.waitForTimeout(500);
    const { digest } = await look(on);
    if (digest === before) return;
    before = digest;
  }
  throw new Error('the preview kept changing');
}

const open = async (on, name, bytes, mimeType = 'image/png') => {
  await on.setInputFiles('input[type=file]', { name, mimeType, buffer: Buffer.from(bytes) });
};

const openPiece = async (on, name, bytes, mimeType) => {
  await open(on, name, bytes, mimeType);
  await on.waitForSelector('canvas:not([hidden])', { timeout: 30000 });
  await on.waitForTimeout(1500); // the piece before it stays on screen while this one is cut
  await settle(on);
};

/** The preview: a digest of its pixels, the colour at a point (fractions of the canvas), and the range of its greens. */
const look = (on, x = 0.5, y = 0.5) =>
  on.evaluate(
    async ({ x, y }) => {
      const c = document.querySelector('canvas');
      const t = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });
      const g = t.getContext('2d');
      g.drawImage(c, 0, 0);
      const { data } = g.getImageData(0, 0, t.width, t.height);
      const hash = await crypto.subtle.digest('SHA-256', data);
      let [low, high] = [255, 0];
      for (let i = 1; i < data.length; i += 4) [low, high] = [Math.min(low, data[i]), Math.max(high, data[i])];
      const at = 4 * (Math.round(y * t.height) * t.width + Math.round(x * t.width));
      return {
        digest: Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join(''),
        pixel: Array.from(data.slice(at, at + 4)),
        spread: high - low,
      };
    },
    { x, y },
  );

/** A link's part of the address, packed as the page packs it. */
const packed = (json) =>
  page.evaluate(async (json) => {
    const bytes = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
    return `#p=${btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
  }, JSON.stringify(json));

/** A new tab showing a picture with these settings. */
async function openWith(settings, name, bytes, viewport) {
  const tab = await context.newPage();
  if (viewport) await tab.setViewportSize(viewport);
  tab.on('pageerror', (e) => consoleErrors.push(`${phase}: ${e}`));
  tab.on('console', (m) => m.type() === 'error' && consoleErrors.push(`${phase}: ${m.text()}`));
  await tab.goto(new URL(await packed({ version: 1, tool: 'acsta', ...settings }), url).href, { waitUntil: 'networkidle' });
  await openPiece(tab, name, bytes);
  return tab;
}

const near = (pixel, colour) => colour.every((v, k) => Math.abs(pixel[k] - v) <= TOLERANCE);

const says = (text) => page.getByText(text).first().waitFor({ timeout: 10000 }).then(() => true, () => false);

try {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Choose a file', { timeout: 30000 });
  loaded = true;

  const disc = await picture(600, 600, 'disc');

  if (runs('piece')) {
    phase = 'disc';
    await openPiece(page, 'disc.png', disc);
    const first = await look(page);
    check(
      'a flat disc keeps its colour in acrylic',
      near(first.pixel, DISC),
      `${first.pixel.slice(0, 3)} for ${DISC}`,
    );

    phase = 'same view again';
    await openPiece(page, 'disc.png', disc);
    const again = await look(page);
    check('the same view drawn twice gives the same pixels', again.digest === first.digest);

    phase = 'turn';
    const box = await page.locator('canvas').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await settle(page);
    const turnedOnce = await look(page);
    check('dragging turns the piece', turnedOnce.digest !== first.digest);

    phase = 'undo';
    const slider = page.getByLabel('Clear margin');
    await slider.focus();
    await slider.press('End');
    await settle(page);
    const wide = await look(page);
    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    await undo.click();
    await page.waitForTimeout(1500);
    await settle(page);
    const undone = await look(page);
    check('undoing a slider restores the piece', wide.digest !== turnedOnce.digest && undone.digest === turnedOnce.digest);
    await undo.click();
    await settle(page);
    check('undoing a drag turns the piece back, in one step', (await look(page)).digest === first.digest && (await undo.isDisabled()));
  }

  if (runs('scenes')) {
    phase = 'transparent';
    await open(page, 'nothing.png', await picture(300, 300, 'nothing'));
    check('a fully transparent picture is explained', await says('This picture is fully transparent'));

    phase = 'JPEG';
    await openPiece(page, 'photo.jpg', await picture(400, 300, 'box', 'image/jpeg'), 'image/jpeg');
    check('a picture without transparency is explained', await says('no transparent background'));

    for (const [width, height] of [[4000, 40], [1, 1]]) {
      phase = `${width}x${height}`;
      await openPiece(page, 'odd.png', await picture(width, height, 'box'));
      const { spread } = await look(page);
      check(`a ${width}×${height} picture draws`, spread > 40, `greens span ${spread}`);
    }

    phase = 'plain background';
    const plain = await openWith({ background: 'color', backgroundColor: '#e8e2da' }, 'disc.png', disc);
    const corners = [await look(plain, 0.01, 0.01), await look(plain, 0.01, 0.99)];
    check('a plain background has the chosen colour', corners.every((c) => near(c.pixel, [232, 226, 218])), corners.map((c) => c.pixel).join(' and '));
    await plain.close();

    phase = 'transparent keychain';
    // Seen from the front, the middle column goes up from the ink through clear acrylic, the open hole and the ring.
    const keychain = await openWith({ piece: 'keychain', background: 'transparent', turn: 0, pitch: 2, holeDiameter: 6 }, 'disc.png', disc, { width: 860, height: 700 });
    const column = await keychain.evaluate(() => {
      const c = document.querySelector('canvas');
      const t = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });
      const g = t.getContext('2d');
      g.drawImage(c, 0, 0);
      const alpha = g.getImageData(c.width >> 1, 0, 1, c.height >> 1).data.filter((_, i) => i % 4 === 3).reverse();
      return Array.from(alpha);
    });
    const corner = await look(keychain, 0.01, 0.01);
    check('a transparent background is transparent', corner.pixel[3] === 0, `alpha ${corner.pixel[3]}`);
    const ink = column.findIndex((a) => a < 255);
    const clear = column.slice(ink + 2).findIndex((a) => a === 0) + ink + 2;
    const margin = column.slice(ink + 2, clear);
    check('the drawing is opaque and the acrylic around it partly transparent', ink > 20 && margin.length > 3 && margin.every((a) => a > 0 && a < 255), `ink ${ink} pixels, then ${margin}`);
    const hole = column.slice(clear).findIndex((a) => a > 0);
    check('the hole is open, with the ring through it', hole >= 2 && column.slice(clear + hole, clear + hole + 6).includes(255), `${hole} open pixels, then ${column.slice(clear + hole, clear + hole + 6)}`);
    await keychain.close();
  }

  if (runs('links')) {
    phase = 'link';
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
    const source = await openWith({ size: 70, thickness: 7, white: 0.3, base: 'rounded', background: 'color', turn: 0.9 }, 'disc.png', disc);
    await source.getByRole('button', { name: 'Copy link' }).click();
    await source.waitForSelector('text=Link copied.', { timeout: 10000 });
    const link = await source.evaluate(() => navigator.clipboard.readText());
    const sent = await look(source);
    await source.close();
    const target = await context.newPage();
    target.on('pageerror', (e) => consoleErrors.push(`${phase}: ${e}`));
    await target.goto(link, { waitUntil: 'networkidle' });
    await openPiece(target, 'disc.png', disc);
    check('a copied link gives the same pixels on the same drawing', (await look(target)).digest === sent.digest, `link of ${link.length} characters`);
    await target.close();

    // Each tool sends another tool's link to that tool.
    const { hash } = new URL(link);
    const risoHash = await packed({ version: 1, tool: 'riso' });
    const impactHash = await packed({ version: 1, intense: false, impacts: [], holds: [] });
    for (const [here, there, its] of [['impact', 'acsta', hash], ['riso', 'acsta', hash], ['acsta', 'riso', risoHash], ['acsta', 'impact', impactHash]]) {
      phase = `${there} link in ${here}`;
      const tab = await context.newPage();
      tab.on('pageerror', (e) => consoleErrors.push(`${phase}: ${e}`));
      await tab.goto(new URL(`/${here}/${its}`, url).href, { waitUntil: 'networkidle' });
      const way = tab.getByRole('link', { name: 'Open it there' });
      await way.waitFor({ timeout: 10000 }).catch(() => {});
      const href = (await way.count()) ? await way.getAttribute('href') : null;
      check(`a link for ${there} opened in ${here} points there`, href === `/${there}/${its}`, String(href));
      await tab.close();
    }
  }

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
