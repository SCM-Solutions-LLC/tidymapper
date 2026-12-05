/* Renders assets/og.png, the 1200x630 card social sites show for a shared
   link, from scripts/og/og.html. The headline is read from index.html's hero
   h1 at render time, so the card says what the page says; run this again
   whenever the hero headline, the palette, the favicon or the 3D capture
   changes:
     node scripts/render-og.mjs
   (CHROMIUM_PATH=/opt/pw-browsers/chromium in the web sandbox; ImageMagick
   for the palette step at the end.) */
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const root = new URL('../', import.meta.url);
const index = readFileSync(new URL('index.html', root), 'utf8');
const h1 = /<div class="hero-copy">\s*<h1>(.+?)<\/h1>/.exec(index);
if (!h1) throw new Error('index.html: no hero h1 found');

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, colorScheme: 'light' });
  await page.goto(new URL('scripts/og/og.html', root).href);
  await page.evaluate((text) => { document.getElementById('headline').textContent = text; }, h1[1].replace(/<[^>]+>/g, ''));
  await page.evaluate(() => document.fonts.ready);
  writeFileSync(new URL('assets/og.png', root), await page.screenshot({ type: 'png' }));
} finally {
  await browser.close();
}

/* A straight capture is about 300KB; tests/images.test.mjs holds the card to
   150KB. A 256-colour palette brings it well under with no visible banding on
   a flat paper ground. Needs ImageMagick (`convert`). */
const out = new URL('assets/og.png', root).pathname;
execFileSync('convert', [out, '-dither', 'None', '-colors', '256', '-define', 'png:compression-level=9', `PNG8:${out}`]);
