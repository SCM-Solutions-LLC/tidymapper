/* Reads a retailer page and says whether the product on it can still be
   bought. Pure: no fetch, no filesystem, so the node test suite can pin the
   wording. check-product-links.mjs does the fetching.

   Verdicts:
   - ok           positive offer evidence (other stores use absence of warnings)
   - unknown      missing, ambiguous or mismatched product evidence
   - unavailable  the page loaded and says so ("Currently unavailable", "Sold out")
   - dead         404 or 410, or a retailer's own "we couldn't find that page"
   - moved        the request ended on another retailer's host (or none), so
                  whatever loaded is not the listing the catalog links to
   - blocked      a bot wall, a 403/429/503, an empty or non-HTML body: the
                  page could not be read, which is not the same as the product
                  being fine
   - error        the request itself failed (timeout, DNS, reset)

   Page scraping is a best effort. A retailer can reword a button, and a
   "Sold out" badge on a recommendation carousel can land on a page whose own
   product is fine. So an `unavailable` here is a prompt to look, not a fact:
   the catalog's own `available` flag is what the site trusts, and a person
   sets it. */

import { retailerOffer, walmartId } from './retailer-offers.mjs';

const PHRASES = {
  'amazon.com': {},
  'walmart.com': {},
  'target.com': {
    blocked: ['access denied'],
    unavailable: ['sold out', 'this item is not available', 'out of stock online'],
  },
  'containerstore.com': {
    unavailable: ['out of stock', 'sold out', 'no longer available'],
  },
  'ikea.com': {
    unavailable: ['this product is not available for purchase', 'out of stock', 'not available for delivery'],
  },
};

/* A retailer's own short links resolve to its full site; a redirect from one
   to the other is not a move. The catalog itself should carry the full
   product URL (js/catalog.js says so), so this is a guard, not a feature. */
const SHORT_HOSTS = { 'amzn.to': 'amazon.com', 'a.co': 'amazon.com' };

export function retailerHost(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (SHORT_HOSTS[host]) return SHORT_HOSTS[host];
    return Object.keys(PHRASES).find(h => host === h || host.endsWith('.' + h)) || host.replace(/^www\./, '');
  } catch (_) {
    return '';
  }
}

function classifyPage({ status = 0, body = '', url = '', finalUrl = '', contentType = '', error = null }) {
  if (error) return { state: 'error', reason: String(error) };
  // Redirects are followed, so the page in hand may not be the retailer's at
  // all; its wording would then be judged by the wrong phrase table, and a
  // search page or a parked domain would read "ok". Judged before the status:
  // a parked host answers a bot with 403 as often as 200, and either way the
  // plan is sending people somewhere else.
  if (finalUrl && retailerHost(finalUrl) !== retailerHost(url)) {
    return { state: 'moved', reason: `redirected to ${retailerHost(finalUrl) || 'an unknown host'}` };
  }
  if (status === 404 || status === 410) return { state: 'dead', reason: `http ${status}` };
  if (status === 403 || status === 429 || status === 503 || status === 0) return { state: 'blocked', reason: `http ${status}` };
  if (status >= 400) return { state: 'error', reason: `http ${status}` };
  if (contentType && !/html|xml/i.test(contentType)) return { state: 'blocked', reason: `not a page (${contentType.split(';')[0].trim()})` };
  const text = String(body || '').toLowerCase();
  if (!text.trim()) return { state: 'blocked', reason: 'empty body' };
  const host = retailerHost(url);
  if (host === 'amazon.com' || host === 'walmart.com') return retailerOffer(host, body, url, finalUrl);
  const rules = PHRASES[host] || {};
  const hit = (list) => (list || []).find(phrase => text.includes(phrase));
  let phrase = hit(rules.blocked);
  if (phrase) return { state: 'blocked', reason: `page says "${phrase}"` };
  phrase = hit(rules.dead);
  if (phrase) return { state: 'dead', reason: `page says "${phrase}"` };
  phrase = hit(rules.unavailable);
  if (phrase) return { state: 'unavailable', reason: `page says "${phrase}"` };
  return { state: 'ok', reason: null };
}

// An authoritative stock response can settle an unreadable Walmart page.
// It cannot fix a broken link or resolve a disagreement between offers.
export function classifyAvailability(page = {}, offers = new Map()) {
  const verdict = classifyPage(page);
  const id = walmartId(page.url);
  const api = id && offers.get(id);
  if (!api || verdict.state === 'dead' || verdict.state === 'moved') return verdict;
  if (verdict.state === 'unknown' && !verdict.missingOffer) return verdict;
  const landed = walmartId(page.finalUrl);
  if (landed && landed !== id) return verdict;
  if ((verdict.state === 'ok' || verdict.state === 'unavailable') && verdict.state !== api.state)
    return { state: 'unknown', reason: 'Walmart API and page disagree' };
  return { ...api, source: 'walmart-api' };
}

/* The run fails only on products the catalog still calls available: a product
   already marked unavailable is known, and a blocked page is unknown rather
   than bad. A link that no longer lands on the retailer is a failure too: the
   plan would be sending someone somewhere else. */
const FAILING = new Set(['dead', 'unavailable', 'moved']);
/* `previouslyFlagged`, when last week's report could be read, is the ids it
   flagged. Six weekly runs (10-13 to 11-17) failed every time: the IKEA pages
   said the same thing each week, but Amazon's "Currently unavailable" landed
   on a different handful of products each run, served to a datacenter IP, so
   the email meant nothing and stopped being read. A product now fails the run
   only when two runs in a row flag it; one flag alone is a NOTE. With no
   previous report (the first run, an expired artifact) every flag fails. */
export function summarize(results, previouslyFlagged = null) {
  const counts = {};
  for (const r of results) counts[r.verdict] = (counts[r.verdict] || 0) + 1;
  const flagged = results.filter(r => r.catalogSays === 'available' && FAILING.has(r.verdict));
  const prev = previouslyFlagged ? new Set(previouslyFlagged) : null;
  const failing = prev ? flagged.filter(r => prev.has(r.id)) : flagged;
  const firstSeen = prev ? flagged.filter(r => !prev.has(r.id)) : [];
  const backInStock = results.filter(r => r.catalogSays === 'unavailable' && r.verdict === 'ok');
  const unverified = results.filter(r => ['blocked', 'unknown', 'error'].includes(r.verdict));
  return { counts, flagged, failing, firstSeen, backInStock, unverified };
}
