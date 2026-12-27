import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyAvailability, summarize } from '../scripts/product-availability.mjs';

/* The old checker counted anything but a 404 or 410 as alive, so a product
   Amazon lists as "Currently unavailable" passed as "ok 200" on the very day
   the owner found it unbuyable. The classifier reads the page. */

const amazon = 'https://www.amazon.com/dp/B088N867YS';

test('a 200 whose page says the product is unavailable is unavailable, not ok', () => {
  const v = classifyAvailability({ status: 200, url: amazon, body: '<html>... <span>Currently unavailable.</span> We don\'t know when or if this item will be back in stock. ...' });
  assert.equal(v.state, 'unavailable');
  assert.match(v.reason, /currently unavailable/);
});

test('a plain product page is ok', () => {
  const v = classifyAvailability({ status: 200, url: amazon, body: '<html><title>Copco turntable</title><span id="price">$9.99</span><span>In Stock</span></html>' });
  assert.equal(v.state, 'ok');
});

test('a bot wall is blocked, never ok and never dead', () => {
  for (const body of [
    'Type the characters you see in this image',
    'To discuss automated access to Amazon data please contact api-services-support@amazon.com',
  ]) {
    assert.equal(classifyAvailability({ status: 200, url: amazon, body }).state, 'blocked', body);
  }
  for (const status of [403, 429, 503]) {
    assert.equal(classifyAvailability({ status, url: amazon, body: '' }).state, 'blocked', `http ${status}`);
  }
  assert.equal(classifyAvailability({ status: 200, url: amazon, body: '' }).state, 'blocked', 'an empty body is not a product page');
});

test('a missing page is dead and a network failure is an error', () => {
  assert.equal(classifyAvailability({ status: 404, url: amazon, body: '' }).state, 'dead');
  assert.equal(classifyAvailability({ status: 410, url: amazon, body: '' }).state, 'dead');
  assert.equal(classifyAvailability({ status: 0, url: amazon, body: '', error: 'TimeoutError' }).state, 'error');
});

test('each retailer has its own wording', () => {
  assert.equal(classifyAvailability({ status: 200, url: 'https://www.target.com/p/x/-/A-1', body: '<button disabled>Sold out</button>' }).state, 'unavailable');
  assert.equal(classifyAvailability({ status: 200, url: 'https://www.walmart.com/ip/x/1', body: 'This item is no longer available.' }).state, 'unavailable');
  assert.equal(classifyAvailability({ status: 200, url: 'https://www.containerstore.com/s/x', body: '<span>Out of Stock</span>' }).state, 'unavailable');
});

test('a request that ends on another host is "moved", whatever the page says or answers', () => {
  const v = classifyAvailability({ status: 200, url: amazon, finalUrl: 'https://www.example.com/parked', body: '<html>In Stock</html>' });
  assert.equal(v.state, 'moved');
  assert.match(v.reason, /example\.com/);
  // A parked host answers a bot with 403 as often as 200; the move is the fact.
  assert.equal(classifyAvailability({ status: 403, url: amazon, finalUrl: 'https://www.example.com/parked', body: '' }).state, 'moved');
  assert.equal(classifyAvailability({ status: 404, url: amazon, finalUrl: 'https://www.example.com/gone', body: '' }).state, 'moved');
  // The retailer's own redirects (to www, to a canonical path, from its short
  // link) are not a move, nor is an unlisted retailer dropping its www.
  assert.equal(classifyAvailability({ status: 200, url: 'https://amazon.com/dp/B0', finalUrl: 'https://www.amazon.com/Copco/dp/B0', body: '<html>In Stock</html>' }).state, 'ok');
  assert.equal(classifyAvailability({ status: 200, url: 'https://amzn.to/abc', finalUrl: 'https://www.amazon.com/dp/B0', body: '<html>In Stock</html>' }).state, 'ok');
  assert.equal(classifyAvailability({ status: 200, url: 'https://www.wayfair.com/p/1', finalUrl: 'https://wayfair.com/p/1', body: '<html>Add to cart</html>' }).state, 'ok');
});

test('a body that is not a page cannot be read for wording', () => {
  assert.equal(classifyAvailability({ status: 200, url: amazon, contentType: 'application/octet-stream', body: 'binary' }).state, 'blocked');
  assert.equal(classifyAvailability({ status: 200, url: amazon, contentType: 'text/html; charset=utf-8', body: '<html>In Stock</html>' }).state, 'ok');
});

/* The weekly run's exit code, and so the owner's email, comes from this. */
test('the run fails only on products the catalog still calls available', () => {
  const { failing, backInStock, counts } = summarize([
    { id: 'a', verdict: 'unavailable', catalogSays: 'available' },
    { id: 'b', verdict: 'unavailable', catalogSays: 'unavailable' },
    { id: 'c', verdict: 'blocked', catalogSays: 'available' },
    { id: 'd', verdict: 'ok', catalogSays: 'unavailable' },
    { id: 'e', verdict: 'dead', catalogSays: 'available' },
    { id: 'f', verdict: 'error', catalogSays: 'available' },
    { id: 'g', verdict: 'moved', catalogSays: 'available' },
    { id: 'h', verdict: 'ok', catalogSays: 'available' },
  ]);
  assert.deepEqual(failing.map(r => r.id), ['a', 'e', 'g'], 'a known-unavailable product, a blocked page and a network error are not failures');
  assert.deepEqual(backInStock.map(r => r.id), ['d'], 'a product marked unavailable whose page loads fine is worth a look');
  assert.deepEqual(counts, { unavailable: 2, blocked: 1, ok: 2, dead: 1, error: 1, moved: 1 });
});

/* Six weekly runs failed in a row: Amazon's "Currently unavailable" hit a
   different handful of products each week. With last week's report, a
   product fails only when both runs flag it. */
test('with last week\'s flags, only a product flagged twice in a row fails the run', () => {
  const now = [
    { id: 'ikea', verdict: 'unavailable', catalogSays: 'available' },
    { id: 'flicker', verdict: 'unavailable', catalogSays: 'available' },
    { id: 'fine', verdict: 'ok', catalogSays: 'available' },
  ];
  const r = summarize(now, ['ikea', 'fine-last-week-only']);
  assert.deepEqual(r.failing.map((x) => x.id), ['ikea']);
  assert.deepEqual(r.firstSeen.map((x) => x.id), ['flicker'], 'a first flag is reported, not failed');
  assert.deepEqual(r.flagged.map((x) => x.id), ['ikea', 'flicker'], 'next week compares against every flag, not only the failures');
  assert.deepEqual(summarize(now).failing.map((x) => x.id), ['ikea', 'flicker'], 'no previous report: every flag fails');
});

const walmart = 'https://www.walmart.com/ip/organizer/5250807410';
const classify = (url, body, extra) => classifyAvailability({ status: 200, url, body, ...extra }).state;

test('Amazon reads the selected offer and ignores hidden templates, other sizes, ads and scripts', () => {
  const offer = '<div id="availability"><span>In Stock</span></div><input id="add-to-cart-button">';
  for (const noise of [
    '<script>var strings = ["Currently unavailable", "Robot check"]</script>',
    '<div id="availability" class="aok-hidden">Currently unavailable.</div>',
    '<div id="availability" style="display: none;">Currently unavailable</div>',
    '<span hidden>Looking for something?</span>',
    '<div class="a-carousel"><span id="availability">Currently unavailable.</span></div>',
    '<div id="twister">Other size: Currently unavailable.</div>',
    '<p>Review: Currently unavailable when I last tried</p>',
  ]) assert.equal(classify(amazon, noise + offer), 'ok', noise);
});

test('Amazon keeps real missing products and sold-out primary offers actionable', () => {
  assert.equal(classify(amazon, '<title>Page Not Found</title><h1>Looking for something?</h1>'), 'dead');
  assert.equal(classify(amazon, `<div id="availability"><b>Currently</b> unavailable.</div>
    <input disabled id="add-to-cart-button"><aside>In Stock <button>Add to cart</button></aside>`), 'unavailable');
  assert.equal(classify(amazon, '<div id="availability">Only 2 left in stock - order soon.</div>'), 'ok');
  assert.equal(classify(amazon, '<input id="ASIN" value="B088N867YS"><input id="buy-now-button">'), 'ok');
});

test('ambiguous pages and delivery restrictions never clear or condemn an Amazon listing', () => {
  for (const body of [
    '<div id="availability">This item cannot be shipped to your selected delivery location.</div>',
    '<div id="availability">Currently unavailable</div><input id="add-to-cart-button">',
    '<div id="availability">See all buying options</div>',
    '<div id="availability">Get notified when in stock.</div>',
    '<input type="hidden" id="add-to-cart-button">',
    '<div>Recommended bin: Currently unavailable.</div>',
    '<span>In Stock</span><span>Currently unavailable</span>',
    '<input id="ASIN" value="B000000000"><div id="availability">In stock</div>',
    '<script>var stock="In stock";</script>',
  ]) assert.equal(classify(amazon, body), 'unknown', body);
  assert.equal(classify(amazon, '<div id="availability">In Stock</div>', { finalUrl: 'https://www.amazon.com/s' }), 'unknown');
  assert.equal(classify(amazon, '<h4>Click the button below to continue shopping</h4>'), 'blocked');
});

const product = (sku, state) => ({ '@type': 'Product', sku, offers: { '@type': 'Offer', availability: 'https://schema.org/' + state } });
const schema = json => '<script type="application/ld+json">' + JSON.stringify(json) + '</script>';

test('Walmart uses exact product IDs, including multi-item schema, ignoring recommended items', () => {
  const target = product('5250807410', 'InStock');
  const other = product('88', 'OutOfStock');
  const ads = '<div>Other color: Out of stock</div><p>Pickup not available</p>';
  assert.equal(classify(walmart, schema({ '@graph': [other, target] }) + ads), 'ok');
  assert.equal(classify(walmart, schema(other) + ads), 'unknown');
  assert.equal(classify(walmart, schema(product('5250807410', 'OutOfStock')) + '<button>Add to cart - other bin</button>'), 'unavailable');
  assert.equal(classify(walmart, schema({ '@type':'Product', offers:[{ url:walmart, availability:'http://schema.org/LimitedAvailability' }] })), 'ok');
  assert.equal(classify(walmart, schema([target,product('5250807410','OutOfStock')])), 'unknown');
  assert.equal(classify(walmart, schema(target), { finalUrl:'https://www.walmart.com/ip/other/88' }), 'unknown');
});

test('Walmart accepts stock from the primary product record, never a variant in its recommendations', () => {
  const data = row => '<script id="__NEXT_DATA__" type="application/json">' +
    JSON.stringify({props:{pageProps:{initialData:{data:{product:row}}}}}) + '</script>';
  const row = {usItemId:'5250807410',availabilityStatus:'IN_STOCK',variants:[{availabilityStatus:'OUT_OF_STOCK'}]};
  assert.equal(classify(walmart, data(row) + '<p>Delivery not available</p>'), 'ok');
  assert.equal(classify(walmart, data({...row,availabilityStatus:'OUT_OF_STOCK'})), 'unavailable');
  assert.equal(classify(walmart, data({...row,usItemId:'88'})), 'unknown');
  assert.equal(classify(walmart, '<script id="__NEXT_DATA__">{invalid</script><p>Pickup not available</p>'), 'unknown');
});

test('Walmart distinguishes a dead item, an unavailable item, a challenge and a partial page', () => {
  assert.equal(classify(walmart, '<h1>We couldn’t find this page</h1>'), 'dead');
  assert.equal(classify(walmart, '<h2>Sorry, this item is out of stock</h2><button>Add to cart - another product</button>'), 'unavailable');
  assert.equal(classify(walmart, '<button>Delivery not available</button><div>4 pack: out of stock</div>'), 'unknown');
  assert.equal(classify(walmart, '<title>Robot or human?</title>' + schema(product('5250807410','InStock'))), 'blocked');
  assert.equal(classify(walmart, '<div>Waiting</div>', {finalUrl:'https://www.walmart.com/blocked?url=example'}), 'blocked');
  assert.equal(classify(walmart, '<html>Try again later</html>'), 'unknown');
});

test('unverified offers cannot trigger sale or restock alerts', () => {
  const results = ['unknown','blocked','error'].flatMap(verdict => ['available','unavailable'].map(catalogSays => ({id:verdict, verdict, catalogSays})));
  const r=summarize(results, ['unknown','blocked']);
  for(const key of ['flagged','backInStock','failing','firstSeen']) assert.deepEqual(r[key], []);
});

test('Walmart API cannot mask a broken link, a different item or conflicting offers', () => {
  const offers = new Map([['5250807410', { state: 'ok', reason: 'Walmart API' }]]);
  const classifyWithApi = fields => classifyAvailability({ url: walmart, status: 200, ...fields }, offers).state;
  assert.equal(classifyWithApi({ status: 404 }), 'dead');
  assert.equal(classifyWithApi({ status: 410 }), 'dead');
  assert.equal(classifyWithApi({ finalUrl: 'https://example.org/' }), 'moved');
  assert.equal(classifyWithApi({ status: 429 }), 'ok');
  assert.equal(classifyWithApi({ body: schema(product('5250807410', 'OutOfStock')) }), 'unknown');
  assert.equal(classifyWithApi({ finalUrl: 'https://www.walmart.com/ip/88', body: 'other' }), 'unknown');
  assert.equal(classifyWithApi({ url: amazon, status: 403 }), 'blocked');
});

test('a recommendation or the wrong variation cannot establish Walmart stock', () => {
  const target = product('5250807410', 'InStock');
  target.offers.url = 'https://www.walmart.com/ip/88';
  assert.equal(classify(walmart, schema(target)), 'unknown');
  assert.equal(classify(walmart, '<aside data-testid="availability-status">In stock</aside>'), 'unknown');
});

test('Amazon help headings, seller notes and region notices cannot trigger a false alert', () => {
  const help = '<h2>Looking for something?</h2><div id="availability">In Stock</div>';
  const sellers = '<div id="availability">In Stock. Other sellers currently unavailable.</div>';
  assert.equal(classify(amazon, help), 'ok');
  assert.equal(classify(amazon, sellers), 'ok');
  for (const id of ['deliveryBlockMessage', 'deliveryBlock_feature_div']) {
    const location = '<div id="' + id + '">This item cannot be shipped to your selected delivery location.</div>';
    assert.equal(classify(amazon, '<div id="availability">Currently unavailable.</div>' + location), 'unknown');
  }
});

test('a Walmart API result cannot resolve a conflicting page or redirect to a search page', () => {
  const offers = new Map([['5250807410', { state: 'ok', reason: 'Walmart API' }]]);
  const read = (body, finalUrl = walmart) => classifyAvailability({ url: walmart, status: 200, body, finalUrl }, offers).state;
  assert.equal(read(schema([product('5250807410', 'InStock'), product('5250807410', 'OutOfStock')])), 'unknown');
  assert.equal(read('Search', 'https://www.walmart.com/search?q=boxes'), 'unknown');
  assert.equal(read('Loading item'), 'ok');
});
