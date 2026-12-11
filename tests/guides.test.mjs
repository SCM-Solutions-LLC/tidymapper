import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AREAS } from '../js/wizard-data.js';

/* The organizing guides are the pages search engines land people on. They are
   plain documents on purpose: no app JavaScript, one small stylesheet, and a
   link that opens the planner on the space the guide is about. */

const GUIDES = [
  'pantry-organization', 'closet-organization', 'garage-organization',
  'fridge-organization', 'under-sink-organization', 'linen-closet-organization',
];
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const SPACES = new Set(Object.values(AREAS).flat().map((a) => a.id));

test('every guide has a title and description that fit a search result, and its own canonical', () => {
  const titles = new Set();
  for (const g of [...GUIDES, 'guides']) {
    const src = read(`${g}.html`);
    const title = /<title>([^<]+)<\/title>/.exec(src)[1];
    const desc = /<meta name="description" content="([^"]+)"/.exec(src)[1];
    assert.ok(title.length <= 60, `${g}: title is ${title.length} characters`);
    assert.ok(desc.length >= 110 && desc.length <= 165, `${g}: description is ${desc.length} characters`);
    assert.ok(src.includes(`<link rel="canonical" href="https://tidymapper.com/${g}.html" />`), `${g}: canonical is not its own address`);
    assert.equal((src.match(/<h1[ >]/g) || []).length, 1, `${g}: not exactly one h1`);
    titles.add(title);
  }
  assert.equal(titles.size, GUIDES.length + 1, 'two guides share a title');
});

test('every guide is in the sitemap and linked from the hub, and the landing page links the hub', () => {
  const sitemap = read('sitemap.xml');
  const hub = read('guides.html');
  assert.ok(sitemap.includes('https://tidymapper.com/guides.html'), 'the hub is not in the sitemap');
  for (const g of GUIDES) {
    assert.ok(sitemap.includes(`https://tidymapper.com/${g}.html`), `${g} is not in the sitemap`);
    assert.ok(hub.includes(`href="${g}.html"`), `the hub does not link ${g}`);
  }
  assert.ok(read('index.html').includes('href="guides.html"'), 'nothing on the landing page links the guides');
});

test('a guide loads no app JavaScript and no stylesheet outside the inlined block', () => {
  for (const g of [...GUIDES, 'guides']) {
    const src = read(`${g}.html`);
    const scripts = [...src.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1].trim());
    assert.deepEqual(scripts, ['type="application/ld+json"', 'src="js/year.js" defer'], `${g}: unexpected script`);
    const afterCritical = src.split('<!-- critical-css:end -->')[1];
    assert.ok(!/rel="stylesheet"/.test(afterCritical), `${g}: a render-blocking stylesheet sits outside the inlined block`);
    JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(src)[1]);
  }
});

test("a guide's button opens the planner on a space the planner has", () => {
  for (const g of GUIDES) {
    const links = [...read(`${g}.html`).matchAll(/href="\.\/\?plan=([a-z]+)&amp;ref=(guide-[a-z]+)"/g)];
    assert.equal(links.length, 2, `${g}: expected a button at the top and at the end`);
    for (const [, space] of links) assert.ok(SPACES.has(space), `${g}: the planner has no "${space}" space`);
  }
});
