import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadCatalog, selectionFor } from '../js/catalog.js';

/* A tester's shopping list opened with a can riser ticked, priced at a dash,
   with only search links under it (2026-12-30): the plan recommended one and
   the catalog had none that fit. A ticked row is a claim that the thing is on
   the list being totalled, and this one could not be. */
test('a recommended thing the catalog cannot supply starts unticked', async () => {
  const real = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'));
  const bins = real.products.filter((p) => p.type === 'clear-bin');
  assert.ok(bins.length > 0, 'precondition: the catalog sells a clear bin');
  const need = (type, extra = {}) => ({ type, qty: 1, priority: 'high', ...extra });

  // Before the catalog is in, no row has a product, and that is not "no match".
  assert.equal(selectionFor(need('can-riser'), 0).checked, true, 'not loaded yet is not a verdict');

  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ ...real, products: bins }) });
  try { await loadCatalog(); } finally { globalThis.fetch = realFetch; }

  const bin = selectionFor(need('clear-bin'), 0);
  assert.ok(bin.productId, 'precondition: the bin matched a product');
  assert.equal(bin.checked, true, 'a recommended thing with a product is still ticked');

  const riser = selectionFor(need('can-riser'), 1);
  assert.equal(riser.productId, null, 'precondition: nothing in this catalog is a can riser');
  assert.equal(riser.price_usd, null);
  assert.equal(riser.checked, false, 'no product and no price, so it waits to be asked for');
  assert.equal(selectionFor(need('can-riser', { addedByUser: true }), 1).checked, true, 'what the reader added stays on their list');
  assert.equal(selectionFor(need('can-riser', { priority: 'nice' }), 1).checked, false);
});
