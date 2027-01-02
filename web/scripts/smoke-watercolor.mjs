// Smoke test of the Watercolor page in a real browser, for a deployed address or `pnpm -C web preview`.
//
//   pnpm -C web smoke:watercolor [URL] [PART]   (default: the public demo, every part; use
//                                                http://localhost:4173/watercolor/ for a local build)
//
// Parts, each in a page of its own:
//   sheet   the page opens ready to paint, without a lineart; paint, a second pigment, mixes and wells; Undo, Redo and a
//           clean sheet; the towel lifts; the tilted board moves the paint down; the dryer dries.
//   lines   pictures that cannot be used are refused with a reason; a lineart gives a clean sheet its shape; paint and
//           runs stay inside its lines on a steep board; over a painting the page asks where it should go, and Undo
//           takes it off again.
//   files   the picture on its paper and on white, the paint alone and the timelapse; the strokes as a recording; the
//           painting survives the graphics being reset; links.
//   saving  a wet painting saved to a file opens as it was; a damaged file is refused; the last painting is offered on
//           the next visit and can be deleted.
// In each, nothing may be sent over the network once the page has loaded (the site's own code is the exception), and
// there may be no errors in the console, CSP included.
//
// Needs Chromium for Playwright (`pnpm -C web exec playwright install chromium`). Exit code 0 when every check
// passes, 1 when one fails, 2 when Playwright cannot be loaded.
import { readFileSync } from 'node:fs';

const url = process.argv[2] ?? process.env.SMOKE_URL ?? 'https://amoeba-playground-deploy.pages.dev/watercolor/';
const PARTS = ['sheet', 'lines', 'files', 'saving'];
const parts = process.argv[3] ? [process.argv[3]] : PARTS;
if (!parts.every((p) => PARTS.includes(p))) throw new Error(`No such part. There are: ${PARTS.join(', ')}`);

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
let context, page, loaded, consoleErrors, requestsAfterLoad;

/** A new visit to the page; a new context also forgets what the browser kept. */
async function visit(fresh = true) {
  if (fresh) {
    await context?.close();
    context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  } else await page.close({ runBeforeUnload: false });
  page = await context.newPage();
  loaded = false;
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  page.on('request', (r) => loaded && /^(https?|wss?):/.test(r.url()) && requestsAfterLoad.push({ method: r.method(), url: r.url() }));
  page.on('websocket', (w) => loaded && requestsAfterLoad.push({ method: 'WS', url: w.url() }));
  page.on('dialog', (d) => d.accept());
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('.view canvas:not([hidden])', { timeout: 60000 });
  loaded = true;
}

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
const state = () => page.locator('.state').innerText();
const open = async (file) => {
  await page.setInputFiles('.lineart-input', file);
  await page.waitForFunction(() => !/Opening/.test(document.querySelector('.state').textContent) && !document.querySelector('.dock').disabled, null, { timeout: 60000 });
};
/** Tilts the board with the keyboard: so many steps of 5° towards the artist from flat. */
const tilt = async (steps) => {
  await page.getByRole('slider', { name: 'Tilt' }).focus();
  await page.keyboard.press('Home');
  for (let i = 0; i < steps; i++) await page.keyboard.press('ArrowDown');
};

const at = async (x, y) => {
  const box = await page.locator('.view canvas').boundingBox();
  return [box.x + x * box.width, box.y + y * box.height];
};
const brush = async (...points) => {
  await page.mouse.move(...(await at(...points[0])));
  await page.mouse.down();
  for (const p of points.slice(1)) await page.mouse.move(...(await at(...p)), { steps: 8 });
  await page.mouse.up();
};

/** The mean colors around places given in fractions, of the preview or of a PNG, and how much they vary there. */
const colors = async (places, png = null) => {
  if (!png) await page.waitForTimeout(300);
  return page.evaluate(
    async ({ places, png }) => {
      const source = png ? await createImageBitmap(new Blob([new Uint8Array(png)], { type: 'image/png' })) : document.querySelector('.view canvas');
      const t = new OffscreenCanvas(source.width, source.height).getContext('2d');
      t.drawImage(source, 0, 0);
      const side = Math.max(3, Math.round(source.width / 80));
      return {
        width: source.width,
        height: source.height,
        at: places.map(([x, y]) => {
          const { data } = t.getImageData(Math.round(x * source.width - side / 2), Math.round(y * source.height - side / 2), side, side);
          const sums = [0, 0, 0, 0];
          data.forEach((v, i) => (sums[i % 4] += v));
          return sums.map((v) => Math.round(v / (side * side)));
        }),
        vary: places.map(([x, y]) => {
          const { data } = t.getImageData(Math.round(x * source.width - side / 2), Math.round(y * source.height - side / 2), side, side);
          const reds = [...data].filter((_, i) => i % 4 === 0);
          return Math.max(...reds) - Math.min(...reds);
        }),
      };
    },
    { places, png: png && [...png] },
  );
};
const colorAt = async (x, y) => (await colors([[x, y]])).at[0];
const cream = ([r, g, b]) => r > 225 && g > 215 && r - b > 8 && r - b < 50;
const white = ([r, g, b]) => Math.min(r, g, b) > 248;
const blue = ([r, , b]) => b - r > 25;
const said = (list) => JSON.stringify(list);
/** How far down, in a column of the preview, there is paint. */
const lowest = (x) =>
  page.evaluate((x) => {
    const c = document.querySelector('.view canvas');
    const t = new OffscreenCanvas(c.width, c.height).getContext('2d');
    t.drawImage(c, 0, 0);
    const { data } = t.getImageData(Math.round(x * c.width), 0, 1, c.height);
    let low = 0;
    for (let y = 0; y < c.height; y++) if (data[4 * y + 2] - data[4 * y] > 10) low = y / c.height;
    return low;
  }, x);

/** Waits for the paint to get somewhere: it moves slower than life where the graphics are made by software. */
const until = async (there, ms = 90000) => {
  for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(500)) if (await there()) return true;
  return there();
};

const save = async (format, go = page.locator('dialog[open] button[type=submit]'), prepare = async () => {}) => {
  if (format) {
    await button('Export…').click();
    await page.locator('dialog[open] label').filter({ hasText: format }).click();
    await prepare();
  }
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), go.click()]);
  return { name: download.suggestedFilename(), bytes: readFileSync(await download.path()) };
};
/** The graphics card gives up, and comes back. */
const reset = async () => {
  await page.evaluate(() => {
    const lose = document.querySelector('.view canvas').getContext('webgl2').getExtension('WEBGL_lose_context');
    lose.loseContext();
    setTimeout(() => lose.restoreContext(), 300);
  });
  await page.getByText('The browser reset the graphics').waitFor({ timeout: 5000 });
  await page.waitForFunction(() => !document.querySelector('.view canvas').hidden && !document.querySelector('.dock').disabled, null, { timeout: 120000 });
};
const near = (a, b, most = 25) => a.every((v, i) => Math.abs(v - b[i]) <= most);

const checks = {
  async sheet() {
    const clean = await colors([[0.3, 0.3]]);
    check('the page opens with a lit sheet of cream paper, ready to paint', cream(clean.at[0]) && clean.vary[0] > 8 && /Paint on the sheet/.test(await state()), said(clean));
    await brush([0.15, 0.2], [0.6, 0.2]);
    await page.waitForTimeout(1500);
    const painted = await colors([[0.3, 0.2], [0.3, 0.6]]);
    check('a stroke paints where the brush went, and nowhere else', blue(painted.at[0]) && cream(painted.at[1]), said(painted.at));
    check('the sheet keeps its shape once there is paint on it', await button('Square').isDisabled());

    await button('Hansa Yellow').click();
    await brush([0.4, 0.2], [0.4, 0.24]);
    await button('Mix').click();
    await button('Phthalo Blue').click();
    await button('Hansa Yellow').click();
    const mixed = await page.locator('.mix .name').innerText();
    check('pigments mix by parts', /Hansa Yellow 2 \+ Phthalo Blue 1/.test(mixed), mixed);
    await page.locator('.well').first().click();
    await button('Mix').click();
    await button('Cadmium Red').click();
    await page.locator('.well').first().click();
    check('a well gives its mix back', (await page.locator('.mix .name').innerText()) === mixed);
    await brush([0.15, 0.4], [0.6, 0.4]);
    await page.waitForTimeout(1000);
    const [r, g, b] = await colorAt(0.3, 0.4);
    check('a mix of yellow and blue paints green', g > r && g > b, said([r, g, b]));

    for (let i = 0; i < 3; i++) await button('Undo').click();
    check('Undo takes the strokes back', cream(await colorAt(0.3, 0.2)) && (await button('Undo').isDisabled()));
    await button('Redo').click();
    check('Redo brings the paint back', blue(await colorAt(0.3, 0.2)));
    await button('Clear the paper').click();
    check('the paper can be cleared', cream(await colorAt(0.3, 0.2)));
    await page.keyboard.press('Control+z');
    check('and Ctrl+Z brings the painting back', blue(await colorAt(0.3, 0.2)));

    const before = await colorAt(0.3, 0.2);
    await button('Towel').click();
    for (let i = 0; i < 3; i++) await brush([0.2, 0.2], [0.4, 0.2]);
    await page.waitForTimeout(500);
    const lifted = await colorAt(0.3, 0.2);
    check('the towel lifts wet paint', lifted[0] > before[0] + 15, `${before} to ${lifted}`);

    await button('Clear the paper').click();
    await button('Ultramarine').click();
    await tilt(0);
    await slider('Water').fill('0.95');
    await slider('Size').fill('0.3');
    await brush([0.2, 0.15], [0.8, 0.15], [0.8, 0.25], [0.2, 0.25], [0.2, 0.3], [0.8, 0.3]);
    await page.waitForTimeout(1500);
    const flat = await lowest(0.5);
    await tilt(12);
    check('the tilt says where the board leans', (await page.getByRole('slider', { name: 'Tilt' }).getAttribute('aria-valuetext')) === '60° towards you');
    let tilted = 0;
    await until(async () => (tilted = Math.max(...(await Promise.all([0.3, 0.4, 0.5, 0.6, 0.7].map(lowest))))) > flat + 0.05);
    check('a tilted board moves wet paint down', tilted > flat + 0.05, `${flat.toFixed(3)} to ${tilted.toFixed(3)}`);

    check('the page says that the paper is wet', /wet/.test(await state()));
    await button('Clear the paper').click();
    await tilt(0);
    await slider('Water').fill('0.2');
    await slider('Size').fill('0.1');
    await brush([0.3, 0.5], [0.4, 0.5]);
    const dryer = await button('Dryer').boundingBox();
    await page.mouse.move(dryer.x + 10, dryer.y + 10);
    await page.mouse.down();
    await page.getByText('The paper is dry.').waitFor({ timeout: 90000 }).then(() => check('the dryer dries the paper', true), () => check('the dryer dries the paper', false));
    await page.mouse.up();
  },

  async lines() {
    // Pictures at the edges of what can be opened.
    await open(await lineart({ width: 1, height: 1 }));
    check('a 1 × 1 picture is refused with the size it needs', /32 × 32/.test(await state()), await state());
    await open(await lineart({ back: '#101014', lines: false }));
    check('an all dark picture is refused with a reason', /reads as line/.test(await state()), await state());
    await open(await lineart({ lines: false }));
    check('a see-through picture without lines opens, and says so', /No lines/.test(await state()), await state());
    await open(await lineart({ width: 6000, height: 400 }));
    check('a 6000 × 400 picture opens smaller, and says at what size', /4096 × 273/.test(await state()), await state());
    await open(await lineart({ back: '#c9c9c9', type: 'image/jpeg' }));
    await brush([0.27, 0.5], [0.3, 0.5]);
    await page.waitForTimeout(1500);
    const onGrey = await colors([[0.27, 0.5], [0.5, 0.5]]);
    check('a JPEG on a grey background holds the water at its lines', blue(onGrey.at[0]) && !blue(onGrey.at[1]), said(onGrey.at));

    // A steep board, a lot of water, and a line under it.
    await button('Clear the paper').click();
    await open(await lineart());
    const box = await page.locator('.view canvas').boundingBox();
    check('a lineart gives a clean sheet its shape', Math.abs(box.width / box.height - W / H) < 0.01, `${Math.round(box.width)} × ${Math.round(box.height)}`);
    await tilt(13);
    await slider('Water').fill('1');
    await slider('Size').fill('0.35');
    await brush([0.15, 0.3], [0.4, 0.3], [0.4, 0.5], [0.15, 0.5], [0.15, 0.6], [0.4, 0.6]); // the brush reaches over the line at 0.45
    await until(async () => blue(await colorAt(0.27, 0.77)));
    await page.waitForTimeout(5000); // time to get through the line, if it could
    const held = await colors([[0.27, 0.5], [0.27, 0.77], [0.27, 0.86], [0.27, 0.95], [0.05, 0.5], [0.5, 0.5], [0.7, 0.5]]);
    check('paint fills the shape, down to its lower line', blue(held.at[0]) && blue(held.at[1]), said(held.at.slice(0, 2)));
    check('neither paint nor a run crosses the lines', held.at.slice(2).every(cream), said(held.at.slice(2)));

    // Over a painting.
    await button('Take it off').click();
    const line = [0.45, 0.4];
    const without = await colors([line]);
    await open(await lineart({ width: 400, height: 400 }));
    await button('On this sheet').click();
    await page.waitForFunction(() => !document.querySelector('.dock').disabled);
    const placed = await colors([[0.5, 0.05], [0.27, 0.5]]);
    // A square in the middle of an 800 by 600 sheet: its left box begins at a tenth of it.
    const edge = (0.5 - 0.5 * (H / W)) + 0.1 * (H / W);
    const dark = await page.evaluate((x) => {
      const c = document.querySelector('.view canvas');
      const t = new OffscreenCanvas(c.width, c.height).getContext('2d');
      t.drawImage(c, 0, 0);
      const { data } = t.getImageData(Math.round(x * c.width) - 6, Math.round(0.7 * c.height), 12, 1);
      return Math.min(...[...data].filter((_, i) => i % 4 === 0));
    }, edge);
    check('a lineart placed on a painting lies in its middle, and the paint stays', dark < 90 && blue(placed.at[1]), `${dark}, ${said(placed.at)}`);
    await button('Undo').click();
    const back = await colors([line, [0.27, 0.5]]);
    check('Undo takes the lineart off and leaves the paint', near(back.at[0], without.at[0]) && blue(back.at[1]) && (await button('Take it off').count()) === 0, said([without.at, back.at]));
    await open(await lineart());
    await button('Cancel').click();
    check('nothing happens when the artist changes their mind', blue(await colorAt(0.27, 0.5)));
    await open(await lineart());
    await button('On a new sheet').click();
    await page.waitForFunction(() => !document.querySelector('.dock').disabled);
    check('a new sheet is clean', cream(await colorAt(0.27, 0.5)));
  },

  async files() {
    await open(await lineart());
    await slider('Size').fill('0.35');
    await brush([0.15, 0.3], [0.4, 0.3], [0.4, 0.5], [0.15, 0.5], [0.15, 0.7], [0.4, 0.7]);
    await page.waitForTimeout(2500);
    const places = [[0.27, 0.3], [0.5, 0.5], [0.1, 0.5]];
    const size = ({ width, height }) => width === W && height === H;
    const picture = await save('Finished picture');
    const whole = await colors(places, picture.bytes);
    check("the finished picture has the lineart's size, its paint, its lines and its paper", picture.name === 'watercolor.png' && size(whole) && blue(whole.at[0]) && cream(whole.at[1]) && whole.at[2][0] < 190, `${whole.width} × ${whole.height}, ${said(whole.at)}`);
    const plain = await colors(places, (await save('Finished picture', undefined, () => page.getByLabel('White paper').check())).bytes);
    check('or white paper', size(plain) && blue(plain.at[0]) && white(plain.at[1]) && plain.vary[1] === 0, said(plain));
    const layer = await save('Paint only');
    const alone = await colors([[0.27, 0.3], [0.5, 0.5], [0.55, 0.5]], layer.bytes);
    check('the paint alone is see-through where there is none, without the lines', layer.name === 'watercolor-paint.png' && size(alone) && alone.at[0][3] > 40 && alone.at[1][3] === 0 && alone.at[2][3] === 0, said(alone.at));
    const mp4 = await save('MP4', undefined, () => slider('Length', page.locator('dialog[open]')).fill('10'));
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

    check('the timelapse lasts as long as asked, from the clean sheet to the painting', mp4.name === 'watercolor-timelapse.mp4' && Math.abs(film.seconds - 10) < 0.1 && !blue(film.first) && blue(film.last), said(film));
    const strokes = JSON.parse((await save(null, button('Save strokes (JSON)'))).bytes.toString());
    check('the strokes come out as a recording', strokes.version === 2 && strokes.events.length > 20 && strokes.events.some((e) => e.mix?.ultramarine === 1) && strokes.steps > strokes.events.at(-1).step, `${strokes.events.length} events, ${strokes.steps} steps`);

    const was = await colorAt(0.27, 0.3);
    await reset();
    const again = await colorAt(0.27, 0.3);
    check('the painting comes back after the graphics are reset', near(was, again), `${was} and ${again}`);

    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
    await button('Rough').click();
    await tilt(7);
    await button('Burnt Sienna').click();
    await button('Copy link').click();
    await page.waitForSelector('text=Link copied.');
    const link = await page.evaluate(() => navigator.clipboard.readText());
    const tab = await context.newPage();
    await tab.goto(link, { waitUntil: 'networkidle' });
    await tab.getByText('Settings from the link are in.').waitFor({ timeout: 60000 });
    const settings = [await tab.locator('.mix .name').innerText(), await tab.getByRole('button', { name: 'Rough', exact: true }).getAttribute('aria-pressed'), await tab.getByRole('slider', { name: 'Tilt' }).getAttribute('aria-valuenow')];
    check('a link brings its settings', said(settings) === said(['Burnt Sienna', 'true', '35']), said(settings));
    await tab.goto(link.replace('/watercolor/', '/riso/'), { waitUntil: 'networkidle' });
    const pointed = await tab.getByRole('link', { name: 'Open it there' }).getAttribute('href');
    check("another tool points a watercolor's link here", pointed?.startsWith('/watercolor/#') ?? false);
    await tab.close({ runBeforeUnload: false });
  },

  async saving() {
    const places = [[0.25, 0.3], [0.35, 0.5], [0.3, 0.9], [0.7, 0.5]];
    await open(await lineart());
    await tilt(6);
    await slider('Water').fill('0.9');
    await brush([0.15, 0.3], [0.4, 0.3], [0.4, 0.5], [0.15, 0.5]);
    await page.waitForTimeout(1500);
    const file = await save(null, button('Save painting'));
    const was = (await colors(places)).at;
    check('a painting is saved as a project file', /^watercolor-\d{4}-\d\d-\d\d\.amoeba$/.test(file.name) && file.bytes.subarray(0, 2).toString() === 'PK', `${file.name}, ${Math.round(file.bytes.length / 1000)} kB`);
    const project = { name: file.name, mimeType: '', buffer: file.bytes };
    const openProject = async (from) => {
      await page.setInputFiles('.project-input', from);
      await page.waitForFunction(() => !/Opening/.test(document.querySelector('.state').textContent) && !document.querySelector('.dock').disabled, null, { timeout: 60000 });
    };

    await visit();
    check('a new browser has no painting to offer', (await page.locator('.last').count()) === 0);
    await openProject(project);
    const now = (await colors(places)).at;
    check('it opens in another browser as it was, still wet', was.every((c, i) => near(c, now[i], 30)) && /wet/.test(await state()), said([was, now]));
    check('with its lineart, its tilt and its shape', (await button('Take it off').isVisible()) && (await page.getByRole('slider', { name: 'Tilt' }).getAttribute('aria-valuenow')) === '30');
    await reset();
    check('and comes back after the graphics are reset', near((await colors(places)).at[0], now[0], 30));
    await brush([0.6, 0.5], [0.8, 0.5]);
    await page.waitForTimeout(800);
    check('painting goes on from there', blue(await colorAt(0.7, 0.5)) && (await button('Undo').isEnabled()));
    const damaged = Buffer.from(file.bytes);
    damaged[Math.round(damaged.length / 2)] ^= 1;
    for (const [what, buffer] of [['damaged', damaged], ['cut short', file.bytes.subarray(0, 5000)]]) {
      await openProject({ ...project, buffer });
      check(`a ${what} file is refused, and the painting stays`, /damaged/.test(await state()) && blue(await colorAt(0.7, 0.5)), await state());
    }

    await page.waitForTimeout(12000); // it is kept a few seconds after the last stroke
    await visit(false);
    await page.locator('.last').waitFor({ timeout: 10000 }).catch(() => {});
    check('the last painting is offered on the next visit', (await page.locator('.last').count()) === 1 && cream(await colorAt(0.7, 0.5)));
    await button('Go on painting').click();
    await page.waitForFunction(() => !document.querySelector('.last') && !document.querySelector('.dock').disabled, null, { timeout: 60000 });
    const last = await colors([[0.7, 0.5], [0.25, 0.3], [0.7, 0.9]]);
    check('and opens with all its strokes', blue(last.at[0]) && blue(last.at[1]) && cream(last.at[2]), said(last.at));
    await visit(false);
    await button('Delete it').click();
    await page.waitForTimeout(500);
    await visit(false);
    await page.waitForTimeout(500);
    check('or can be deleted', (await page.locator('.last').count()) === 0);
  },
};

for (const part of parts) {
  consoleErrors = [];
  requestsAfterLoad = [];
  try {
    await visit();
    await checks[part]();
    const origin = new URL(url).origin;
    const own = (r) => r.method === 'GET' && r.url.startsWith(`${origin}/assets/`) && /\.(js|wasm)$/.test(r.url);
    const stray = requestsAfterLoad.filter((r) => !own(r));
    check("nothing was sent over the network after the page loaded, beyond fetching this site's own code", stray.length === 0, stray.map((r) => `${r.method} ${r.url}`).join(', '));
    check('no console errors (CSP included)', consoleErrors.length === 0, consoleErrors.join(' | '));
  } catch (e) {
    check(`the part "${part}" ran to its end`, false, String(e));
  }
}

await browser.close();
const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} of ${results.length} checks failed` : `\nAll ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
