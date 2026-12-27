import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const PAGES = ['index', '404', 'privacy', 'terms', 'security', 'cookies', 'accessibility'];

/* Every page's theme-color drives the browser chrome color on mobile — a
   different value per page turned the address bar a different shade as
   visitors moved through the site, which is a bug, not a design. */
test('every page uses the same theme-color', () => {
  const values = new Set();
  for (const p of PAGES) {
    const src = readFileSync(new URL(`../${p}.html`, import.meta.url), 'utf8');
    const match = /<meta name="theme-color" content="([^"]+)"/.exec(src);
    assert.ok(match, `${p}.html has no theme-color meta`);
    values.add(match[1]);
  }
  assert.equal(values.size, 1, `theme-color varies across pages: ${[...values].join(', ')}`);

  /* And it is the accent: --spot in sRGB, the same copied hex the favicon
     carries (tests/design.test.mjs pins that one to the token). It sat a
     shade off, on #b5522f, until 2026-10-25, and was terracotta until
     2026-11-24. */
  const favicon = readFileSync(new URL('../assets/favicon.svg', import.meta.url), 'utf8');
  const fill = /<rect width="24" height="24"[^>]* fill="(#[0-9a-f]{6})"/i.exec(favicon)[1];
  assert.equal([...values][0].toLowerCase(), fill.toLowerCase(), 'theme-color is not --spot');
});

/* Both light and dark are supported by the design tokens (see css/tokens.css
   for the @media (prefers-color-scheme: dark) block). Declaring color-scheme
   lets the browser render its own UA widgets (form controls, scrollbars)
   with the matching palette rather than defaulting to light. */
test('every page declares color-scheme so browser UA widgets follow the theme', () => {
  for (const p of PAGES) {
    const src = readFileSync(new URL(`../${p}.html`, import.meta.url), 'utf8');
    assert.match(src, /<meta name="color-scheme" content="light dark"/,
      `${p}.html has no color-scheme meta`);
  }
});

/* The hero image on the landing page was declared 522x700 in the HTML but
   the actual file is 1100x858 (its `file` output; verified). A wrong intrinsic
   ratio causes the browser to reserve the wrong amount of space during load,
   producing a layout shift when the real image lands. */
test('the landing page hero image reports its actual aspect ratio', () => {
  const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const tag = /<img[^>]*data-img="product-hero-3d"[^>]*>/.exec(src);
  assert.ok(tag, 'the hero image is not in index.html');
  const width = /width="(\d+)"/.exec(tag[0])?.[1];
  const height = /height="(\d+)"/.exec(tag[0])?.[1];
  assert.ok(width && height, 'the hero image has no width/height attributes');
  const ratio = Number(width) / Number(height);
  // Actual asset is 1100x858 → 1.282; allow a tiny rounding margin.
  assert.ok(Math.abs(ratio - 1100 / 858) < 0.02,
    `hero image aspect ratio ${ratio.toFixed(3)} does not match the file's 1.282`);
});

test('robots.txt exists and points at the sitemap', () => {
  const src = readFileSync(new URL('../robots.txt', import.meta.url), 'utf8');
  assert.match(src, /^User-agent: \*/m);
  assert.match(src, /Sitemap: https:\/\/tidymapper\.com\/sitemap\.xml/);
});

test('sitemap.xml lists the public pages', () => {
  const src = readFileSync(new URL('../sitemap.xml', import.meta.url), 'utf8');
  assert.match(src, /<\?xml/);
  assert.match(src, /https:\/\/tidymapper\.com\/(<|\/)/,
    'the sitemap does not list the landing page');
  for (const p of ['privacy', 'terms', 'security', 'cookies', 'accessibility']) {
    assert.match(src, new RegExp(`${p}\\.html`), `sitemap is missing ${p}.html`);
  }
});

/* Search results cut a title at about 60 characters, and the old one was 72:
   "...the space that keeps getting away from you" lost its point at the cut.
   The share cards say the same thing, so the three cannot drift apart. */
test('the landing title fits a search result and the share cards repeat it', () => {
  const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const title = /<title>([^<]+)<\/title>/.exec(src)[1];
  assert.ok(title.length <= 60, `the title is ${title.length} characters: "${title}"`);
  assert.match(title, /^TidyMapper/);
  assert.equal(/<meta property="og:title" content="([^"]+)"/.exec(src)[1], title);
  assert.equal(/<meta name="twitter:title" content="([^"]+)"/.exec(src)[1], title);
});

/* Structured data says what the page is. Each value is a claim made
   somewhere else on the site, so it is checked against that place rather
   than retyped: the canonical URL, the meta description, the publisher the
   legal pages name, and "free" while terms.html says so. */
test('the landing page describes itself in JSON-LD that matches the page', () => {
  const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const blocks = [...src.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.equal(blocks.length, 2, 'expected the app block and the site-name block');
  const all = blocks.map(b => JSON.parse(b[1]));
  const ld = all.find(b => b['@type'] === 'WebApplication');
  assert.ok(ld, 'no WebApplication block');
  assert.equal(ld['@context'], 'https://schema.org');
  assert.equal(ld['@type'], 'WebApplication');
  assert.equal(ld.name, 'TidyMapper');
  assert.equal(ld.url, /<link rel="canonical" href="([^"]+)"/.exec(src)[1]);
  assert.equal(ld.description, /<meta name="description" content="([^"]+)"/.exec(src)[1]);
  assert.equal(ld.image, /<meta property="og:image" content="([^"]+)"/.exec(src)[1]);
  const terms = readFileSync(new URL('../terms.html', import.meta.url), 'utf8');
  assert.ok(terms.includes(ld.publisher.name), `terms.html never names "${ld.publisher.name}"`);
  if (ld.isAccessibleForFree || (ld.offers && ld.offers.price === '0')) {
    assert.match(terms, /TidyMapper is free/, 'the JSON-LD says free; terms.html no longer does');
  }
  assert.equal(ld.aggregateRating, undefined, 'there are no ratings to report');
});

/* Google reads the site name from a WebSite block on the home page. The
   two-word spelling is listed because a search for "tidymapper" was being
   corrected to another brand while "tidy mapper" found the site. */
test('the landing page names the site, with the two-word spelling as an alternate', () => {
  const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const site = [...src.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(b => JSON.parse(b[1])).find(b => b['@type'] === 'WebSite');
  assert.ok(site, 'no WebSite block');
  assert.equal(site.name, /<meta property="og:site_name" content="([^"]+)"/.exec(src)[1]);
  assert.equal(site.url, /<link rel="canonical" href="([^"]+)"/.exec(src)[1]);
  assert.ok(site.alternateName.includes('Tidy Mapper'));
});

/* PNG width, height and colour type from the IHDR chunk, which always comes
   first after the 8-byte signature. */
function pngHeader(path) {
  const png = readFileSync(new URL(`../${path}`, import.meta.url));
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20), colorType: png[25] };
}

/* Search results cut a description at about 160 characters. The share card
   image is described for people who cannot see it, and both cards describe it
   the same way; the size the page declares is the size of the file, because
   a scraper that trusts a wrong size crops or skips the card. */
test('the landing description fits a result and the share image is described and sized truthfully', () => {
  const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const desc = /<meta name="description" content="([^"]+)"/.exec(src)[1];
  assert.ok(desc.length <= 160, `the description is ${desc.length} characters`);

  const ogAlt = /<meta property="og:image:alt" content="([^"]+)"/.exec(src)?.[1];
  const twAlt = /<meta name="twitter:image:alt" content="([^"]+)"/.exec(src)?.[1];
  assert.ok(ogAlt && ogAlt.length >= 20, 'the share image has no og:image:alt');
  assert.equal(twAlt, ogAlt, 'the two share cards describe the image differently');

  const { width, height } = pngHeader('assets/og.png');
  assert.deepEqual([width, height], [1200, 630], 'og.png is not 1200x630');
  assert.equal(/<meta property="og:image:width" content="(\d+)"/.exec(src)[1], String(width));
  assert.equal(/<meta property="og:image:height" content="(\d+)"/.exec(src)[1], String(height));
});

/* The share card says what the hero says: scripts/render-og.mjs reads the
   hero h1 when it draws assets/og.png. The capture cannot be read back here,
   so this pins the source the script needs to find, and the alt text that
   repeats the headline, to the h1 itself. A changed headline fails here until
   someone re-renders the card and updates its alt. */
test('the share card alt repeats the hero headline the card was drawn from', () => {
  const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const h1 = /<div class="hero-copy">\s*<h1>(.+?)<\/h1>/.exec(src)?.[1]?.replace(/<[^>]+>/g, '');
  assert.ok(h1, 'render-og.mjs can no longer find the hero h1');
  const ogAlt = /<meta property="og:image:alt" content="([^"]+)"/.exec(src)[1];
  assert.ok(ogAlt.includes(h1), `og:image:alt does not repeat the hero headline "${h1}"`);
});

/* Safari before 26 draws no SVG favicon and shows a blank tab, and search
   results want a bitmap in multiples of 48px. Every page lists a 48px PNG
   ahead of the SVG, so browsers that can draw the SVG still take the SVG. */
test('every page offers a PNG favicon ahead of the SVG one', () => {
  for (const p of PAGES) {
    const src = readFileSync(new URL(`../${p}.html`, import.meta.url), 'utf8');
    const dir = p === '404' ? '/assets' : 'assets';
    const png = src.indexOf(`<link rel="icon" href="${dir}/favicon-48.png" sizes="48x48" type="image/png" />`);
    const svg = src.indexOf(`<link rel="icon" href="${dir}/favicon.svg" />`);
    assert.ok(png !== -1, `${p}.html has no PNG favicon`);
    assert.ok(svg > png, `${p}.html lists the PNG favicon after the SVG`);
  }
  const { width, height, colorType } = pngHeader('assets/favicon-48.png');
  assert.deepEqual([width, height], [48, 48], 'favicon-48.png is not 48x48');
  assert.equal(colorType, 6, 'favicon-48.png has no alpha, so its rounded corners show a square');
});

/* The sign-in dialog's title sat at h3 with no h2 above it anywhere in the
   dialog or before it in the page, a skipped level for anyone navigating by
   heading. A dialog is its own section: its title is an h2. */
test('the sign-in dialog title does not skip a heading level', () => {
  const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(src, /<h2 class="auth-title" id="auth-title">/);
});
