// Compares Watercolor's shaders with the Haskell reference model: every recording in contract/watercolor/strokes is
// painted in a browser, and its means over blocks of cells must match those in its result file, which
// `cabal run golden -- write ../contract` writes.
//
//   pnpm -C web compare:watercolor [NAME...]
//
// All the water, damp or paint of a painting may be off by 0.5%, and one block's mean by 6% of the largest: a graphics
// card counts less finely than the model, so the edge of moving water can be a cell ahead or behind. Needs Chromium for
// Playwright. Exit code 0 when all match, 1 when one does not.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const MOST_OFF = 0.06;
const MOST_OFF_IN_ALL = 0.005;
const PLANES = ['water', 'damp', 'K red', 'K green', 'K blue', 'S red', 'S green', 'S blue', 'grain'];
/** Which planes are measured together. */
const KINDS = [[0], [1], [2, 3, 4], [5, 6, 7], [8]];
const folder = join(import.meta.dirname, '../../contract/watercolor/strokes');
const asked = process.argv.slice(2);
const names = readdirSync(folder).filter((n) => n.endsWith('.recording.json')).map((n) => n.replace('.recording.json', '')).filter((n) => !asked.length || asked.includes(n));
const read = (name) => JSON.parse(readFileSync(join(folder, name), 'utf8'));

const server = await createServer({ root: join(import.meta.dirname, '..'), server: { port: 0, hmr: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
let failed = names.length === 0;

/** Paints a recording in the page and gives its block means, in the order of PLANES. */
async function painted(recording, block) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error(String(e)));
  // Any small file of the site will do: the page only needs its address to import the simulation.
  await page.goto(new URL('icons/apple-touch-icon.png', server.resolvedUrls.local[0]).href);
  const means = await page.evaluate(
    async ({ recording: r, block }) => {
      const load = (name) => import(/* @vite-ignore */ `/src/tools/watercolor/sim/${name}.ts`);
      const [{ createSimulation }, { createStage, replay }] = [await load('simulation'), await load('stage')];
      const sim = createSimulation(document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas'));
      if (!sim) throw new Error('The simulation did not start.');
      const [w, h] = r.cells;
      const walls = new Uint8Array(w * h);
      for (const [x0, y0, bw, bh] of r.walls) for (let y = y0; y < y0 + bh; y++) walls.fill(255, y * w + x0, y * w + x0 + bw);
      sim.start(r.cells, r.scale);
      sim.setPaper(r.paper, r.seed, walls);
      const stage = createStage(sim, r);
      stage.setWalls(walls);
      for (const step of replay(stage, r.events, 0, r.steps)) if (step % 20 === 0) sim.wet(); // waits, so that the card's queue stays short
      const [water, carried, settled, body] = (await sim.pack(sim.snapshot())).map((plane) => new Float16Array(plane.buffer));
      const sums = (i) => [water[i], water[i + 1], carried[i] + settled[i], carried[i + 1] + settled[i + 1], carried[i + 2] + settled[i + 2], body[i] + body[i + 2], body[i + 1] + body[i + 3], carried[i + 3] + settled[i + 3], water[i + 2] + water[i + 3]];
      const [across, down] = [Math.ceil(w / block), Math.ceil(h / block)];
      const totals = Array.from({ length: 9 }, () => new Array(across * down).fill(0));
      const counts = new Array(across * down).fill(0);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const b = Math.floor(y / block) * across + Math.floor(x / block);
          counts[b]++;
          sums(4 * (y * w + x)).forEach((v, k) => (totals[k][b] += v));
        }
      return totals.map((t) => t.map((v, b) => v / counts[b]));
    },
    { recording, block },
  );
  await page.close();
  return means;
}

for (const name of names) {
  const { block, planes } = read(`${name}.result.json`);
  const means = await painted(read(`${name}.recording.json`), block);
  // Each sum is measured against the largest of its kind: water, damp, or any color of K, of S.
  const largest = KINDS.flatMap((kind) => kind.map(() => Math.max(1e-3, ...kind.flatMap((k) => planes[k]))));
  const off = planes.map((p, k) => Math.max(...p.map((v, b) => Math.abs(v - means[k][b]))) / largest[k]);
  const sum = (values) => values.reduce((a, b) => a + b, 0);
  // Measured against the kind's largest sum, so that a color that is nearly missing does not count as much.
  const sums = planes.map(sum);
  const all = KINDS.flatMap((kind) => kind.map((k) => Math.abs(sum(means[k]) - sums[k]) / Math.max(1e-3, ...kind.map((i) => sums[i]))));
  const ok = off.every((v) => v <= MOST_OFF) && all.every((v) => v <= MOST_OFF_IN_ALL);
  failed ||= !ok;
  const worst = off.indexOf(Math.max(...off));
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${PLANES[worst]} off by ${(100 * off[worst]).toFixed(2)}% in one block, all by ${(100 * Math.max(...all)).toFixed(2)}%)`);
}
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
