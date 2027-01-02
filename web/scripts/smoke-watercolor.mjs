// Smoke test of the Watercolor page in a real browser, for a deployed address or `pnpm -C web preview`.
//
//   pnpm -C web smoke:watercolor [URL]   (default: the public demo; use http://localhost:4173/watercolor/ for a local build)
//
// Checks: the page opens empty; pictures that cannot be painted in are refused with a reason, and wide, opaque ones
// open; paint fills the shape it is dropped in and stays inside its lines; clear water thins paint that is wet; Undo,
// Redo and an empty sheet work; the pigments in use are locked; the finished picture and the paint alone come out as
// PNGs of the lineart's size, the second see-through; the timelapse is an MP4 as long as asked; the strokes file is a
// recording; a painting survives the graphics being reset; a copied link brings its settings, and another tool's page
// points a link here; nothing is sent over the network once the page has loaded (the site's own code is the
// exception); no CSP errors.
//
// Needs Chromium for Playwright (`pnpm -C web exec playwright install chromium`). Exit code 0 when every check
// passes, 1 when one fails, 2 when Playwright cannot be loaded.
import { readFileSync } from 'node:fs';

const url = process.argv[2] ?? process.env.SMOKE_URL ?? 'https://amoeba-playground-deploy.pages.dev/watercolor/';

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
page.on('dialog', (d) => d.accept());

const [W, H] = [800, 600];
/** Two boxes side by side, drawn with a line of 4 px on `back` (or on nothing), as a file for setInputFiles. */
const lineart = async ({ width = W, height = H, back = null, lines = true, type = 'image/png' } = {}) => ({
  name: 'lineart',
  mimeType: type,
  buffer: Buffer.from(
    await page.evaluate(
      async ({ width, height, back, lines, type }) => {
        const c = new OffscreenCanvas(width, height);
        const g = c.getContext('2d');
        if (back) {
          g.fillStyle = back;
          g.fillRect(0, 0, width, height);
        }
        g.strokeStyle = '#111';
        g.lineWidth = 4;
        if (lines) {
          g.strokeRect(0.1 * width, 0.2 * height, 0.35 * width, 0.6 * height);
          g.strokeRect(0.55 * width, 0.2 * height, 0.35 * width, 0.6 * height);
        }
        return Array.from(new Uint8Array(await (await c.convertToBlob({ type })).arrayBuffer()));
      },
      { width, height, back, lines, type },
    ),
  ),
});

const button = (name) => page.getByRole('button', { name, exact: true });
const slider = (label, on = page) => on.locator('label').filter({ hasText: label }).locator('input[type=range]');
const status = async () => (await page.locator('.bar .status').allInnerTexts()).join(' ');
const open = async (file) => {
  await page.setInputFiles('.lineart-input', file);
  await page.waitForFunction(() => !/Opening/.test(document.querySelector('.bar .status')?.textContent ?? ''), null, { timeout: 60000 });
};

const at = async (x, y) => {
  const box = await page.locator('.view canvas').boundingBox();
  return [box.x + x * box.width, box.y + y * box.height];
};
const drop = async (x, y) => page.mouse.click(...(await at(x, y)));
const brush = async (...points) => {
  await page.mouse.move(...(await at(...points[0])));
  await page.mouse.down();
  for (const p of points.slice(1)) await page.mouse.move(...(await at(...p)), { steps: 5 });
  await page.mouse.up();
};

/** Colors of a picture at places given in fractions: of the preview, or of a PNG. */
const colors = async (places, png = null) => {
  if (!png) await page.waitForTimeout(300);
  return page.evaluate(
    async ({ places, png }) => {
      const source = png ? await createImageBitmap(new Blob([new Uint8Array(png)], { type: 'image/png' })) : document.querySelector('.view canvas');
      const t = new OffscreenCanvas(source.width, source.height).getContext('2d');
      t.drawImage(source, 0, 0);
      return { width: source.width, height: source.height, at: places.map(([x, y]) => [...t.getImageData(Math.floor(x * source.width), Math.floor(y * source.height), 1, 1).data]) };
    },
    { places, png: png && [...png] },
  );
};
const colorAt = async (x, y) => (await colors([[x, y]])).at[0];
const white = ([r, g, b]) => Math.min(r, g, b) > 235;
const blue = ([r, , b]) => b - r > 40;

const save = async (format, go = page.locator('dialog button[type=submit]'), prepare = async () => {}) => {
  if (format) {
    await button('Export…').click();
    await page.locator('dialog label').filter({ hasText: format }).click();
    await prepare();
  }
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), go.click()]);
  return { name: download.suggestedFilename(), bytes: readFileSync(await download.path()) };
};

try {
  await page.goto(url, { waitUntil: 'networkidle' });
  check('the page opens empty, with a place to drop a lineart', await page.getByText('Drop your lineart').isVisible());
  loaded = true;

  // Pictures at the edges of what can be opened.
  await open(await lineart({ width: 1, height: 1 }));
  check('a 1 × 1 picture is refused with the size it needs', /32 × 32/.test(await status()), await status());
  await open(await lineart({ back: '#101014', lines: false }));
  check('an all dark picture is refused with a reason', /reads as line/.test(await status()), await status());
  await open(await lineart({ lines: false }));
  check('a see-through picture without lines opens, and says so', (await page.locator('.view canvas').isVisible()) && /No lines/.test(await status()), await status());
  await open(await lineart({ width: 6000, height: 400 }));
  check('a 6000 × 400 picture opens smaller, and says at what size', /4096 × 273/.test(await status()), await status());
  await open(await lineart({ back: '#c9c9c9', type: 'image/jpeg' }));
  await drop(0.27, 0.5);
  await page.waitForTimeout(1500);
  const onGrey = await colors([[0.27, 0.5], [0.5, 0.5]]);
  check('a JPEG on a grey background holds the water at its lines', blue(onGrey.at[0]) && !blue(onGrey.at[1]), JSON.stringify(onGrey.at));

  // Painting.
  await open(await lineart());
  const blank = await colorAt(0.27, 0.5);
  await slider('Brush size').fill('0.35');
  await brush([0.15, 0.3], [0.4, 0.3], [0.4, 0.5], [0.15, 0.5], [0.15, 0.7], [0.4, 0.7]);
  await page.waitForTimeout(3000);
  const painted = await colors([[0.27, 0.3], [0.27, 0.5], [0.05, 0.5], [0.47, 0.5], [0.7, 0.5]]); // the brush reaches over the line at 0.45
  check('paint covers what the brush went over', white(blank) && blue(painted.at[0]) && blue(painted.at[1]), JSON.stringify(painted.at.slice(0, 2)));
  check('no paint crosses the lines', painted.at.slice(2).every(white), JSON.stringify(painted.at.slice(2)));
  const pigments = page.locator('.controls select');
  check('the pigment in use is locked, the others are free', (await pigments.nth(0).isDisabled()) && (await pigments.nth(1).isEnabled()));
  const before = await colorAt(0.27, 0.5);
  await button('Clear water').click();
  await drop(0.27, 0.5);
  await page.waitForTimeout(2000);
  const watered = await colorAt(0.27, 0.5);
  check('clear water thins wet paint', watered[0] > before[0], `${before.slice(0, 3)} to ${watered.slice(0, 3)}`);

  await button('Undo').click();
  await button('Undo').click();
  check('Undo takes the strokes back', white(await colorAt(0.27, 0.3)) && (await button('Undo').isDisabled()));
  await button('Redo').click();
  check('Redo brings the paint back', blue(await colorAt(0.27, 0.3)));
  await button('Clear the paper').click();
  check('the paper can be cleared', white(await colorAt(0.27, 0.3)));
  await page.keyboard.press('Control+z');
  check('and Ctrl+Z brings the painting back', blue(await colorAt(0.27, 0.3)));

  // Files.
  const picture = await save('Finished picture');
  const whole = await colors([[0.27, 0.3], [0.5, 0.5], [0.1, 0.5]], picture.bytes);
  check(
    "the finished picture has the lineart's size, its paint and its lines",
    picture.name === 'watercolor.png' && whole.width === W && whole.height === H && blue(whole.at[0]) && white(whole.at[1]) && whole.at[2][0] < 90,
    `${whole.width} × ${whole.height}, ${JSON.stringify(whole.at)}`,
  );
  const layer = await save('Paint only');
  const alone = await colors([[0.27, 0.3], [0.5, 0.5], [0.55, 0.5]], layer.bytes);
  check('the paint alone is see-through where there is none, without the lines', layer.name === 'watercolor-paint.png' && alone.width === W && alone.at[0][3] > 40 && alone.at[1][3] === 0 && alone.at[2][3] === 0, JSON.stringify(alone.at));
  const mp4 = await save('MP4', undefined, () => slider('Length', page.locator('dialog')).fill('10'));
  const film = await page.evaluate(async (bytes) => {
    const v = document.createElement('video');
    v.muted = true;
    v.src = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'video/mp4' }));
    const shown = async (time) => {
      await new Promise((ok, no) => Object.assign(v, { onseeked: ok, onerror: () => no(new Error('the video does not play')), currentTime: time }));
      const t = new OffscreenCanvas(v.videoWidth, v.videoHeight).getContext('2d');
      t.drawImage(v, 0, 0);
      return [...t.getImageData(Math.floor(0.27 * v.videoWidth), Math.floor(0.3 * v.videoHeight), 1, 1).data];
    };
    await new Promise((ok, no) => Object.assign(v, { onloadeddata: ok, onerror: () => no(new Error('the video does not open')) }));
    return { seconds: v.duration, size: [v.videoWidth, v.videoHeight], first: await shown(0), last: await shown(v.duration - 0.2) };
  }, [...mp4.bytes]);
  check(
    'the timelapse lasts as long as asked, from the blank lineart to the painting',
    mp4.name === 'watercolor-timelapse.mp4' && Math.abs(film.seconds - 10) < 0.1 && white(film.first) && blue(film.last),
    JSON.stringify(film),
  );
  const strokes = JSON.parse((await save(null, button('Save strokes (JSON)'))).bytes.toString());
  check('the strokes come out as a recording', strokes.version === 1 && strokes.events.length > 20 && strokes.palette[0] === 'ultramarine' && strokes.steps > strokes.events.at(-1).step, `${strokes.events.length} dabs, ${strokes.steps} steps`);

  // The graphics card gives up, and comes back.
  const kept = await colorAt(0.27, 0.3);
  await page.evaluate(() => {
    const lose = document.querySelector('.view canvas').getContext('webgl2').getExtension('WEBGL_lose_context');
    lose.loseContext();
    setTimeout(() => lose.restoreContext(), 300);
  });
  await page.getByText('The browser reset the graphics').waitFor({ timeout: 5000 });
  await page.locator('.view canvas').waitFor({ timeout: 30000 });
  await button('Export…').waitFor({ timeout: 120000 }); // it is away while the strokes are painted again
  const again = await colorAt(0.27, 0.3);
  check('the painting comes back after the graphics are reset', kept.every((v, i) => Math.abs(v - again[i]) < 25), `${kept} and ${again}`);

  // Links.
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
  await button('Rough').click();
  await slider('Leaking').fill('0.4');
  await button('Copy link').click();
  await page.waitForSelector('text=Link copied.');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const file = await lineart();
  const tab = await context.newPage();
  await tab.goto(link, { waitUntil: 'networkidle' });
  await tab.setInputFiles('.lineart-input', file);
  await tab.waitForSelector('.view canvas:not([hidden])', { timeout: 60000 });
  check('a link brings its settings', (await slider('Leaking', tab).inputValue()) === '0.4' && (await tab.getByRole('button', { name: 'Rough', exact: true }).getAttribute('aria-pressed')) === 'true');
  await tab.goto(link.replace('/watercolor/', '/riso/'), { waitUntil: 'networkidle' });
  const pointed = await tab.getByRole('link', { name: 'Open it there' }).getAttribute('href');
  check("another tool points a watercolor's link here", pointed?.startsWith('/watercolor/#') ?? false);
  await tab.close({ runBeforeUnload: false });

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
