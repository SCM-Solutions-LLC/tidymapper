import test from 'node:test';
import assert from 'node:assert/strict';
import { state, resetWizardAnswers } from '../js/state.js';
import { normalizeAi, buildAnalysisContext } from '../js/plan.js';
import { applyScanAnswers, freezerUnasked } from '../js/screens/wizard.js';
import { normalizeScan } from '../supabase/functions/_shared/scanSchema.js';
import { validatePlan } from '../supabase/functions/_shared/planSchema.js';
import { readFileSync } from 'node:fs';
import { SETUP_TYPES, SPACE_CFG } from '../js/wizard-data.js';
import { fridgePlan } from '../js/three/fridgePlan.js';
import { PLAN_1216, SCAN_1216, PLAN_1217, SCAN_1217, PLAN_1218, SCAN_1218 } from './fixtures/fridge-1216.mjs';
import { untrustedContextBlock } from '../supabase/functions/_shared/promptContext.js';

/* The live French-door run of 2026-12-16 (tests/fixtures/fridge-1216.mjs).
   Each block holds one of the seven things it got wrong. */

function withState(patch, fn) {
  const keys = Object.keys(patch);
  const before = Object.fromEntries(keys.map((k) => [k, state[k]]));
  Object.assign(state, patch);
  try { return fn(); } finally { Object.assign(state, before); }
}
const scanDims = { w_in: 36, h_in: 69, d_in: 27, shelves: SCAN_1216.shelfCount, measured: false };

/* ---------- 1. Door racks: one card each, both doors, every bin ---------- */

test('a photo read of 5 levels does not stack a 9-row fridge plan onto 5 rows', () => {
  const ai = withState({ dims: scanDims, setup: 'frenchdoor', space: 'fridge', dimsFromScan: true },
    () => normalizeAi(structuredClone(PLAN_1216)));
  const idx = ai.map.map((r) => r.shelfIndex);
  assert.deepEqual(idx, [0, 1, 2, 3, 4, 5, 6, 7, 8], 'every row keeps its own index');
  assert.equal(ai.geometry.shelfCount, 9);
  const right = ai.layout.sections.find((s) => s.id === 'right-door');
  assert.ok(right, 'the right door section survives');
  assert.deepEqual(right.rows, [7, 8]);
  // The 3D drawing gives each door row its own bin, on its own door.
  const plan = fridgePlan({ setup: 'frenchdoor', map: ai.map, layout: ai.layout, width: 36, height: 70, depth: 27 });
  const doors = plan.doors.filter((d) => d.rows.length);
  assert.equal(doors.length, 2, 'racks on both doors');
  assert.deepEqual(doors.flatMap((d) => d.rows.map((e) => e.index)).sort(), [4, 5, 6, 7, 8]);
});

test('a user shelf count above the map still draws extra shelves (unchanged)', () => {
  const small = structuredClone(PLAN_1216);
  small.map = small.map.slice(0, 3);
  small.geometry.shelfCount = 3;
  small.layout = null;
  const ai = withState({ dims: { ...scanDims, shelves: 5 }, setup: 'frenchdoor', space: 'fridge' },
    () => normalizeAi(small));
  assert.equal(ai.geometry.shelfCount, 5);
});

/* ---------- 2. One size: the size step's and the plan's ---------- */

const FRIDGE_OPTS = { setups: SETUP_TYPES.fridge.map((t) => t.id), categories: SPACE_CFG.fridge.categories, space: 'fridge' };

function freshFridge() {
  resetWizardAnswers(state);
  state.space = 'fridge';
  state.setup = 'bottomfreezer';
  state.setupLabel = 'Bottom freezer';
  state.dimsFt = { w: 2.5, h: 5.5, d: 1.5 };
  state.dims = { w_in: 30, h_in: 66, d_in: 18, shelves: null, measured: false };
}

test('a fridge read that measured only the fresh-food part keeps the card height', () => {
  freshFridge();
  applyScanAnswers(normalizeScan(SCAN_1216, FRIDGE_OPTS));
  assert.equal(state.setup, 'frenchdoor');
  assert.equal(state.dims.h_in, 69, "5'9\", the French-door card, not the compartment's 3'4\"");
  assert.equal(state.dims.w_in, 36, 'width still comes from the photos');
});

test('the plan states the size the size step showed, not the analysis guess', () => {
  freshFridge();
  applyScanAnswers(normalizeScan(SCAN_1216, FRIDGE_OPTS));
  const ai = normalizeAi({ ...structuredClone(PLAN_1216), geometry: { ...PLAN_1216.geometry, fromPhotos: true, height: 70, depth: 30 } });
  assert.equal(ai.geometry.height, state.dims.h_in);
  assert.equal(ai.geometry.depth, state.dims.d_in);
  assert.equal(ai.geometry.estimated, true, 'still an estimate, not a measurement');
  resetWizardAnswers(state);
});

/* ---------- 3. A fridge's own bins and crispers are not owned organizers ---------- */

test('door bins and crisper drawers are part of a fridge, not organizers you own', () => {
  const scan = normalizeScan(SCAN_1216, FRIDGE_OPTS);
  assert.deepEqual(scan.containers.map((c) => c.type), ['clear-bin', 'tray']);
  // Any other space keeps a door rack or a drawer organizer it saw.
  const pantry = normalizeScan(SCAN_1216, { space: 'pantry' });
  assert.ok(pantry.containers.some((c) => c.type === 'door-rack'));
  assert.ok(pantry.containers.some((c) => c.type === 'drawer-organizer'));
});

/* ---------- 4-7: the plan itself (server validator) ---------- */

const validated = (plan = PLAN_1216, context = { scan: SCAN_1216 }) => {
  const r = validatePlan(structuredClone(plan), context);
  assert.ok(r.ok, r.errors.join('; '));
  return r.value;
};
const names = (plan) => plan.map.flatMap((row) => row.items.map((it) => it.name));
const prompt = readFileSync(new URL('../supabase/functions/analyze-space/index.ts', import.meta.url), 'utf8');

test('frozen food leaves a fridge shelf: with no freezer row it is dropped with a note', () => {
  const plan = validated();
  assert.ok(!names(plan).some((n) => /ice cream/i.test(n)), 'ice cream is off the top shelf');
  assert.ok(plan.safetyNotes.some((n) => /freezer/i.test(n)), 'a note says where it belongs');
  assert.ok(!/ice cream/i.test(plan.map[0].zone), 'the zone text does not name it either');
  assert.match(prompt, /frozen food .* goes on a freezer row/i, 'the prompt asks for the same');
});

test('frozen food moves to the freezer row when the plan has one', () => {
  const raw = structuredClone(PLAN_1216);
  raw.map[3] = { ...raw.map[3], level: 'Freezer drawer', zone: 'Freezer · Frozen meals', items: [{ name: 'Frozen meals', qty: null, note: null }].map((it) => ({ ...raw.map[3].items[0], ...it })) };
  const plan = validated(raw);
  assert.ok(plan.map[3].items.some((it) => /ice cream/i.test(it.name)), 'ice cream is in the freezer drawer');
  assert.ok(!plan.map[0].items.some((it) => /ice cream/i.test(it.name)));
});

test('one jar the photos saw once is planned on one rack, not two', () => {
  const plan = validated();
  const salsa = names(plan).filter((n) => /salsa/i.test(n));
  const pepper = names(plan).filter((n) => /pepperoncini/i.test(n));
  assert.deepEqual(salsa, ["Mateo's medium salsa"]);
  assert.deepEqual(pepper, ['Cento pepperoncini']);
  assert.ok(!/salsa/i.test(plan.map[8].zone), 'the right bottom rack no longer names salsa');
  assert.match(prompt, /Place each thing once/);
});

test('two of a thing the photos counted stay where the model put them', () => {
  const scan = structuredClone(SCAN_1216);
  scan.items.find((it) => /salsa/i.test(it.name)).count = 2;
  const plan = validated(PLAN_1216, { scan });
  assert.equal(names(plan).filter((n) => /salsa/i.test(n)).length, 2);
});

test('no raw-meat note in a fridge with no meat in the photos or the answers', () => {
  const plan = validated();
  assert.ok(!plan.safetyNotes.some((n) => /raw meat/i.test(n)));
  assert.match(prompt, /When there is none, say nothing about raw meat or fish/);
});

test('the raw-meat note stays when the user keeps raw meat there', () => {
  const plan = validated(PLAN_1216, { scan: SCAN_1216, categories: ['Raw meat & fish'], categoriesTouched: true });
  assert.ok(plan.safetyNotes.some((n) => /raw meat/i.test(n)));
});

/* ---------- 6. Wine rack and freezer contents ---------- */

test('the contents step asks about the freezer when the photos did not show it', () => {
  withState({ space: 'fridge', scan: { items: [] }, cats: ['Leftovers', 'Drinks'] }, () => assert.equal(freezerUnasked(), true));
  withState({ space: 'fridge', scan: { items: [] }, cats: ['Leftovers', 'Frozen meals'] }, () => assert.equal(freezerUnasked(), false));
  withState({ space: 'fridge', scan: null, cats: [] }, () => assert.equal(freezerUnasked(), false), 'no photo read, nothing to say');
  withState({ space: 'pantry', scan: { items: [] }, cats: [] }, () => assert.equal(freezerUnasked(), false));
  assert.match(prompt, /built-in bottle or wine rack/);
});

/* ---------- The 12-17 re-run: what PR 296 did not fix ---------- */

const rerun = () => validated(PLAN_1217, { scan: SCAN_1217, categories: PLAN_1217.categories, categoriesTouched: true });

test('a built-in wine rack is named on its shelf, not offered as a thing to place', () => {
  const plan = rerun();
  assert.deepEqual((plan.spotted || []).map((s) => s.name), ['Takeout sauce cups'], 'the sauce cups stay a chip');
  assert.match(plan.map[3].zone, /Wine rack/);
  assert.match(prompt, /Never list a built-in part of the appliance/);
});

test('an organizer is not listed as a thing stored', () => {
  const plan = rerun();
  assert.ok(!names(plan).some((n) => /clear bin/i.test(n)), 'the clear bin is not an item');
  assert.ok(!/clear bin/i.test(plan.map[1].zone), 'nor a zone part');
  assert.ok(names(plan).includes('Takeout containers (leftovers)'), 'what it holds stays');
  const raw = structuredClone(PLAN_1216);
  raw.map[0].items.push({ name: 'Rack of lamb', size: 'm', flags: [] }, { name: 'Bins of string cheese', size: 's', flags: [] });
  const kept = names(validated(raw));
  assert.ok(kept.includes('Rack of lamb') && kept.includes('Bins of string cheese'), 'a thing named with "of" stays');
});

test('eggs leave the crisper for a main shelf, never the raw-meat one', () => {
  const plan = rerun();
  const where = plan.map.find((r) => r.items.some((it) => /^eggs$/i.test(it.name)));
  assert.ok(where, 'eggs are still planned');
  assert.equal(where.level, 'Top shelf: dairy');
  assert.ok(!plan.map[4].items.some((it) => /eggs/i.test(it.name)));
  assert.match(prompt, /eggs stay in their carton on a main shelf/);
});

test('a fridge read keeps the door-bin count and the analysis is told it', () => {
  const fresh = normalizeScan({ ...SCAN_1217, doorBins: 6, bottleRack: { shelf: 2 } }, FRIDGE_OPTS);
  assert.equal(fresh.doorBins, 6);
  assert.deepEqual(fresh.bottleRack, { shelf: 2 });
  assert.equal(normalizeScan(SCAN_1216, FRIDGE_OPTS).doorBins, 6, 'an older read that filed them as door racks still counts them');
  const ctx = withState({ scan: fresh, space: 'fridge' }, () => buildAnalysisContext());
  assert.equal(ctx.scan.doorBins, 6, 'the client sends it');
  const block = untrustedContextBlock(ctx);
  assert.match(block, /Built into the appliance, not organizers they own: 6 door bins across the doors; a wine or bottle rack at shelf 2/);
  assert.match(prompt, /give each bin its own row while the row limit allows/);
  const scanFn = readFileSync(new URL('../supabase/functions/scan-space/index.ts', import.meta.url), 'utf8');
  assert.match(scanFn, /"doorBins": number\|null/);
});

/* ---------- Re-run 2 (12-18): beer twice, ice cream chip, invented group ---------- */

const rerun2 = (plan = PLAN_1218) => validated(plan, { scan: SCAN_1218, categories: plan.categories, categoriesTouched: true });

test('the same thing under the same name sits on one fridge row, the one that fits it', () => {
  const plan = rerun2();
  const beer = plan.map.flatMap((r, i) => r.items.filter((it) => /beer/i.test(it.name)).map(() => i));
  assert.deepEqual(beer, [2], 'beer bottles stay on the bottle rack only');
  assert.ok(!/beer/i.test(plan.map[7].zone), 'the door bin no longer names beer');
  assert.ok(plan.map[7].items.some((it) => it.name === 'Canned drink'), 'the rest of the bin stays');
  assert.match(prompt, /In a fridge that holds even when there are several of it/);
});

test('a pantry may keep one name on two shelves', () => {
  const raw = structuredClone(PLAN_1218);
  raw.layout = { type: 'shelves', sections: [] };
  raw.spaceType = 'Pantry';
  const r = validatePlan(raw, {});
  assert.ok(r.ok, r.errors.join('; '));
  assert.equal(r.value.map.flatMap((row) => row.items).filter((it) => it.name === 'Beer bottles').length, 2);
});

test('a frozen thing in spotted points at the freezer row, not the top shelf', () => {
  const plan = rerun2();
  const ice = (plan.spotted || []).find((s) => /ice cream/i.test(s.name));
  assert.ok(ice, 'the chip stays');
  assert.equal(ice.row, 10, 'tapping it places it in the freezer drawer');
  assert.ok(plan.spotted.some((s) => s.name === 'Takeout sauce cups' && s.row === 1), 'other chips keep their row');
  assert.match(prompt, /Frozen food seen in the photos is placed on the freezer row, not left in spotted/);
});

test('a frozen thing in spotted leaves the list when the fridge plan has no freezer', () => {
  const raw = structuredClone(PLAN_1218);
  raw.map = raw.map.slice(0, 10);
  raw.geometry = { ...raw.geometry, shelfCount: 10, shelfYFracs: raw.geometry.shelfYFracs.slice(0, 10) };
  raw.layout = { ...raw.layout, sections: raw.layout.sections.filter((s) => s.id !== 'freezer') };
  const plan = rerun2(raw);
  assert.ok(!(plan.spotted || []).some((s) => /ice cream/i.test(s.name)));
  assert.ok(plan.safetyNotes.some((n) => /ice cream.*freezer/i.test(n)));
});

test('the analysis is told to use the names the photos and answers give', () => {
  assert.match(prompt, /Never invent a group label for things nobody named, like "Bread spreads"/);
});
