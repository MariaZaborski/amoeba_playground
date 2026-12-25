// Draws the pictures the tools open with, from character.mjs into src/core/demo.
//
//   node web/demo-art/build.mjs
//
// Needs Chromium for Playwright, like the smoke scripts. The PNGs are committed; run it after changing a drawing.
import { chromium } from 'playwright';
import { character, poster, punch, svg, swaying } from './character.mjs';

const out = new URL('../src/core/demo/', import.meta.url).pathname;
const standing = { x: 80, y: 30, width: 640, height: 1410 };
const portrait = (options) => svg(character(options), standing, 0.85);
const pictures = {
  'tachie.png': portrait({}),
  'tachie-eyes-half.png': portrait({ eyes: 'half' }),
  'tachie-eyes-closed.png': portrait({ eyes: 'closed' }),
  'tachie-mouth-half.png': portrait({ mouth: 'half' }),
  'tachie-mouth-open.png': portrait({ mouth: 'open' }),
  'tachie-sway.png': svg(swaying, standing, 0.85),
  'impact.png': svg(punch, { width: 1280, height: 720 }),
  'riso.png': svg(poster, { width: 1200, height: 1600 }),
};

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, source] of Object.entries(pictures)) {
  await page.setContent(`<body style="margin:0;background:transparent">${source}</body>`);
  await page.locator('svg').screenshot({ path: `${out}${name}`, omitBackground: true });
}
await browser.close();
