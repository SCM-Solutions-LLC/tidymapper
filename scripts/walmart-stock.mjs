import { createPrivateKey, sign } from 'node:crypto';

// https://walmart.io/docs/affiliates/v1/product-lookup
// The API accepts 20 IDs per request and defaults to San Bruno without a ZIP.
const LOOKUP = 'https://developer.api.walmart.com/api-proxy/service/affil/product/v2/items';
const BATCH_SIZE = 20;

function isItemId(id) {
  return typeof id === 'string' && /^[1-9]\d*$/.test(id);
}

// https://walmart.io/docs/affiliates/v1/additional-headers
function headers(consumer, version, key) {
  const timestamp = String(Date.now());
  const message = Buffer.from(`${consumer}\n${timestamp}\n${version}\n`);
  return {
    'WM_CONSUMER.ID': consumer,
    'WM_CONSUMER.INTIMESTAMP': timestamp,
    'WM_SEC.KEY_VERSION': version,
    'WM_SEC.AUTH_SIGNATURE': sign('RSA-SHA256', message, key).toString('base64'),
  };
}

// https://walmart.io/docs/affiliates/v1/item-response-groups
// Only the item's own online offer counts. A nested marketplace price, a
// parent item or a different variation can have different availability.
function onlineOffer({ availableOnline, stock }) {
  if (typeof availableOnline !== 'boolean') return;
  if (stock !== undefined) {
    const consistent = availableOnline
      ? ['Available', 'Limited Supply', 'Last few items'].includes(stock)
      : stock === 'Not available';
    if (!consistent) return;
  }
  return availableOnline
    ? { state: 'ok', reason: 'Walmart API reports available online for the checked ZIP code' }
    : { state: 'unavailable', reason: 'Walmart API reports unavailable online for the checked ZIP code' };
}

export async function walmartOffers(ids, { env = process.env, fetchImpl = fetch } = {}) {
  const offers = new Map();
  try {
    const consumer = env.WALMART_CONSUMER_ID?.trim();
    const pem = env.WALMART_PRIVATE_KEY?.trim();
    const version = env.WALMART_KEY_VERSION?.trim();
    const zip = env.WALMART_ZIP_CODE?.trim();
    if (!consumer && !pem && !version && !zip) return offers;
    if (!consumer || !pem || !version || (zip && !/^\d{5}$/.test(zip))) throw new Error();
    const key = createPrivateKey(pem.replace(/\\n/g, '\n'));
    if (key.asymmetricKeyType !== 'rsa') throw new Error();

    if (!Array.isArray(ids) || !ids.every(isItemId)) throw new Error();
    const unique = [...new Set(ids)];
    for (let i = 0; i < unique.length; i += BATCH_SIZE) {
      const batch = unique.slice(i, i + BATCH_SIZE);
      const url = new URL(LOOKUP);
      url.searchParams.set('ids', batch.join(','));
      if (zip) url.searchParams.set('zipCode', zip);
      const response = await fetchImpl(url, {
        headers: headers(consumer, version, key),
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) throw new Error();
      const { items, errors = [] } = await response.json();
      if (!Array.isArray(items) || !Array.isArray(errors) || errors.length) throw new Error();
      if (!items.every(({ itemId }) => isItemId(itemId) || (Number.isSafeInteger(itemId) && itemId > 0))) throw new Error();
      for (const id of batch) {
        const matches = items.filter(item => String(item.itemId) === id);
        if (matches.length !== 1) continue;
        const verdict = onlineOffer(matches[0]);
        if (verdict) offers.set(id, verdict);
      }
    }
    return offers;
  } catch {
    // Fetch, JSON and key parsing errors can include sensitive input.
    throw new Error('Walmart product lookup failed');
  }
}
