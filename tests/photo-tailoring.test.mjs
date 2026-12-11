import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { state } from '../js/state.js';
import { normalizeAi, analysisContextForPhotos, buildAnalysisContext } from '../js/plan.js';
import { dimsMeasured, SETUP_DIMS } from '../js/wizard-data.js';
import { validatePlan, dropItemsMovedOff } from '../supabase/functions/_shared/planSchema.js';
import { fitDims, fitBadge } from '../js/catalog.js';

/* Do the plan and the 3D view follow the photos? Checked on 2026-12-11 by
   sending one pantry to the live analysis three ways (messy, tidy, and a crop
   of its two bottom shelves) with the same answers. The responses are the
   fixtures here, real model output, so these tests hold the three gaps that
   check found shut. */
const fixture = (name) => JSON.parse(fs.readFileSync(
  new URL(`./fixtures/photo-sensitivity/${name}-response.json`, import.meta.url), 'utf8')).plan;

const cardDims = (setup) => {
  const dd = SETUP_DIMS[setup];
  return { w_in: Math.round(dd.w * 12), h_in: Math.round(dd.h * 12), d_in: Math.round(dd.d * 12), shelves: null };
};

function withState(patch, fn) {
  const before = { setup: state.setup, dims: state.dims, space: state.space };
  Object.assign(state, patch);
  try { return fn(); } finally { Object.assign(state, before); }
}

/* ---------- 1. A setup card's default size is not a measurement ---------- */

test('a setup card default size is not a measurement; a size the user typed is', () => {
  assert.equal(dimsMeasured({ ...cardDims('reachin'), measured: false }, 'reachin'), false);
  assert.equal(dimsMeasured({ ...cardDims('reachin'), measured: true }, 'reachin'), true);
  // Saved before the flag existed: still at the card's numbers means untyped.
  assert.equal(dimsMeasured(cardDims('reachin'), 'reachin'), false);
  assert.equal(dimsMeasured({ ...cardDims('reachin'), w_in: 40 }, 'reachin'), true);
  assert.equal(dimsMeasured(null, 'reachin'), false);
});

test('the photo analysis is not told a card default is "user-measured"', () => {
  withState({ space: 'pantry', setup: 'reachin', dims: { ...cardDims('reachin'), measured: false } }, () => {
    assert.equal(analysisContextForPhotos().dims, null);
    // The offline plan still sizes itself from the card.
    assert.deepEqual(buildAnalysisContext().dims, state.dims);
  });
  withState({ space: 'pantry', setup: 'reachin', dims: { w_in: 40, h_in: 80, d_in: 16, shelves: null, measured: true } }, () => {
    assert.deepEqual(analysisContextForPhotos().dims, state.dims);
  });
});

test('a size read off the photos beats the card default, and says it is estimated', () => {
  const plan = fixture('tidy');
  plan.geometry.fromPhotos = true;
  withState({ space: 'pantry', setup: 'reachin', dims: { ...cardDims('reachin'), measured: false } }, () => {
    const g = normalizeAi(structuredClone(plan)).geometry;
    assert.deepEqual([g.width, g.height, g.depth], [34, 84, 16]);
    assert.equal(g.estimated, true);
  });
  // A real measurement still wins over the photos.
  withState({ space: 'pantry', setup: 'reachin', dims: { w_in: 40, h_in: 80, d_in: 15, shelves: null, measured: true } }, () => {
    const g = normalizeAi(structuredClone(plan)).geometry;
    assert.deepEqual([g.width, g.height, g.depth], [40, 80, 15]);
    assert.equal(g.estimated, false);
  });
});

test('a plan with no photos is drawn at the card size, as a typical size rather than a measured one', () => {
  const plan = fixture('tidy');   // no fromPhotos: the offline engine's shape
  withState({ space: 'pantry', setup: 'reachin', dims: { ...cardDims('reachin'), measured: false } }, () => {
    const g = normalizeAi(structuredClone(plan)).geometry;
    assert.deepEqual([g.width, g.height, g.depth], [60, 90, 24]);
    assert.equal(g.estimated, true);
  });
});

test('normalizing a photo plan twice keeps its size (saved plans and share links re-normalize)', () => {
  const plan = fixture('crop');
  plan.geometry.fromPhotos = true;
  withState({ space: 'pantry', setup: 'reachin', dims: { ...cardDims('reachin'), measured: false } }, () => {
    const once = normalizeAi(structuredClone(plan));
    const twice = normalizeAi(structuredClone(once));
    assert.deepEqual(twice.geometry, once.geometry);
  });
});

test('products are fitted to the size the 3D view draws, and the badge does not claim a measurement', () => {
  const plan = fixture('tidy');
  plan.geometry.fromPhotos = true;
  const before = { ai: state.ai };
  withState({ space: 'pantry', setup: 'reachin', dims: { ...cardDims('reachin'), measured: false } }, () => {
    state.ai = normalizeAi(structuredClone(plan));
    try {
      assert.deepEqual(fitDims(), { w_in: 34, h_in: 84, d_in: 16 });
      assert.match(fitBadge('fits', 'clear-bin').txt, /^Fits the estimated 16" shelf depth$/);
    } finally { state.ai = before.ai; }
  });
  withState({ space: 'pantry', setup: 'reachin', dims: { w_in: 40, h_in: 80, d_in: 15, shelves: null, measured: true } }, () => {
    state.ai = normalizeAi(structuredClone(plan));
    try {
      assert.equal(fitDims(), state.dims);
      assert.match(fitBadge('fits', 'clear-bin').txt, /^Fits your 15" shelf depth$/);
    } finally { state.ai = before.ai; }
  });
});

/* ---------- 2. A floor row stands on the floor ---------- */

test('the floor row of a single unit is drawn on the floor, not on a board above an empty bay', () => {
  withState({ dims: null }, () => {
    for (const name of ['messy', 'crop']) {
      const raw = fixture(name);
      const before = raw.geometry.shelfYFracs.at(-1);
      assert.ok(before < 0.86, `${name}: the fixture puts its floor row at ${before}`);
      const g = normalizeAi(raw).geometry;
      assert.equal(g.shelfYFracs.at(-1), 0.92, name);
      // The shelves above it do not move.
      assert.deepEqual(g.shelfYFracs.slice(0, -1), raw.geometry.shelfYFracs.slice(0, -1), name);
    }
  });
});

/* A reach-in pantry's template has no floor surface, so the archetype honesty
   pass (setupStructure.js) hands the photo's floor row the surface 'shelf'.
   Its name still says what it is. */
test('a floor row the honesty pass renamed to a shelf surface still stands on the floor', () => {
  withState({ dims: null }, () => {
    const raw = fixture('messy');
    raw.map.at(-1).surface = 'shelf';
    assert.equal(normalizeAi(raw).geometry.shelfYFracs.at(-1), 0.92);
  });
});

test('a bottom row that is a shelf, or a room\'s floor row, keeps its height', () => {
  withState({ dims: null }, () => {
    const shelf = fixture('messy');
    shelf.map.at(-1).surface = 'shelf';
    shelf.map.at(-1).icon = 'middle';
    shelf.map.at(-1).level = 'Bottom shelf';
    assert.equal(normalizeAi(shelf).geometry.shelfYFracs.at(-1), 0.78);
    const room = fixture('messy');
    room.map.at(-1).wall = 'floor';
    assert.equal(normalizeAi(room).geometry.shelfYFracs.at(-1), 0.78);
  });
});

/* ---------- 3. A step that moves a thing off a row takes it off the row ---------- */

test('"Move paper towels out of eye level" leaves no paper towels at eye level', () => {
  const v = validatePlan(fixture('tidy'), {});
  assert.equal(v.ok, true);
  const eye = v.value.map.find((r) => r.shelfIndex === 1);
  assert.equal(eye.zone, 'Fruit · Boxed goods');
  assert.deepEqual(eye.items.map((i) => i.name), ['Fruit bowl', 'Boxed goods']);
});

test('a step with a destination, or no removal at all, changes no row', () => {
  for (const name of ['messy', 'crop']) {
    const raw = fixture(name);
    const before = JSON.stringify(raw.map);
    dropItemsMovedOff(raw);
    assert.equal(JSON.stringify(raw.map), before, name);
  }
  const plan = fixture('tidy');
  plan.steps[0].task = 'Move paper towels off eye level onto the top shelf';
  const before = JSON.stringify(plan.map);
  dropItemsMovedOff(plan);
  assert.equal(JSON.stringify(plan.map), before);
});

test('a row keeps at least one item and one zone entry', () => {
  const plan = fixture('tidy');
  plan.map[1].zone = 'Paper towels';
  plan.map[1].items = [{ name: 'Paper towels', size: 'l', flags: [] }];
  dropItemsMovedOff(plan);
  assert.equal(plan.map[1].zone, 'Paper towels');
  assert.equal(plan.map[1].items.length, 1);
});
