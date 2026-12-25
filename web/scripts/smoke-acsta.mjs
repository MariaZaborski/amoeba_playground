// Smoke test of the Acsta studio page in a real browser, for a deployed address or `pnpm -C web preview`.
//
//   pnpm -C web smoke:acsta [URL] [part]   (default: the public demo; use http://localhost:4173/acsta/ for a local
//   build)
//
// Without a GPU it takes some minutes, so it can also run one part at a time: piece, scenes, links,
// export, kit, extras, video, clear, still or trouble.
//
// Checks: a flat disc opens as an acrylic standee in its own colour; dragging turns the piece; the same view drawn
// twice gives the same pixels; undo takes back a slider and a drag, one step each; a fully transparent PNG and a JPEG
// get their messages; a very wide and a one-pixel picture draw; plain and transparent backgrounds; a keychain's hole
// is open with the ring through it; a copied link gives the same pixels on the same drawing, and each tool points
// another tool's link there; the home page lists the tool, also for a shared picture; the ZIP and the GIF hold one
// turn, the APNG its transparency and the still the same bytes every time; an export locks the controls, can be
// cancelled and is not disturbed by an estimate; the print kit loads its module only when it is opened, warns about a
// small picture, saves the files of a profile and can be stopped; a back and a
// base with pictures of their own and a white painted by hand show on the piece and are in the kit; a failed cut and a missing module are explained, and turning works
// after the graphics were lost; nothing is sent over the network once the page has loaded (fetching the site's own
// scripts and wasm modules is the one allowed exception); no CSP or console errors.
//
// Needs Chromium for Playwright (`pnpm -C web exec playwright install chromium`). Exit code 0 when every check
// passes, 1 when one fails, 2 when Playwright cannot be loaded.
import { readFileSync } from 'node:fs';

const address = process.argv[2] ?? process.env.SMOKE_URL ?? 'https://amoeba-playground-deploy.pages.dev/acsta/';
const url = new URL('?blank', address).href; // without the demo, which has a check of its own
const part = process.argv[3];
const PARTS = ['piece', 'scenes', 'links', 'export', 'kit', 'extras', 'video', 'clear', 'still', 'trouble'];
if (part && !PARTS.includes(part)) throw new Error(`no part ${part}: use ${PARTS.join(', ')}`);
const runs = (name) => !part || part === name;
const DISC = [255, 125, 134];
const TOLERANCE = 12;
/** How long nothing may happen, in milliseconds. A shared machine without a GPU needs up to a minute for one still. */
const PATIENCE = 180_000;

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
// Reduced motion: the piece starts still. A small window keeps software drawing quick. Without the service worker, this
// script sees and can hold up every request.
const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 860, height: 420 } });
context.setDefaultTimeout(PATIENCE); // a click waits for the page, which may be busy with a still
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
      if (shape === 'leaning') {
        // Stands on its left edge, with the rest reaching out to the right.
        g.fillRect(0, 0, width, height / 2);
        g.fillRect(0, 0, width / 6, height);
      }
      if (shape === 'specks') {
        g.fillRect(width / 4, height / 4, width / 2, height / 2);
        for (const [x, y] of [[20, 20], [width - 20, 20], [20, height - 20], [width - 20, height - 20]]) g.fillRect(x, y, 1, 1);
      }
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
  for (let before = '', start = Date.now(); Date.now() - start < PATIENCE; ) {
    await on.waitForTimeout(100);
    await on.waitForFunction(() => [...document.querySelectorAll('button:enabled')].some((b) => b.textContent.trim() === 'Export…'), null, { timeout: PATIENCE }); // the plate is cut
    // Ten turns of the page's own drawing loop, however slow: until the picture is done, each adds to it.
    await on.evaluate(async () => {
      for (let i = 0; i < 10; i++) await new Promise((ok) => requestAnimationFrame(ok));
    });
    const { digest } = await look(on);
    if (digest === before) return;
    before = digest;
  }
  throw new Error('the preview kept changing');
}

const open = async (on, name, bytes, mimeType = 'image/png') => {
  await on.setInputFiles('input[type=file] >> nth=0', { name, mimeType, buffer: Buffer.from(bytes) });
};

const openPiece = async (on, name, bytes, mimeType) => {
  await open(on, name, bytes, mimeType);
  await on.waitForSelector('canvas:not([hidden])', { timeout: 30000 });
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
async function openWith(settings, name, bytes, viewport, address = url) {
  const tab = await context.newPage();
  if (viewport) await tab.setViewportSize(viewport);
  tab.on('pageerror', (e) => consoleErrors.push(`${phase}: ${e}`));
  tab.on('console', (m) => m.type() === 'error' && consoleErrors.push(`${phase}: ${m.text()}`));
  await tab.goto(new URL(await packed({ version: 1, tool: 'acsta', ...settings }), address).href, { waitUntil: 'networkidle' });
  await openPiece(tab, name, bytes);
  return tab;
}

/** Opens the export dialog on a format. */
async function choose(on, format) {
  await on.getByRole('button', { name: 'Export…' }).click();
  await on.locator('dialog label.format', { hasText: format }).first().click();
}

async function download(on, format, button) {
  await choose(on, format);
  const file = await exported(on, () => on.getByRole('button', { name: button }).click());
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) };
}

/** The file an export saves. However slow the machine, it is waited for as long as frames keep being drawn. */
async function exported(on, start) {
  let file = null;
  on.once('download', (d) => (file = d));
  await start();
  for (let before = '', moved = Date.now(); !file; ) {
    await on.waitForTimeout(250);
    const said = (await on.locator('.status').allInnerTexts()).join(' ');
    if (/can't make MP4|stopped with an error|too large/.test(said)) throw new Error(`the page said: ${said}`);
    const now = (await on.locator('.progress').allInnerTexts()).join(' ');
    if (now !== before) [before, moved] = [now, Date.now()];
    if (Date.now() - moved > PATIENCE) throw new Error(`the export stopped at: ${now || 'its end, without a file'}`);
  }
  return file;
}

/** How many pictures a GIF holds, going through its blocks. */
function gifFrames(b) {
  const table = (flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  const skip = (at) => {
    while (b[at] !== 0) at += b[at] + 1;
    return at + 1;
  };
  let frames = 0;
  for (let at = 13 + table(b[10]); b[at] !== 0x3b && at < b.length; ) {
    if (b[at] === 0x21) at = skip(at + 2);
    else {
      frames++;
      at = skip(at + 11 + table(b[at + 9]));
    }
  }
  return frames;
}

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

/** A PNG's size, and how many of its pixels are neither clear nor opaque. */
const partlyClear = (bytes) =>
  page.evaluate(async (bytes) => {
    const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
    const g = new OffscreenCanvas(image.width, image.height).getContext('2d');
    g.drawImage(image, 0, 0);
    const { data } = g.getImageData(0, 0, image.width, image.height);
    return { width: image.width, height: image.height, pixels: data.filter((v, i) => i % 4 === 3 && v > 0 && v < 255).length };
  }, Array.from(bytes));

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
    const box = await page.locator('canvas[tabindex]').boundingBox();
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

  if (runs('extras')) {
    phase = 'demo';
    // Opened plainly, the tool shows a demo until a picture of one's own takes its place.
    const demo = await context.newPage();
    demo.on('pageerror', (e) => consoleErrors.push(String(e)));
    await demo.goto(address, { waitUntil: 'networkidle' });
    const strip = demo.getByText('This is a demo.');
    const greeted = await strip.waitFor({ timeout: 60000 }).then(() => demo.locator('canvas[tabindex]:not([hidden])').waitFor({ timeout: 60000 })).then(() => true, () => false);
    const canExport = await demo.getByRole('button', { name: 'Export…' }).isEnabled({ timeout: 5000 }).catch(() => false);
    await demo.setInputFiles('input[type=file] >> nth=0', { name: 'own.png', mimeType: 'image/png', buffer: Buffer.from(disc) });
    const replaced = await strip.waitFor({ state: 'detached', timeout: 60000 }).then(() => true, () => false);
    check("the page opens with a demo that can be exported, until one's own picture replaces it", greeted && canExport && replaced, JSON.stringify({ greeted, canExport, replaced }));
    await demo.close();
  }

  if (runs('trouble')) {
    // What the page says when something goes wrong, and only that. The browser's own errors about it do not count.
    const visit = async (before) => {
      const tab = await context.newPage();
      await before(tab);
      await tab.goto(new URL(await packed({ version: 1, tool: 'acsta', background: 'color' }), url).href, { waitUntil: 'networkidle' });
      await tab.setInputFiles('input[type=file] >> nth=0', { name: 'disc.png', mimeType: 'image/png', buffer: Buffer.from(disc) });
      return tab;
    };
    const shows = (tab, text) => tab.getByText(text).first().waitFor({ timeout: 10000 }).then(() => true, () => false);

    phase = 'failed cut';
    const refused = await visit((tab) =>
      tab.addInitScript(() => {
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (message, ...rest) {
          post.call(this, message.request ? { ...message, request: { ...message.request, version: 99 } } : message, ...rest);
        };
      }),
    );
    const said = await shows(refused, "The acrylic couldn't be cut");
    check('a cut that fails is explained, and the page stops saying it is opening', said && (await refused.getByText('Opening…').count()) === 0);
    await refused.close();

    phase = 'no module';
    const without = await visit((tab) => tab.route('**/amoeba-core*.wasm', (route) => route.abort()));
    const told = await shows(without, "The cutting module didn't load");
    await without.waitForTimeout(500);
    check('a missing module is explained, and the page stops saying it is opening', told && (await without.getByText('Opening…').count()) === 0);
    await without.close();

    phase = 'graphics lost';
    const lost = await openWith({ background: 'color' }, 'disc.png', disc);
    const graphics = (call) => lost.evaluate((call) => {
      window.lose ??= document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context');
      window.lose[call]();
    }, call);
    const { x, y, width, height } = await lost.locator('canvas[tabindex]').boundingBox();
    const [midX, midY] = [x + width / 2, y + height / 2];
    await lost.mouse.move(midX, midY);
    await lost.mouse.down();
    await lost.mouse.move(midX + 10, midY);
    await graphics('loseContext');
    await lost.locator('canvas[tabindex]').waitFor({ state: 'hidden', timeout: 5000 });
    await lost.evaluate(() => document.querySelector('canvas').releasePointerCapture(1)); // as a browser may, with the canvas gone
    await lost.mouse.move(5, 5);
    await lost.mouse.up();
    await graphics('restoreContext');
    await lost.locator('canvas[tabindex]').waitFor({ timeout: 10000 });
    await settle(lost);
    const back = await look(lost);
    await lost.mouse.move(midX, midY);
    await lost.mouse.move(midX + 30, midY);
    await settle(lost);
    const idle = await look(lost);
    await lost.mouse.down();
    await lost.mouse.move(midX + 90, midY);
    await lost.mouse.up();
    await settle(lost);
    check('graphics lost during a drag leave the turning as it was', idle.digest === back.digest && (await look(lost)).digest !== back.digest);
    await lost.close();
  }

  if (runs('scenes')) {
    phase = 'leaning';
    const leaning = await openWith({ background: 'transparent', turn: 0, margin: 2 }, 'leaning.png', await picture(600, 600, 'leaning'));
    const edges = await leaning.evaluate(() => {
      const c = document.querySelector('canvas');
      const g = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d');
      g.drawImage(c, 0, 0);
      const inked = (x) => g.getImageData(x, 0, 1, c.height).data.filter((v, i) => i % 4 === 3 && v > 40).length;
      return [inked(0), inked(c.width - 1)];
    });
    check('a drawing that stands on one side stays inside the picture', edges.every((n) => n === 0), edges.join(', '));
    await leaning.close();

    phase = 'white';
    const white = await openWith({ background: 'color', backgroundColor: '#ffffff', turn: 0 }, 'disc.png', disc);
    const rim = await white.evaluate((ink) => {
      const c = document.querySelector('canvas');
      const g = Object.assign(document.createElement('canvas'), { width: c.width, height: 1 }).getContext('2d');
      g.drawImage(c, 0, -Math.round(c.height * 0.45));
      const { data } = g.getImageData(0, 0, c.width, 1);
      let darkest = 255;
      for (let x = 0; x < c.width / 2; x++) {
        const [r, green, b] = data.slice(4 * x);
        if (r - green > 60 && Math.abs(green - ink[1]) < 60) return { background: data[1], darkest };
        darkest = Math.min(darkest, Math.max(r, green, b));
      }
      return { background: data[1], darkest: 255 };
    }, DISC);
    check('on white, the clear edge still shows', rim.background - rim.darkest >= 40, `${rim.darkest} on ${rim.background}`);
    await white.close();

    phase = 'specks';
    await open(page, 'specks.png', await picture(1920, 1920, 'specks'));
    check('specks of one pixel are part of the piece', await says('4 loose parts were joined'));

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
    phase = 'share';
    const shared = await context.newPage();
    shared.on('pageerror', (e) => consoleErrors.push(`${phase}: ${e}`));
    await shared.goto(new URL('/', url).href, { waitUntil: 'networkidle' });
    const listed = await shared.locator('.tools a').evaluateAll((links) => links.map((a) => a.getAttribute('href')));
    check('the home page lists the four tools in order', listed.join(' ') === '/impact/ /riso/ /acsta/ /tachie/', listed.join(' '));
    // As the service worker leaves a picture shared to the installed app.
    await shared.evaluate(async (bytes) => {
      const cache = await caches.open('amoeba-share');
      await cache.put('/shared-file', new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png' } }));
    }, disc);
    await shared.goto(new URL('/?shared', url).href, { waitUntil: 'networkidle' });
    await shared.locator('.shared').getByRole('link', { name: 'Acsta studio' }).click({ timeout: 5000 }).catch(() => {});
    const taken = await shared.locator('canvas[tabindex]:not([hidden])').waitFor({ timeout: 20000 }).then(() => true, () => false);
    check('a picture shared to the app opens in Acsta', taken && new URL(shared.url()).pathname === '/acsta/', shared.url());
    await shared.close();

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
    await target.goto(link.replace('#', '?blank#'), { waitUntil: 'networkidle' });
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
      await tab.goto(new URL(`/${here}/?blank${its}`, url).href, { waitUntil: 'networkidle' });
      const way = tab.getByRole('link', { name: 'Open it there' });
      await way.waitFor({ timeout: 10000 }).catch(() => {});
      const href = (await way.count()) ? await way.getAttribute('href') : null;
      check(`a link for ${there} opened in ${here} points there`, href === `/${there}/${its}`, String(href));
      await tab.close();
    }
  }

  const draft = new URL('?blank&draft', url).href; // exports are a third of the size, with one sample per frame
  if (runs('export')) {
    phase = 'export';
    const exporting = await openWith({ turn: 0.4 }, 'disc.png', disc, undefined, draft);
    const before = await look(exporting);

    // Nothing changes the piece behind the open dialog.
    await exporting.getByRole('button', { name: 'Keychain', exact: true }).click();
    await exporting.getByRole('button', { name: 'Standee', exact: true }).click();
    await settle(exporting);
    await choose(exporting, 'PNG frames');
    await exporting.keyboard.press('Control+z');
    await exporting.setInputFiles('input[type=file] >> nth=0', { name: 'box.png', mimeType: 'image/png', buffer: Buffer.from(await picture(300, 300, 'box')) });
    await exporting.waitForTimeout(1500);
    await exporting.locator('dialog').getByRole('button', { name: 'Cancel' }).click();
    await settle(exporting);
    check('undo and a new file wait while the export dialog is open', (await look(exporting)).digest === before.digest);

    const startZip = async () => {
      await choose(exporting, 'PNG frames');
      await exporting.getByRole('button', { name: 'Download frames (ZIP)' }).click();
      await exporting.getByRole('button', { name: 'Cancel', exact: true }).waitFor();
    };
    await startZip();
    const locked = [exporting.getByLabel('Thickness'), exporting.getByRole('button', { name: 'Keychain', exact: true }), exporting.getByRole('button', { name: 'Open image' })];
    check('the controls are locked while an export draws', (await Promise.all(locked.map((l) => l.isDisabled()))).every(Boolean));
    await exporting.getByRole('button', { name: 'Cancel', exact: true }).click();
    await exporting.getByRole('button', { name: 'Export…' }).waitFor();
    await settle(exporting);
    check('cancelling brings the preview back', (await look(exporting)).digest === before.digest);

    const zip = await download(exporting, 'PNG frames', 'Download frames (ZIP)');
    const names = [...zip.bytes.toString('latin1').matchAll(/PK\x01\x02[\s\S]{42}([\w-]+\.png)/g)].map((m) => m[1]);
    check('the ZIP holds 90 frames of one turn', names.length === 90 && zip.name === 'acsta-turn-15fps.zip', `${zip.name}, ${names.length} frames`);

    // An estimate for another format, held up by its module, must not draw into the export that follows it.
    await exporting.evaluate(() => {
      const wait = window.setTimeout.bind(window);
      window.setTimeout = (f, ms, ...rest) => wait(f, ms === 0 ? 100 : ms, ...rest); // longer pauses within each frame
    });
    let release;
    let asked = false;
    const held = new Promise((ok) => (release = ok));
    await exporting.route('**/amoeba-export*.wasm', async (route) => {
      asked = true;
      await held;
      await route.continue();
    });
    await choose(exporting, 'GIF');
    for (let i = 0; i < 40 && !asked; i++) await exporting.waitForTimeout(250);
    await exporting.locator('dialog label.format', { hasText: 'PNG frames' }).click();
    await exporting.waitForTimeout(600);
    const again = await exported(exporting, async () => {
      await exporting.getByRole('button', { name: 'Download frames (ZIP)' }).click();
      await exporting.waitForTimeout(500);
      release();
    });
    check('an estimate still running does not change the export', asked && readFileSync(await again.path()).equals(zip.bytes), `module held: ${asked}`);

    await exporting.close();
  }

  if (runs('kit')) {
    phase = 'kit';
    const shop = await openWith({}, 'my disc.png', disc);
    const fetched = [];
    context.on('request', (r) => /amoeba-print.*\.wasm$/.test(r.url()) && fetched.push(r.url()));
    await shop.waitForTimeout(500);
    const early = fetched.length;
    await shop.getByRole('button', { name: 'Print kit' }).click();
    await shop.getByRole('button', { name: 'Save ZIP (12 files)' }).waitFor({ timeout: 60000 });
    check('the print module loads when the kit opens, not before', early === 0 && fetched.length > 0, `${early} before, ${fetched.length} after`);
    const told = await shop.locator('dialog .checks').innerText();
    check('a small picture gets a warning with its resolution', /only 152 dpi/.test(told), told);
    await shop.getByText('Shop in Brazil').click();
    const save = shop.getByRole('button', { name: 'Save ZIP (8 files)' });
    await save.waitFor({ timeout: 10000 });
    const [file] = await Promise.all([shop.waitForEvent('download', { timeout: PATIENCE }), save.click()]);
    const names = zipNames(readFileSync(await file.path())).join(' ');
    const wanted = ['artwork.png', 'artwork-back.png', 'cut.svg', 'cut.dxf', 'pages.pdf', 'preview.png', 'preview-back.png', 'info.txt'].map((n) => `my-disc_${n}`).join(' ');
    check('the kit has the files of its profile', file.suggestedFilename() === 'my-disc_kit.zip' && names === wanted, `${file.suggestedFilename()}: ${names}`);

    let unwanted = false;
    shop.once('download', () => (unwanted = true));
    await save.click();
    await shop.getByRole('button', { name: 'Stop' }).click();
    await shop.getByRole('button', { name: 'Close' }).waitFor({ timeout: 10000 });
    await shop.waitForTimeout(1500);
    check('a stopped kit saves no file, and another can be made', !unwanted && (await save.isEnabled()));
    await shop.close();
  }

  if (runs('extras')) {
    phase = 'extras';
    const own = await openWith({}, 'disc.png', disc);
    const front = await look(own);
    const box = Buffer.from(await picture(300, 200, 'box'));
    const give = async (name) => {
      const [chooser] = await Promise.all([own.waitForEvent('filechooser'), own.getByRole('button', { name }).click()]);
      await chooser.setFiles({ name: 'box.png', mimeType: 'image/png', buffer: box });
    };
    await give('Another drawing…');
    await own.getByText('box.png, fitted').waitFor({ timeout: 30000 });
    await give('Put a picture on the base…');
    await own.getByText('box.png covers the base').waitFor({ timeout: 30000 });
    await settle(own);
    const dressed = await look(own);
    check('a picture on the base shows', dressed.digest !== front.digest);
    await own.getByRole('button', { name: 'Paint the white…' }).click();
    await own.getByLabel('Brush size').fill('30');
    const place = await own.locator('dialog.brush canvas').boundingBox();
    await own.mouse.click(place.x + place.width / 2, place.y + place.height / 2);
    await own.getByRole('button', { name: 'Use this white' }).click();
    await own.getByText('Some parts have no white').waitFor({ timeout: 10000 });
    await settle(own);
    const painted = await look(own);
    check('the disc changes where the brush took its white away', !painted.pixel.every((v, i) => v === dressed.pixel[i]), `${dressed.pixel} to ${painted.pixel}`);

    await own.getByRole('button', { name: 'Print kit' }).click();
    await own.locator('.profiles').getByText('US shop').click();
    const all = own.getByRole('button', { name: 'Save ZIP (10 files)' });
    await all.waitFor({ timeout: 60000 });
    const [file] = await Promise.all([own.waitForEvent('download', { timeout: PATIENCE }), all.click()]);
    const names = zipNames(readFileSync(await file.path())).join(' ');
    check('the kit has the back and the base', ['artwork-back.png', 'artwork-base.png', 'white-base.png', 'preview-back.png'].every((n) => names.includes(n)), names);
    await own.close();
  }

  if (runs('video')) {
    phase = 'video';
    const exporting = await openWith({ turn: 0.4 }, 'disc.png', disc, undefined, draft);
    await choose(exporting, 'GIF');
    await exporting.locator('dialog summary').click();
    check('the dialog names its sliders', await exporting.getByRole('slider', { name: 'Colors' }).isVisible());
    await exporting.locator('dialog label.format', { hasText: 'This frame' }).click();
    const note = await exporting.locator('dialog .options').innerText();
    check('the note about the still names no frame number', /full size/.test(note) && !/frame \d/.test(note), note);
    await exporting.locator('dialog').getByRole('button', { name: 'Cancel' }).click();

    const gif = await download(exporting, 'GIF', 'Download GIF');
    check('the GIF has the 90 frames of one turn', gifFrames(gif.bytes) === 90 && gif.name === 'acsta-turn.gif', `${gif.name}, ${gifFrames(gif.bytes)} frames, ${gif.bytes.length} bytes`);

    await choose(exporting, 'MP4');
    const mp4 = await exported(exporting, () => exporting.getByRole('button', { name: 'Download MP4' }).click()).then((file) => `downloaded ${file.suggestedFilename()}`, (e) => e.message);
    check('the MP4 downloads, or the page says that this browser cannot make one', /^downloaded acsta-turn\.mp4$|can't make MP4/.test(mp4), mp4);
    await exporting.close();
  }

  if (runs('clear')) {
    phase = 'transparent export';
    const clear = await openWith({ background: 'transparent', turn: 0.4 }, 'disc.png', disc, undefined, draft);
    await clear.getByRole('button', { name: 'Export…' }).click();
    const formats = await clear.locator('dialog label.format .name').allTextContents();
    check('a transparent background offers no MP4 or GIF', formats.some((f) => f.startsWith('APNG')) && !formats.some((f) => /^(MP4|GIF)/.test(f)), formats.join(', '));
    await clear.locator('dialog').getByRole('button', { name: 'Cancel' }).click();
    const apng = await download(clear, 'APNG', 'Download APNG');
    const partly = await partlyClear(apng.bytes);
    check('the APNG keeps partly transparent pixels', apng.name === 'acsta-turn.png' && apng.bytes.includes('acTL') && partly.pixels > 500, `${apng.name}, ${partly.pixels} of ${partly.width}×${partly.height}`);
    await clear.close();
  }

  if (runs('still')) {
    phase = 'still';
    const still = await openWith({ background: 'transparent' }, 'disc.png', disc);
    const one = await download(still, 'This frame', 'Download frame (PNG)');
    const two = await download(still, 'This frame', 'Download frame (PNG)');
    const { width, height } = await partlyClear(one.bytes);
    check('the still is 1080×1080, and the same bytes every time', width === 1080 && height === 1080 && one.name === 'acsta.png' && one.bytes.equals(two.bytes), `${one.name}, ${width}×${height}, ${one.bytes.length} bytes`);

    phase = 'cancelled still';
    await choose(still, 'This frame');
    let unwanted = false;
    still.once('download', () => (unwanted = true));
    await still.getByRole('button', { name: 'Download frame (PNG)' }).click();
    await still.getByRole('button', { name: 'Cancel', exact: true }).click();
    await still.getByRole('button', { name: 'Export…' }).waitFor({ timeout: PATIENCE });
    await still.waitForTimeout(1000);
    check('cancelling the still saves no file', !unwanted);
    await still.close();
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
