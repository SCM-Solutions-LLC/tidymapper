import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { walmartOffers } from '../scripts/walmart-stock.mjs';

// Offline only. No credentials from the runner or calls to the live API.
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const env = {
  WALMART_CONSUMER_ID: 'test-consumer',
  WALMART_PRIVATE_KEY: privateKey.export({ format: 'pem', type: 'pkcs8' }),
  WALMART_KEY_VERSION: '2',
};
const failure = { message: 'Walmart product lookup failed' };

test('absent credentials skip lookup and partial or malformed configuration never sends a request', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; };
  assert.deepEqual(await walmartOffers(['1'], { env: {}, fetchImpl }), new Map());
  assert.deepEqual(await walmartOffers([], { env, fetchImpl }), new Map());
  for (const config of [
    { WALMART_CONSUMER_ID: 'partial' },
    { ...env, WALMART_PRIVATE_KEY: 'invalid key' },
    { ...env, WALMART_KEY_VERSION: ' ' },
    { ...env, WALMART_ZIP_CODE: 'invalid ZIP' },
  ]) {
    await assert.rejects(walmartOffers(['1'], { env: config, fetchImpl }), failure);
  }
  await assert.rejects(walmartOffers(['1&storeId=3'], { env, fetchImpl }), failure);
  assert.equal(calls, 0);
});

test('signed requests use the fixed Walmart endpoint, configured ZIP and up to 20 distinct IDs', async () => {
  const ids = Array.from({ length: 21 }, (_, i) => String(i + 1));
  const calls = [];
  const offers = await walmartOffers([...ids, '1'], {
    env: { ...env, WALMART_PRIVATE_KEY: env.WALMART_PRIVATE_KEY.replace(/\n/g, '\\n'), WALMART_ZIP_CODE: '02108' },
    fetchImpl: async (url, options) => {
      calls.push({ url, ...options });
      const items = url.searchParams.get('ids').split(',').map(itemId => ({ itemId, availableOnline: true }));
      return Response.json({ items });
    },
  });
  assert.deepEqual([...offers.keys()], ids);
  assert.deepEqual(calls.map(({ url }) => url.searchParams.get('ids')), [ids.slice(0, 20).join(','), '21']);
  for (const { url, headers, redirect, signal } of calls) {
    assert.equal(url.origin + url.pathname, 'https://developer.api.walmart.com/api-proxy/service/affil/product/v2/items');
    assert.deepEqual([...url.searchParams.keys()], ['ids', 'zipCode']);
    assert.equal(url.searchParams.get('zipCode'), '02108');
    assert.equal(redirect, 'error');
    assert.ok(signal instanceof AbortSignal);
    assert.equal(headers['WM_CONSUMER.ID'], 'test-consumer');
    assert.equal(headers['WM_SEC.KEY_VERSION'], '2');
    const timestamp = headers['WM_CONSUMER.INTIMESTAMP'];
    assert.match(timestamp, /^\d{13}$/);
    const message = Buffer.from(`test-consumer\n${timestamp}\n2\n`);
    assert.ok(verify('RSA-SHA256', message, publicKey, Buffer.from(headers['WM_SEC.AUTH_SIGNATURE'], 'base64')));
  }
});

test('only unambiguous online offers for the exact item count, including limited stock', async () => {
  const items = [
    { itemId: 1, availableOnline: true, stock: 'Available' },
    { itemId: '2', availableOnline: false, stock: 'Not available', bestMarketplacePrice: { availableOnline: true } },
    { itemId: 3, availableOnline: true, stock: 'Limited Supply' },
    { itemId: 4, availableOnline: true, stock: 'Last few items' },
    { itemId: 5, availableOnline: false },
    { itemId: 6, availableOnline: true, stock: 'Not available' },
    { itemId: 7, availableOnline: false, stock: 'Available' },
    { itemId: 8, availableOnline: true, stock: 'Unknown' },
    { itemId: 9, availableOnline: 'false' },
    { itemId: 10, bestMarketplacePrice: { availableOnline: true } },
    { itemId: 11, availableOnline: true },
    { itemId: 11, availableOnline: false },
    { itemId: 99, parentItemId: 12, availableOnline: false },
  ];
  const ids = Array.from({ length: 13 }, (_, i) => String(i + 1));
  let request;
  const offers = await walmartOffers(ids, { env, fetchImpl: async url => {
    request = url;
    return Response.json({ items });
  } });
  assert.equal(request.searchParams.has('zipCode'), false);
  assert.deepEqual([...offers].map(([id, verdict]) => [id, verdict.state]), [
    ['1', 'ok'], ['2', 'unavailable'], ['3', 'ok'], ['4', 'ok'], ['5', 'unavailable'],
  ]);
  for (const verdict of offers.values()) assert.match(verdict.reason, /Walmart API/);
});

test('errors never expose secrets, echo responses or count as stock evidence', async () => {
  for (const fetchImpl of [
    async () => { throw new Error('sensitive request details'); },
    async () => new Response('sensitive response', { status: 404 }),
    async () => new Response('invalid JSON with sensitive details'),
    async () => Response.json({}),
    async () => Response.json({ items: [{}] }),
    async () => Response.json({ items: [{ itemId: 1, availableOnline: false }], errors: [{ message: 'private' }] }),
  ]) {
    await assert.rejects(walmartOffers(['1'], { env, fetchImpl }), failure);
  }
});
