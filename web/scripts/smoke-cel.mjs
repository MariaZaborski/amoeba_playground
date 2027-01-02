// Smoke test of the Anime Cel page in a real browser, for a deployed address or `pnpm -C web preview`.
//
//   pnpm -C web smoke:cel [URL]   (default: the public demo; use http://localhost:4173/cel/ for a local build)
//
// Checks: the page opens empty; drawings open together in the order of their names, and one from another canvas is
// refused with both sizes; they play; with the film's own traces off, a drawing that comes back brings the very same
// picture, dust included; held, the button shows the drawing with nothing done to it; an own background goes behind
// the cel; the cel can be dragged, and Undo puts it back; a color picked from the drawing shines, paint on a drawing
// takes its place there, and a light that would flash too often stays off; the controls are locked while an export draws; MP4, GIF,
// WebP and the frames ZIP come out as those formats, with their frames; a copied link brings its settings, and another
// tool's link is pointed there; a frame of a drawing over 1920 pixels comes out as a PNG of its size; nothing is sent over the network once the page has loaded (the site's own code is the
// exception); no CSP errors.
//
// Needs Chromium for Playwright (`pnpm -C web exec playwright install chromium`). Exit code 0 when every check
// passes, 1 when one fails, 2 when Playwright cannot be loaded.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const url = process.argv[2] ?? process.env.SMOKE_URL ?? 'https://amoeba-playground-deploy.pages.dev/cel/';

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
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const page = await context.newPage();

const consoleErrors = [];
const requestsAfterLoad = [];
let loaded = false;
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
page.on('pageerror', (e) => consoleErrors.push(String(e)));
page.on('request', (r) => loaded && /^(https?|wss?):/.test(r.url()) && requestsAfterLoad.push({ method: r.method(), url: r.url() }));
page.on('websocket', (w) => loaded && requestsAfterLoad.push({ method: 'WS', url: w.url() }));

/** A red square on a transparent or a filled canvas, as a file for setInputFiles. All of them cover x = 648. */
const drawing = async (name, { x = 400, width = 1080, back = null } = {}) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from(
    await page.evaluate(
      async ({ x, width, back }) => {
        const c = new OffscreenCanvas(width, 810);
        const g = c.getContext('2d');
        if (back) {
          g.fillStyle = back;
          g.fillRect(0, 0, width, 810);
        }
        g.fillStyle = '#c8372d';
        g.fillRect(x, 250, 280, 310);
        return Array.from(new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()));
      },
      { x, width, back },
    ),
  ),
});

const button = (name) => page.getByRole('button', { name, exact: true });
const slider = (label, on = page) => on.locator('label').filter({ hasText: label }).locator('input[type=range]');
const status = () => page.locator('.bar .status').innerText();

/** The preview as shown now: a fingerprint, and the color at a place given in fractions. */
const picture = async (at = [0.5, 0.5]) => {
  await page.waitForTimeout(500);
  return page.evaluate(async ([x, y]) => {
    const c = document.querySelector('.view canvas');
    const t = new OffscreenCanvas(c.width, c.height).getContext('2d');
    t.drawImage(c, 0, 0);
    const { data } = t.getImageData(0, 0, c.width, c.height);
    const hash = await crypto.subtle.digest('SHA-256', data);
    const i = 4 * (Math.floor(y * c.height) * c.width + Math.floor(x * c.width));
    return { print: Array.from(new Uint8Array(hash), (b) => b.toString(16)).join(''), color: [...data.slice(i, i + 3)] };
  }, at);
};
const next = async (times) => {
  for (let i = 0; i < times; i++) await button('Next frame').click();
};

/** What it looks like while the button that shows the drawing alone is held. */
const heldDown = async (at) => {
  const b = await page.getByRole('button', { name: 'Hold to see it before the camera' }).boundingBox();
  await page.mouse.move(b.x + 10, b.y + 10);
  await page.mouse.down();
  const shown = await picture(at);
  await page.mouse.up();
  return shown;
};

const save = async (format, during) => {
  await button('Export…').click();
  await page.locator('dialog label', { hasText: format }).first().click();
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 300000 }), page.locator('dialog button[type=submit]').click().then(during)]);
  const path = join(mkdtempSync(join(tmpdir(), 'cel-smoke-')), 'file');
  await file.saveAs(path);
  return { name: file.suggestedFilename(), bytes: readFileSync(path) };
};

const framesIn = (bytes, type) =>
  page.evaluate(
    async ({ bytes, type }) => {
      const decoder = new ImageDecoder({ data: new Uint8Array(bytes), type });
      await decoder.tracks.ready;
      await decoder.completed;
      const { frameCount } = decoder.tracks.selectedTrack;
      (await decoder.decode({ frameIndex: frameCount - 1 })).image.close();
      decoder.close();
      return frameCount;
    },
    { bytes: [...bytes], type },
  );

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
  await button('Choose files').waitFor({ timeout: 60000 });
  loaded = true;
  check('there is nothing to export before a drawing is open', await button('Export…').isDisabled());

  const first = await drawing('run1.png');
  await page.setInputFiles('.drawings-input', [await drawing('run10.png', { x: 600 }), first, await drawing('run2.png', { x: 500 }), await drawing('small.png', { width: 700, x: 200 })]);
  await page.waitForSelector('.view canvas:not([hidden])', { timeout: 30000 });
  const names = await page.locator('.controls ol .file').allInnerTexts();
  check('drawings open in the order of the numbers in their names', names.join() === 'run1.png,run2.png,run10.png', names.join());
  check('a drawing from another canvas is refused, with both sizes', /700 × 810.*1080 × 810/.test(await status()), await status());

  const seen = new Set();
  for (const end = Date.now() + 30000; seen.size < 4 && Date.now() < end; ) seen.add((await picture()).print);
  check('it plays', seen.size >= 4);
  await button('Pause').click();

  // Three drawings held for 3 frames come back after 9.
  await button('Remaster').click();
  await slider(/^Grain \d/).fill('0');
  await slider('Dust and scratches on cels').fill('1');
  const [one, same, back] = [await picture(), await next(9).then(() => picture()), await next(3).then(() => picture())];
  check('a drawing that comes back brings the same dust and shadow', one.print === same.print);
  check('another drawing looks different', same.print !== back.print);

  // An own background, seen while the button is held.
  await page.setInputFiles('.background-input', [await drawing('room.png', { back: '#336699', x: 1080 })]);
  await button('Your picture').click();
  const corner = await heldDown([0.02, 0.98]);
  check('the own background is behind the cel, as it was painted', corner.color.join() === '51,102,153', corner.color.join());
  check('held, the drawing keeps its own color', (await heldDown([0.6, 0.5])).color.join() === '200,55,45');

  // The cel moves on a framed picture.
  await button('16:9').click();
  await picture();
  const box = await page.locator('.view canvas').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 0.7 * box.width, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  const moved = Number(await slider('Left and right').inputValue());
  check('dragging moves the cel', Math.abs(moved - 0.2) < 0.02, String(moved));
  await button('Undo').click();
  check('Undo puts it back', (await slider('Left and right').inputValue()) === '0');
  await button('1:1').click();

  // Transmitted light: picked from the drawing, painted by hand, and never flashing more than 3 times a second.
  const light = page.getByRole('group', { name: 'Transmitted light', exact: true }).locator('button');
  const middle = [0.6, 0.5]; // on the square in every drawing
  const dark = await picture(middle);
  await light.filter({ hasText: 'On' }).click();
  await page.waitForSelector('text=Press on the part that should shine');
  const frameBox = await page.locator('.view canvas').boundingBox();
  const press = (x, y) => page.mouse.click(frameBox.x + x * frameBox.width, frameBox.y + y * frameBox.height);
  await press(0.05, 0.5);
  check('a see-through place gives no color', /see-through/.test(await page.locator('.bar').innerText()));
  await press(...middle);
  const key = await page.locator('label.color', { hasText: 'Color that shines' }).locator('input').inputValue();
  check('the color is picked from the drawing', key === '#c8372d', key);
  const shining = await picture(middle);
  const sum = (c) => c.reduce((a, b) => a + b);
  check('the part in that color shines', sum(shining.color) > sum(dark.color) + 200, `${dark.color} to ${shining.color}`);
  await button('Paint what shines').click();
  await page.locator('dialog.paint').getByRole('button', { name: 'Clear', exact: true }).click();
  await page.locator('dialog.paint').getByRole('button', { name: 'Done', exact: true }).click();
  const erased = await picture(middle);
  check('a drawing whose light was erased does not shine', erased.print === dark.print, String(erased.color));
  await button('1 (on ones)').click();
  await next(1);
  const warned = await page.waitForSelector('text=The light stays off', { timeout: 5000 }).then((e) => e.innerText(), () => '');
  const off = await picture(middle);
  check('a light that would flash more than 3 times a second stays off', /flash 8 times/.test(warned) && sum(off.color) < sum(dark.color) + 60, `${off.color}: ${warned}`);
  await button('3 (on threes)').click();
  check('and comes back when each drawing is held longer', (await page.getByText('The light stays off').count()) === 0);

  // Files. One second, to keep them short.
  await button('TV, 16 mm').click();
  await slider('Loop length').fill('1');
  let locked = false;
  const mp4 = await save('MP4', async () => {
    await page.waitForSelector('.bar [role=progressbar]');
    locked = await slider('Weave').isDisabled();
  });
  check('the controls are locked while an export draws', locked);
  check('MP4 is a video', mp4.name === 'anime-cel.mp4' && mp4.bytes.toString('latin1', 4, 8) === 'ftyp', `${mp4.bytes.length} bytes`);
  const video = await page.evaluate(async (bytes) => {
    const v = document.createElement('video');
    v.src = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'video/mp4' }));
    await new Promise((ok, fail) => ((v.onloadedmetadata = ok), (v.onerror = () => fail(new Error('the video does not play')))));
    return { width: v.videoWidth, height: v.videoHeight, duration: v.duration };
  }, [...mp4.bytes]);
  check('of the right size and length', video.width === 1080 && video.height === 1080 && Math.abs(video.duration - 27 / 24) < 0.05, JSON.stringify(video));

  const gif = await save('GIF');
  const gifFrames = await framesIn(gif.bytes, 'image/gif');
  check('the GIF has one frame for each drawing', gif.bytes.toString('latin1', 0, 6) === 'GIF89a' && gifFrames === 9, `${gifFrames} frames, ${gif.bytes.length} bytes`);
  const webp = await save('Animated WebP');
  const webpFrames = await framesIn(webp.bytes, 'image/webp');
  check('so has the WebP', webp.bytes.toString('latin1', 8, 12) === 'WEBP' && webpFrames === 9, `${webpFrames} frames, ${webp.bytes.length} bytes`);
  const zip = await save('PNG frames');
  check('the ZIP holds every frame of film', zip.name === 'anime-cel-24fps.zip' && zip.bytes.readUInt16LE(zip.bytes.length - 12) === 27, zip.name);

  // Links.
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
  await slider('Weave').fill('2');
  await button('Copy link').click();
  await page.waitForSelector('text=Link copied.');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const tab = await context.newPage();
  await tab.goto(link, { waitUntil: 'networkidle' });
  await tab.setInputFiles('.drawings-input', [first]);
  await tab.waitForSelector('.view canvas:not([hidden])', { timeout: 30000 });
  check('a link brings its settings', (await slider('Weave', tab).inputValue()) === '2' && (await tab.getByRole('button', { name: '1:1', exact: true }).getAttribute('aria-pressed')) === 'true');
  await tab.goto(link.replace('/cel/', '/riso/'), { waitUntil: 'networkidle' });
  const pointed = await tab.getByRole('link', { name: 'Open it there' }).getAttribute('href');
  check("another tool points a cel's link here", pointed?.startsWith('/cel/#') ?? false);
  await tab.close();

  // A drawing larger than the video.
  await page.setInputFiles('.drawings-input', [await largePicture()]);
  await button('As drawn').click();
  await page.waitForFunction(() => document.querySelector('.view canvas').width === 1920, null, { timeout: 30000 });
  const still = await save('This frame (PNG)');
  check("a frame as a PNG keeps the drawing's own size", pngSize(still.bytes) === '2401 × 1800', pngSize(still.bytes));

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
