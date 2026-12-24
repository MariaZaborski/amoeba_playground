// Smoke test of the Acsta studio page in a real browser, for a deployed address or `pnpm -C web preview`.
//
//   pnpm -C web smoke:acsta [URL] [part]   (default: the public demo; use http://localhost:4173/acsta/ for a local
//   build)
//
// Without a GPU it takes some minutes, so it can also run one part at a time: piece, scenes, links,
// export, clear or still.
//
// Checks: a flat disc opens as an acrylic standee in its own colour; dragging turns the piece; the same view drawn
// twice gives the same pixels; undo takes back a slider and a drag, one step each; a fully transparent PNG and a JPEG
// get their messages; a very wide and a one-pixel picture draw; plain and transparent backgrounds; a keychain's hole
// is open with the ring through it; a copied link gives the same pixels on the same drawing, and each tool points
// another tool's link there; the home page lists the tool, also for a shared picture; the ZIP and the GIF hold one turn, the APNG its transparency and the still the same bytes
// every time; an export locks the controls and can be cancelled; nothing is sent over the network once the page has
// loaded (fetching the site's own scripts and wasm modules is the one allowed exception); no CSP or console errors.
//
// Needs Chromium for Playwright (`pnpm -C web exec playwright install chromium`). Exit code 0 when every check
// passes, 1 when one fails, 2 when Playwright cannot be loaded.
import { readFileSync } from 'node:fs';

const url = process.argv[2] ?? process.env.SMOKE_URL ?? 'https://amoeba-playground-deploy.pages.dev/acsta/';
const part = process.argv[3];
const PARTS = ['piece', 'scenes', 'links', 'export', 'clear', 'still'];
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
// Reduced motion: the piece starts still. A small window keeps software drawing quick. Without the service worker, this
// script sees and can hold up every request.
const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 860, height: 420 } });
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
  const [file] = await Promise.all([on.waitForEvent('download', { timeout: 90000 }), on.getByRole('button', { name: button }).click()]);
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) };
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
    check('the home page lists Acsta after Manga / Riso', listed.join(' ') === '/impact/ /riso/ /acsta/', listed.join(' '));
    // As the service worker leaves a picture shared to the installed app.
    await shared.evaluate(async (bytes) => {
      const cache = await caches.open('amoeba-share');
      await cache.put('/shared-file', new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png' } }));
    }, disc);
    await shared.goto(new URL('/?shared', url).href, { waitUntil: 'networkidle' });
    await shared.locator('.shared').getByRole('link', { name: 'Acsta studio' }).click({ timeout: 5000 }).catch(() => {});
    const taken = await shared.locator('canvas:not([hidden])').waitFor({ timeout: 20000 }).then(() => true, () => false);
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

  const draft = new URL('?draft', url).href; // exports are a third of the size, with one sample per frame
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
    await exporting.setInputFiles('input[type=file]', { name: 'box.png', mimeType: 'image/png', buffer: Buffer.from(await picture(300, 300, 'box')) });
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

    const gif = await download(exporting, 'GIF', 'Download GIF');
    check('the GIF has the 90 frames of one turn', gifFrames(gif.bytes) === 90 && gif.name === 'acsta-turn.gif', `${gif.name}, ${gifFrames(gif.bytes)} frames, ${gif.bytes.length} bytes`);

    await choose(exporting, 'MP4');
    const made = exporting.waitForEvent('download', { timeout: 60000 }).then((file) => file.suggestedFilename(), () => null);
    const refused = exporting.getByText("can't make MP4 files").waitFor({ timeout: 60000 }).then(() => null, () => null);
    await exporting.getByRole('button', { name: 'Download MP4' }).click();
    const mp4 = await Promise.race([made, refused]);
    console.log(`INFO  MP4: ${mp4 ? `downloaded ${mp4}` : 'this browser cannot encode it'}`);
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
    const unwanted = still.waitForEvent('download', { timeout: 20000 }).then(() => true, () => false);
    await still.getByRole('button', { name: 'Download frame (PNG)' }).click();
    await still.getByRole('button', { name: 'Cancel', exact: true }).click();
    check('cancelling the still saves no file', !(await unwanted));
    await still.close();

    // An estimate for another format, held up by its module, must not draw into the export that follows it.
    phase = 'late estimate';
    const late = await openWith({ background: 'color' }, 'disc.png', disc);
    const plain = await download(late, 'This frame', 'Download frame (PNG)');
    await late.evaluate(() => {
      const wait = window.setTimeout.bind(window);
      window.setTimeout = (f, ms, ...rest) => wait(f, ms === 0 ? 200 : ms, ...rest); // longer pauses within the picture
    });
    let release;
    let asked = false;
    const held = new Promise((ok) => (release = ok));
    await context.route('**/amoeba-export*.wasm', async (route) => {
      asked = true;
      await held;
      await route.continue();
    });
    await choose(late, 'GIF');
    for (let i = 0; i < 40 && !asked; i++) await late.waitForTimeout(250);
    await late.locator('dialog label.format', { hasText: 'This frame' }).click();
    await late.waitForTimeout(600);
    const [file] = await Promise.all([
      late.waitForEvent('download', { timeout: 60000 }),
      late.getByRole('button', { name: 'Download frame (PNG)' }).click().then(() => late.waitForTimeout(300)).then(release),
    ]);
    check('an estimate still running does not change the export', asked && readFileSync(await file.path()).equals(plain.bytes), `module held: ${asked}`);
    await late.close();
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
