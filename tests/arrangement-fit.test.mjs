import test from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../js/state.js';
import { fitDims, fitBadge, refitSelection, productMaxDims } from '../js/catalog.js';

const need = { type: 'clear-bin', maxDims: { w_in: 22, h_in: 16, d_in: 14 } };
const pick = { productId: 'my-bin', dims_in: { w: 8, h: 5, d: 11 }, checked: true };
const shallow = { version: 3, geometry: { width: 24, height: 48, depth: 6, estimated: false } };
const original = { w_in: 36, h_in: 72, d_in: 18, measured: true };

test('a saved adjustment takes precedence over measured answers without replacing them', () => {
  state.setup = 'cabinet';
  state.dims = original;
  state.arrangement = shallow;
  assert.deepEqual(fitDims(), { w_in: 24, h_in: 48, d_in: 6 });
  assert.equal(fitBadge('fits', need.type, need).txt, 'Fits your 6" shelf depth');
  assert.deepEqual(productMaxDims(need), { w_in: 20.5, h_in: 16, d_in: 6 });
  state.arrangement = null;
  assert.equal(fitDims(), original);
  assert.equal(productMaxDims(need).d_in, 14);
});

test('a resize suspends the pick, survives a reload and respects a manual opt-out', () => {
  state.setup = 'cabinet';
  state.dims = original;
  state.arrangement = shallow;
  const held = refitSelection(pick, need);
  assert.equal(held.productId, pick.productId);
  assert.equal(held.fit, 'no-fit');
  assert.equal(held.checked, false);
  assert.deepEqual(refitSelection(JSON.parse(JSON.stringify(held)), need), held);
  assert.equal(refitSelection({ ...pick, allowOversize: true }, need).checked, true);
  const excluded = refitSelection({ ...pick, checked: false }, need);
  state.arrangement = null;
  assert.equal(refitSelection(held, need).checked, true);
  assert.equal(refitSelection(excluded, need).checked, false);
});
