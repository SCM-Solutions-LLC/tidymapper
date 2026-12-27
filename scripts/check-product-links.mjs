/* Availability check for the product catalog's retailer pages.

   Runs weekly from .github/workflows/product-availability.yml and by hand with
   `npm run check:links`. It also runs on every deploy (pages.yml) with
   continue-on-error, because retailer sites bot-block datacenter IPs and a
   blocked page must not stop a deploy; the scheduled run is the signal, and a
   failed scheduled run emails the repository owner.

   The old version counted anything but a 404 or 410 as alive, so a product
   Amazon listed as "Currently unavailable" passed as "ok 200" on the day the
   owner found it unbuyable in a plan. Now the page body is read too
   (scripts/product-availability.mjs). An "unavailable" verdict is a prompt to
   look, not a fact: a person confirms and flips `available` in
   data/catalog.json, and sets `checked` to the date.

   --report=path   also write every verdict as JSON (the workflow uploads it)
   --previous=path last run's report; a product fails only when both runs
                   flag it (product-availability.mjs summarize says why) */
import { appendFileSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { walmartId } from './retailer-offers.mjs';
import { walmartOffers } from './walmart-stock.mjs';
import { classifyAvailability, retailerHost, summarize } from './product-availability.mjs';

const reportPath = (process.argv.find(a => a.startsWith('--report=')) || '').slice('--report='.length) || null;
const previousPath = (process.argv.find(a => a.startsWith('--previous=')) || '').slice('--previous='.length) || null;
let previouslyFlagged = null;
if (previousPath && existsSync(previousPath)) {
  try {
    const prev = JSON.parse(readFileSync(previousPath, 'utf8'));
    // Reports from before `flagged` existed listed the same ids as `failing`.
    previouslyFlagged = Array.isArray(prev.flagged) ? prev.flagged : (Array.isArray(prev.failing) ? prev.failing : null);
  } catch (_) { previouslyFlagged = null; }
}
console.log(previouslyFlagged ? `comparing with last run (${previouslyFlagged.length} flagged then)` : 'no previous report: every flag fails this run');
const catalog = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'));

/* An honest bot name. The retailers bot-block datacenter IPs, and a browser
   string would get past some of that; it would also be a scraper posing as a
   person on the sites whose affiliate terms the owner is applying under. A
   blocked page is reported as unknown, which costs nothing but a look. */
const UA = 'TidyMapper-availability-check/1 (+https://tidymapper.com/)';

// Amazon buy boxes and Walmart product records can follow large scripts.
// Bound the number of bytes retained, including the last streamed chunk.
async function readCapped(res, limit) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  while (size < limit) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = value.subarray(0, limit - size);
    chunks.push(chunk);
    size += chunk.byteLength;
  }
  reader.cancel().catch(() => {});
  return new TextDecoder().decode(Buffer.concat(chunks));
}

// A batch with a discontinued ID can fail as a whole. Keep the catalog's
// retired links separate so they cannot spoil the active item checks.
const offers = new Map();
let walmartCount = 0;
for (const retired of [false, true]) {
  const ids = catalog.products.filter(p => (p.available === false) === retired)
    .map(p => walmartId(p.url)).filter(Boolean);
  if (!ids.length) continue;
  walmartCount += ids.length;
  try {
    for (const [id, offer] of await walmartOffers(ids)) offers.set(id, offer);
  } catch {
    console.warn('NOTE  Walmart API lookup failed for a batch. Checking its public pages only.');
  }
}
if (walmartCount) console.log(`Walmart API confirmed ${offers.size} of ${walmartCount} items. Checking public pages for all links.`);

const results = [];
for (const p of catalog.products) {
  if (!p.url) continue;
  let status = 0, body = '', error = null, finalUrl = '', contentType = '';
  try {
    // GET, not HEAD: several retailers 405 on HEAD, and the body is the point.
    const res = await fetch(p.url, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(20_000),
    });
    status = res.status;
    finalUrl = res.url || '';
    contentType = res.headers.get('content-type') || '';
    const detailed = ['amazon.com', 'walmart.com'].includes(retailerHost(p.url));
    if (status < 400) body = await readCapped(res, detailed ? 4_000_000 : 1_000_000);
    else await res.body?.cancel().catch(() => {});
  } catch (e) {
    error = e.name || 'Error';
  }
  const verdict = classifyAvailability({ status, body, url: p.url, finalUrl, contentType, error }, offers);
  results.push({
    id: p.id, retailer: p.retailer, url: p.url, finalUrl: finalUrl.split(/[?#]/)[0] || null, status,
    source: verdict.source || 'page',
    verdict: verdict.state, reason: verdict.reason,
    catalogSays: p.available === false ? 'unavailable' : 'available',
    catalogChecked: p.checked || null,
  });
  console.log(`${verdict.state.padEnd(11)} ${String(status || '---').padEnd(3)} ${p.id}${verdict.reason ? `  (${verdict.reason})` : ''}`);
}

const { counts, flagged, failing, firstSeen, backInStock, unverified } = summarize(results, previouslyFlagged);
console.log(`\n${results.length} products checked: ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')}`);
for (const r of failing) console.log(`FAIL  ${r.id} is ${r.verdict} but the catalog says available: ${r.url}${r.reason ? ` (${r.reason})` : ''}`);
for (const r of firstSeen) console.log(`NOTE  ${r.id} is ${r.verdict} for the first run; it fails the run if next week says the same: ${r.url}${r.reason ? ` (${r.reason})` : ''}`);
for (const r of backInStock) console.log(`NOTE  ${r.id} loads fine now but the catalog says unavailable: worth a look`);
for (const r of unverified) console.log(`REVIEW  ${r.id} ${r.verdict} (last manual check ${r.catalogChecked || 'unknown'}, ${r.catalogSays}): ${r.url}`);

if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    '## Product availability',
    `${results.length} links checked · ${flagged.length} flagged · ${failing.length} failing · ${unverified.length} unverified`,
    '',
    'Unverified listings need a manual check. The catalog date and status reflect the last human review.',
    '',
    '| Product | Current result | Last manual check | Catalog |',
    '| --- | --- | --- | --- |',
  ];
  for (const r of [...flagged, ...unverified, ...backInStock]) {
    lines.push(`| [${r.id}](${r.url}) | ${r.verdict} | ${r.catalogChecked || 'unknown'} | ${r.catalogSays} |`);
  }
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
}

if (reportPath) {
  writeFileSync(reportPath, JSON.stringify({ checkedAt: new Date().toISOString(), counts, flagged: flagged.map(r => r.id), failing: failing.map(r => r.id), unverified: unverified.map(r => r.id), results }, null, 2));
  console.log(`report written to ${reportPath}`);
}
process.exit(failing.length ? 1 : 0);
