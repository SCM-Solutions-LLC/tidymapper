import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

/* Whole-site checks that no single feature owns.

   A static site rots in ways no feature test sees: a link to a file somebody
   renamed, a copyright year frozen at the year it was typed, a missing 404 so
   every mistyped URL lands on GitHub's default page with no way back. None of
   those break a test that exercises the wizard, and all of them are visible to
   the first person who hits them.

   tests/legal-pages.test.mjs pins the five legal documents as a set. This file
   is the layer above: every page on the site, including index and 404. */

const root = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');

/* Discovered rather than listed, so a page added later is covered without
   anyone remembering to add it here. */
const PAGES = readdirSync(new URL(root)).filter((f) => f.endsWith('.html')).sort();

test('the site is the set of pages we think it is', () => {
  assert.deepEqual(PAGES, [
    '404.html', 'accessibility.html', 'affiliate-disclosure.html', 'closet-organization.html',
    'cookies.html', 'fridge-organization.html', 'garage-organization.html', 'guides.html',
    'index.html', 'linen-closet-organization.html', 'pantry-organization.html',
    'privacy.html', 'security.html', 'terms.html', 'under-sink-organization.html',
  ]);
});

/* ---------- every link points at something ---------- */

/* href values that are not files: fragments, mail, and off-site links. The
   off-site ones are not fetched here — a unit test that reaches the network is
   a unit test that fails when the network does. */
const isExternal = (h) => /^(https?:|mailto:|tel:|data:)/.test(h);

test('every internal link and asset reference resolves to a file that exists', () => {
  for (const page of PAGES) {
    const src = read(page);
    const refs = new Set();
    for (const m of src.matchAll(/(?:href|src)="([^"]+)"/g)) refs.add(m[1]);

    for (const ref of refs) {
      if (isExternal(ref) || ref === '#' || ref.startsWith('#')) continue;
      const [path, fragment] = ref.replace(/^\//, '').split('#');
      assert.ok(
        existsSync(new URL(path, root)),
        `${page}: links to ${path}, which does not exist`,
      );
      /* A link into another page's anchor is just as broken as a link to a
         missing page, and it fails silently — the browser lands at the top of
         the page and the reader never learns they missed the section. */
      if (fragment) {
        assert.match(
          read(path),
          new RegExp(`id="${fragment}"`),
          `${page}: links to ${path}#${fragment}, and that page has no such id`,
        );
      }
    }
  }
});

test('every in-page anchor has a target on the same page', () => {
  for (const page of PAGES) {
    const src = read(page);
    for (const m of src.matchAll(/href="#([^"]+)"/g)) {
      assert.match(src, new RegExp(`id="${m[1]}"`), `${page}: #${m[1]} goes nowhere`);
    }
  }
});

/* ---------- the copyright year does not go stale ---------- */

test('no page carries a hard-coded copyright year', () => {
  for (const page of PAGES) {
    const src = read(page);
    if (!src.includes('&copy;')) continue;
    assert.match(
      src,
      /&copy; <span data-year>\d{4}<\/span>/,
      `${page}: copyright year is not in a data-year slot, so it freezes`,
    );
    /* The slot is only useful if something fills it. */
    assert.match(src, /<script src="\/?js\/year\.js"/, `${page}: has a year slot but never loads js/year.js`);
  }
});

test('the year script rewrites every slot from the clock', async () => {
  const src = read('js/year.js');
  const slots = [{ textContent: '2019' }, { textContent: '2020' }];
  const document = { querySelectorAll: (sel) => (sel === '[data-year]' ? slots : []) };
  new Function('document', src)(document);
  const now = String(new Date().getFullYear());
  assert.deepEqual(slots.map((s) => s.textContent), [now, now]);
});

/* ---------- the home-screen icon ---------- */

test('every page names a home-screen icon iOS can use, drawn from the favicon', () => {
  /* Without the link iOS asks the domain root for /apple-touch-icon.png, and
     the root was not this site while it lived under /tidymaps/, so a
     home-screen shortcut got a screenshot of the page. scripts/render-touch-icon.mjs
     makes the PNG from the favicon. */
  for (const page of PAGES) {
    assert.ok(
      read(page).includes(`<link rel="apple-touch-icon" href="${page === '404.html' ? '/' : ''}assets/apple-touch-icon.png" />`),
      `${page}: no apple-touch-icon`,
    );
  }

  const png = readFileSync(new URL('assets/apple-touch-icon.png', root));
  const chunks = [];
  for (let o = 8; o < png.length; o += 12 + png.readUInt32BE(o)) {
    chunks.push({ type: png.toString('ascii', o + 4, o + 8), data: png.subarray(o + 8, o + 8 + png.readUInt32BE(o)) });
  }
  const ihdr = chunks[0].data;
  assert.deepEqual([ihdr.readUInt32BE(0), ihdr.readUInt32BE(4)], [180, 180], 'not 180x180');
  // iOS paints a transparent pixel black: color type 2 is RGB with no alpha.
  assert.equal(ihdr[9], 2, 'the icon has an alpha channel or a palette');
  assert.ok(!chunks.some((c) => c.type === 'tRNS'), 'the icon declares a transparent color');

  /* The background is still the favicon's fill. The first pixel of the first
     row reads the same under every PNG filter (all its neighbors are zero), so
     it is the raw bytes after the row's filter byte. */
  const raw = inflateSync(Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data)));
  const fill = /<rect width="24" height="24"[^>]* fill="(#[0-9a-f]{6})"/i.exec(read('assets/favicon.svg'))[1];
  assert.equal(
    `#${raw.subarray(1, 4).toString('hex')}`, fill.toLowerCase(),
    'the touch icon no longer matches the favicon: run node scripts/render-touch-icon.mjs',
  );
});

/* ---------- the 404 ---------- */

test('the 404 page is a complete page that leads somewhere', () => {
  const src = read('404.html');
  assert.match(src, /^<!doctype html>/i, 'no doctype');
  assert.match(src, /<html lang="en">/, 'no lang on <html>');
  assert.match(src, /<title>[^<]+<\/title>/, 'no title');
  assert.match(src, /<meta name="description" content="[^"]{40,}"/, 'no useful meta description');
  assert.match(src, /<link rel="icon" href="\/assets\/favicon\.svg" \/>/, 'no favicon');

  /* A miss must not be indexed, and it must not claim to be a page: no
     canonical, because the URL that produced it is not one. */
  assert.match(src, /<meta name="robots" content="noindex/, '404 does not tell crawlers to skip it');
  assert.ok(!src.includes('rel="canonical"'), '404 declares a canonical URL');

  /* The point of a custom 404 is the way out. */
  assert.ok(src.includes('href="/index.html"'), '404 has no link home');
  for (const page of ['privacy.html', 'terms.html', 'security.html', 'cookies.html', 'accessibility.html', 'affiliate-disclosure.html']) {
    assert.ok(src.includes(`href="/${page}"`), `404 does not link to ${page}`);
  }
  assert.ok(src.includes('mailto:contact@tidymapper.com'), '404 gives no way to report the bad link');
});

/* ---------- titles and descriptions, on every page ---------- */

test('every page has a distinct title and its own description', () => {
  const titles = new Map();
  const descriptions = new Map();
  for (const page of PAGES) {
    const src = read(page);
    const title = src.match(/<title>([^<]+)<\/title>/);
    assert.ok(title, `${page}: no title`);
    assert.ok(title[1].trim().length >= 10, `${page}: title is too short to say anything`);
    assert.ok(!titles.has(title[1]), `${page}: shares its title with ${titles.get(title[1])}`);
    titles.set(title[1], page);

    const desc = src.match(/<meta name="description" content="([^"]+)"/);
    assert.ok(desc, `${page}: no meta description`);
    const length = desc[1].length;
    assert.ok(length >= 50 && length <= 300, `${page}: description is ${length} characters`);
    assert.ok(!descriptions.has(desc[1]), `${page}: shares its description with ${descriptions.get(desc[1])}`);
    descriptions.set(desc[1], page);
  }
});

/* ---------- a skip link and a main landmark on every page ----------

   The accessibility statement listed "no skip-to-content link" under where
   the site falls short. Every page opens with one now, and it lands focus on
   a main landmark that can take it. */

test('every page opens with a skip link that lands on its main landmark', () => {
  for (const page of PAGES) {
    const src = read(page);
    const body = src.slice(src.indexOf('<body'));
    const first = /<body[^>]*>\s*<([a-z]+)([^>]*)>/.exec(body);
    assert.ok(first && first[1] === 'a' && first[2].includes('class="skip-link"'),
      `${page}: the skip link is not the first thing in the body`);
    assert.ok(first[2].includes('href="#main"'), `${page}: the skip link does not point at #main`);
    assert.match(body, /<main[^>]*\bid="main"[^>]*\btabindex="-1"/, `${page}: main is not a focusable #main landmark`);
  }
});

test('the accessibility statement does not disclaim a skip link the site has', () => {
  if (!read('index.html').includes('class="skip-link"')) return;
  assert.ok(!/no skip-to-content link/i.test(read('accessibility.html')),
    'accessibility.html still says there is no skip link');
});

/* ---------- one h1 per screen ----------

   A screen is a page to a screen reader, and every one but the landing page
   titled itself with an h2, so the wizard, the report and the 3D view had no
   level-one heading (axe: page-has-heading-one). */

test('every screen of the app titles itself with an h1', () => {
  const html = read('index.html');
  const screens = html.split(/(?=<section class="screen[^"]*" id="screen-)/).slice(1);
  assert.ok(screens.length >= 20, `found only ${screens.length} screens`);
  for (const s of screens) {
    const id = /id="(screen-[a-z0-9]+)"/.exec(s)[1];
    const own = s.slice(0, s.indexOf('</section>'));
    assert.ok(/<h1[ >]/.test(own), `${id} has no h1`);
  }
});

/* ---------- the brand link goes somewhere ---------- */
test('no link on the app page points at "#"', () => {
  /* The running head's brand was href="#": a link to nowhere that scrolled to
     the top and read as a broken link to a screen reader. It goes home. */
  const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
  assert.equal((html.match(/href="#"/g) || []).length, 0, 'a link points at "#"');
  assert.match(html, /<a class="brand" href="index\.html"/, 'the brand link does not go home');
  // The dashboard's "Sign out" was the other one: an action, so a button.
  assert.match(html, /<button type="button" class="byline-btn" onclick="dashSignOut\(\)">Sign out<\/button>/, 'Sign out is not a button');
});

/* ---------- a class name is not shared with a dead rule ---------- */
test('the landing gallery\'s .space-group is not boxed by the retired grouped picker', () => {
  /* The wizard once had a collapsible "grouped space picker" (.space-group,
     .sg-head, .sg-body); its rules outlived it, and the landing gallery, which
     reuses the class name, inherited a bordered box that drew empty ruled
     cells beside a two-card room. */
  const css = read('css/components.css');
  assert.ok(!/\.sg-head|\.sg-body|#space-opts/.test(css), 'the retired picker\'s rules are back');
  assert.ok(!/^\.space-group\{[^}]*border/m.test(css), '.space-group is boxed again');
});
