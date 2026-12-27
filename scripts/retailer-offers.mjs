import { parse } from 'parse5';

// A retailer page can include dozens of other products. Only the selected
// item's purchase area or an offer with the right identity is evidence.
const result = (state, reason) => ({ state, reason });
const unknown = reason => result('unknown', reason);
const attr = (node, name) => node.attrs?.find(a => a.name === name)?.value;
const normalize = s => s.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
const hidden = node => attr(node, 'hidden') != null || attr(node, 'aria-hidden') === 'true' ||
  /(?:^|\s)(?:aok-hidden|a-carousel|a-hidden)(?:\s|$)/i.test(attr(node, 'class') || '') ||
  /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(attr(node, 'style') || '');

// Walk without executing page scripts or following links. Skip the contents
// of other widgets even if they contain controls with familiar names.
function* visible(root) {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (node.tagName && (hidden(node) || /^(style|noscript|template|svg|nav|footer)$/.test(node.tagName) ||
        /^(twister|similarities|recommendations|sims-|reviews-|sponsored)/i.test(attr(node, 'id') || ''))) continue;
    yield node;
    if (node.tagName === 'script') continue;
    for (let i = (node.childNodes?.length || 0) - 1; i >= 0; --i) stack.push(node.childNodes[i]);
  }
}

function words(node) {
  const parts = [];
  for (const child of visible(node)) if (child.nodeName === '#text') parts.push(child.value);
  return normalize(parts.join(' '));
}

export function walmartId(url) {
  try {
    const ref = new URL(url, 'https://www.walmart.com');
    if (/(^|\.)walmart\.com$/.test(ref.hostname)) return ref.pathname.match(/^\/ip\/(?:[^/]+\/)?(\d+)\/?$/i)?.[1];
  } catch { /* Unusable product URL. */ }
}

function asin(url) {
  try {
    return new URL(url).pathname.match(/\/(?:dp|gp\/product)\/([a-z0-9]{10})(?:\/|$)/i)?.[1].toUpperCase();
  } catch { return undefined; }
}

const signals = new Map([
  ['instock', 'ok'], ['limitedavailability', 'ok'],
  ['outofstock', 'unavailable'], ['soldout', 'unavailable'], ['discontinued', 'unavailable'],
]);
function stock(value) {
  if (typeof value !== 'string') return;
  return signals.get(value.split('/').pop().toLowerCase().replace(/[_ -]/g, ''));
}

const list = value => Array.isArray(value) ? value : [value];

// Walmart's schema can include multiple different items in a single graph.
// Do not use an offer if its URL or SKU points to a different variation.
function walmartSignals(script, id, add) {
  if (!id) return;
  const next = attr(script, 'id') === '__NEXT_DATA__';
  if (!next && !/^application\/ld\+json\b/i.test(attr(script, 'type') || '')) return;
  let data;
  try { data = JSON.parse(script.childNodes[0]?.value); }
  catch { return; } // A capped response can end midway through a record.
  if (next) {
    const item = data?.props?.pageProps?.initialData?.data?.product;
    if (String(item?.usItemId) === id) {
      add(stock(item.availabilityStatus), 'Walmart selected item');
      add(stock(item.availabilityStatusV2?.value), 'Walmart selected item');
    }
    return;
  }
  for (const product of list(data?.['@graph'] ?? data)) {
    if (!list(product?.['@type']).includes('Product')) continue;
    const productIds = [walmartId(product.url), walmartId(product['@id']), product.sku];
    for (const offer of list(product.offers)) {
      if (!offer) continue;
      const ids = [...productIds, walmartId(offer.url), offer.sku].filter(x => x != null);
      if (ids.length && ids.every(x => String(x) === id)) add(stock(offer.availability), 'Walmart product offer');
    }
  }
}

function amazonState(text) {
  if (/^(?:currently unavailable|(?:temporarily )?out of stock|we don't know when or if this item will be back in stock)\b/.test(text)) return 'unavailable';
  if (/^(?:in stock\b|only \d+ left in stock\b)/.test(text)) return 'ok';
}

export function retailerOffer(host, body, url, finalUrl) {
  const amazon = host === 'amazon.com';
  const identify = amazon ? asin : walmartId;
  const expected = identify(url), actual = identify(finalUrl);
  if (/\/(?:blocked|captcha|errors\/validatecaptcha)(?:[/?#]|$)/i.test(finalUrl)) return result('blocked', 'retailer challenge');
  if (expected && actual && expected !== actual) return unknown('redirect to a different product');
  const itemId = expected || actual;
  const evidence = new Map();
  const add = (state, source) => { if (state) evidence.set(state, source); };
  const headings = [], text = [];
  let wrongItem = false, restricted = false;
  for (const node of visible(parse(body))) {
    if (node.nodeName === '#text') {
      if (node.parentNode?.tagName !== 'title') text.push(node.value);
      continue;
    }
    const id = attr(node, 'id');
    if (/^(?:title|h1)$/.test(node.tagName) || (!amazon && node.tagName === 'h2')) headings.push(words(node));
    if (amazon) {
      if (id === 'ASIN' && itemId && attr(node, 'value') && attr(node, 'value') !== itemId) wrongItem = true;
      const primary = /^(?:availability|availabilityInsideBuyBox_feature_div|outOfStock)$/.test(id);
      if (primary || /^(?:deliveryBlockMessage|deliveryBlock_feature_div|mir-layout-DELIVERY_BLOCK-slot-PRIMARY_DELIVERY_MESSAGE_LARGE)$/.test(id)) {
        const status = words(node);
        if (/(?:cannot|can't|does not|doesn't) (?:be )?(?:shipped|ship)|selected delivery location|not deliverable/.test(status)) restricted = true;
        if (primary) add(amazonState(status), 'Amazon primary availability');
      }
      if ((id === 'add-to-cart-button' || id === 'buy-now-button') &&
          /^(input|button)$/.test(node.tagName) && attr(node, 'type') !== 'hidden' &&
          attr(node, 'disabled') == null && attr(node, 'aria-disabled') !== 'true') {
        add('ok', 'Amazon purchase button');
      }
    } else if (node.tagName === 'script') {
      walmartSignals(node, itemId, add);
    }
  }
  const copy = normalize(text.join(' '));
  const heading = headings.join(' ');
  const pageText = heading + ' ' + copy;
  if (amazon) {
    if (/type the characters you see in this image|enter the characters you see below|to discuss automated access to amazon data|robot check|click the button below to continue shopping/.test(pageText))
      return result('blocked', 'Amazon challenge');
    if (/looking for something\?|we couldn't find that page/.test(heading)) return result('dead', 'Amazon page not found');
    if (wrongItem || restricted) return unknown(wrongItem ? 'different ASIN' : 'delivery location restriction');
    // Minimal text-only product responses without named containers.
    if (!evidence.size && /^(?:\$[\d.,]+ )?in stock[.!]?$/.test(copy)) add('ok', 'Amazon stock status');
    if (!evidence.size && /^[. ]*currently unavailable[. ]+we don't know when or if this item will be back in stock[. ]*$/.test(copy))
      add('unavailable', 'Amazon currently unavailable');
  } else {
    if (/robot or human\?|activate and hold the button|verify your identity/.test(pageText)) return result('blocked', 'Walmart challenge');
    if (/we couldn't find (?:this|that) page|page not found/.test(heading)) return result('dead', 'Walmart page not found');
    if (/sorry,? this item is out of stock|this item is no longer available/.test(heading) ||
        /^this item is no longer available[.]?$/.test(copy)) add('unavailable', 'Walmart item notice');
  }
  if (expected && finalUrl && !actual) return unknown('redirect away from the product');
  if (evidence.size > 1) return unknown('conflicting primary offer signals');
  if (!evidence.size) return { ...unknown('no confirmed stock for this product'), missingOffer: true };
  const [state, reason] = evidence.entries().next().value;
  return result(state, reason);
}
