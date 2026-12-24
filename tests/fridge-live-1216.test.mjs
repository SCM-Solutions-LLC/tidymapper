import test from 'node:test';
import assert from 'node:assert/strict';
import { state, resetWizardAnswers } from '../js/state.js';
import { normalizeAi, buildAnalysisContext } from '../js/plan.js';
import { applyScanAnswers, freezerUnasked } from '../js/screens/wizard.js';
import { normalizeScan, categoryHeldBy, scanContextLines } from '../supabase/functions/_shared/scanSchema.js';
import { validatePlan } from '../supabase/functions/_shared/planSchema.js';
import { applyCategoryEdits } from '../js/personalize.js';
import { readFileSync } from 'node:fs';
import { SETUP_TYPES, SPACE_CFG } from '../js/wizard-data.js';
import { fridgePlan } from '../js/three/fridgePlan.js';
import { PLAN_1216, SCAN_1216, PLAN_1217, SCAN_1217, PLAN_1218, SCAN_1218, PLAN_1224, SCAN_1224, PLAN_RERUN4, SCAN_RERUN4, PLAN_RERUN5, SCAN_RERUN5 } from './fixtures/fridge-1216.mjs';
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

// What a photo of real ice cream gives: a read that is sure of it.
const sureIceCream = { ...SCAN_1216, items: SCAN_1216.items.map(({ uncertain, ...it }) => (/ice cream/i.test(it.name) || !uncertain ? it : { ...it, uncertain })) };

test('frozen food leaves a fridge shelf: with no freezer row it is dropped with a note', () => {
  const plan = validated(PLAN_1216, { scan: sureIceCream });
  assert.ok(!names(plan).some((n) => /ice cream/i.test(n)), 'ice cream is off the top shelf');
  assert.ok(plan.safetyNotes.some((n) => /freezer/i.test(n)), 'a note says where it belongs');
  assert.ok(!/ice cream/i.test(plan.map[0].zone), 'the zone text does not name it either');
  assert.match(prompt, /frozen food .* goes on a freezer row/i, 'the prompt asks for the same');
});

test('frozen food moves to the freezer row when the plan has one', () => {
  const raw = structuredClone(PLAN_1216);
  raw.map[3] = { ...raw.map[3], level: 'Freezer drawer', zone: 'Freezer · Frozen meals', items: [{ name: 'Frozen meals', qty: null, note: null }].map((it) => ({ ...raw.map[3].items[0], ...it })) };
  const plan = validated(raw, { scan: sureIceCream });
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
  assert.equal(ice.row, plan.map.findIndex((r) => r.level === 'Freezer drawer'), 'tapping it places it in the freezer drawer');
  assert.ok(plan.spotted.some((s) => s.name === 'Takeout sauce cups' && s.row === 1), 'other chips keep their row');
  assert.match(prompt, /Frozen food seen in the photos is placed on the freezer row, not left in spotted/);
});

test('a frozen thing in spotted leaves the list when the fridge plan has no freezer', () => {
  const raw = structuredClone(PLAN_1218);
  raw.map = raw.map.slice(0, 10);
  raw.geometry = { ...raw.geometry, shelfCount: 10, shelfYFracs: raw.geometry.shelfYFracs.slice(0, 10) };
  raw.layout = { ...raw.layout, sections: raw.layout.sections.filter((s) => s.id !== 'freezer') };
  raw.categories = raw.categories.filter((c) => !/frozen/i.test(c));   // ticked, they would give it one
  const plan = rerun2(raw);
  assert.ok(!(plan.spotted || []).some((s) => /ice cream/i.test(s.name)));
  assert.ok(plan.safetyNotes.some((n) => /ice cream.*freezer/i.test(n)));
});

test('the analysis is told to use the names the photos and answers give', () => {
  assert.match(prompt, /Never invent a group label for things nobody named, like "Bread spreads"/);
});

/* ---------- Re-run 3 (12-24) ---------- */

const CATS_1224 = ['Leftovers', 'Fresh produce', 'Dairy & eggs', 'Condiments & sauces', 'Drinks', 'Raw meat & fish', 'Frozen meals', 'Frozen vegetables & fruit'];
const rerun3 = (plan = PLAN_1224, scan = SCAN_1224, more = {}) => validated(plan, { scan, categories: CATS_1224, categoriesTouched: true, ...more });
const scanPrompt = readFileSync(new URL('../supabase/functions/scan-space/index.ts', import.meta.url), 'utf8');

test('a shake case misread as ice cream leaves no trace in the plan', () => {
  const plan = rerun3();
  assert.doesNotMatch(JSON.stringify(plan), /ice cream/i);
  assert.equal(plan.steps.length, PLAN_1224.steps.length - 1, 'the step that sent it to the freezer is gone');
  assert.deepEqual(plan.map[plan.map.length - 1].items.map((i) => i.name), ['Frozen meals', 'Frozen vegetables & fruit']);
});

test('a dropped ice cream step never takes the plan under its step minimum', () => {
  const raw = structuredClone(PLAN_1224);
  raw.steps = [...raw.steps.slice(0, 3), raw.steps[7]];
  const plan = rerun3(raw);
  assert.equal(plan.steps.length, 4);
  assert.doesNotMatch(JSON.stringify(plan.steps), /ice cream/i);
});

test('ice cream the photo read is sure of, or the owner listed, or planned in the freezer to begin with, stays', () => {
  const kept = (plan) => plan.map[plan.map.length - 1].items.some((i) => /ice cream/i.test(i.name));
  const sure = structuredClone(SCAN_1224);
  delete sure.items.find((i) => /ice cream/i.test(i.name)).uncertain;
  assert.ok(kept(rerun3(PLAN_1224, sure)));
  assert.ok(kept(rerun3(PLAN_1224, SCAN_1224, { categories: [...CATS_1224, 'Ice cream'] })));
  const raw = structuredClone(PLAN_1224);
  raw.steps.pop();
  assert.ok(kept(rerun3(raw)), 'nothing says it is on a fresh shelf');
});

test('the photo read drops an unsure ice cream on a fridge shelf, and only that', () => {
  const read = (it, opts = FRIDGE_OPTS) => normalizeScan({ shelfCount: 4, items: [{ name: 'Vanilla ice cream box', count: 1, flags: [], ...it }] }, opts).items.length;
  assert.equal(read({ shelf: 0, uncertain: true }), 0);
  assert.equal(read({ shelf: null, door: 'left top', uncertain: true }), 0);
  assert.equal(read({ shelf: 0 }), 1, 'sure of it');
  assert.equal(read({ shelf: null, uncertain: true }), 1, 'no fresh shelf named: it may be the freezer');
  assert.equal(read({ shelf: 0, uncertain: true }, { space: 'pantry' }), 1);
  assert.match(scanPrompt, /protein shakes/i);
});

test('the photo read says which door bin a thing is in, and the analysis is told', () => {
  const scan = normalizeScan({ shelfCount: 4, items: [
    { name: 'Ketchup', shelf: null, door: 'right bottom', count: 1, flags: [] },
    { name: 'Hot sauce', shelf: null, door: 'left middle', count: 1, flags: [] },
    { name: 'Hot sauce', shelf: null, door: 'right bottom', count: 2, flags: [] },
    { name: 'Butter', shelf: null, door: 'somewhere', count: 1, flags: [] },
  ] }, FRIDGE_OPTS);
  assert.deepEqual(scan.items.map((i) => [i.name, i.door]), [['Ketchup', 'right bottom'], ['Hot sauce', 'left middle'], ['Hot sauce', 'right bottom'], ['Butter', undefined]]);
  assert.match(scanContextLines(scan).join(' '), /Ketchup \(right door, bottom bin\)/);
  assert.equal(normalizeScan({ items: [{ name: 'Ketchup', door: 'left top' }] }, { space: 'pantry' }).items[0].door, undefined);
  assert.match(scanPrompt, /"door"/);
});

test('a door bin no row covers gets its own row, with what the photos show in it', () => {
  const plan = rerun3();
  const at = plan.map.findIndex((r) => r.level === 'Right door: bottom bin');
  assert.equal(at, 11, 'after the right door\'s other rows, before the freezer');
  const bin = plan.map[at];
  assert.deepEqual(bin.items.map((i) => i.name).sort(), ['Hot sauce', 'Ketchup']);
  assert.match(bin.zone, /Ketchup/);
  const left = plan.map.filter((r) => /^Left door: (?:middle|bottom)/.test(r.level));
  assert.deepEqual(left.flatMap((r) => r.items.map((i) => i.name)), ['Coffee creamer', 'Pickles/olives jar']);
  for (const r of left) assert.doesNotMatch(r.zone, /ketchup|hot sauce/i, 'the other door no longer names them');
  assert.deepEqual(plan.map[3].items.map((i) => i.name), ['Beer bottles'], 'the bottle rack keeps its bottles');
  // Every index that points at a row still points at the same one.
  assert.deepEqual(plan.map.map((r) => r.shelfIndex), plan.map.map((_, i) => i));
  assert.equal(plan.geometry.shelfCount, 13);
  assert.equal(plan.geometry.shelfYFracs.length, 13);
  assert.deepEqual(plan.layout.sections.map((s) => s.rows), [[0, 1, 2, 3], [4, 5, 12], [6, 7, 8, 9, 10, 11]]);
  assert.deepEqual(plan.steps.find((s) => /condiments/.test(s.task)).rows, [6, 7, 8, 9, 10, 11], 'the door step covers it too');
  assert.match(prompt, /Every bin belongs to a row/);
});

test('with no row left to add, or nothing seen in it, the bin joins the nearest row on its door', () => {
  const empty = structuredClone(SCAN_1224);
  for (const it of empty.items) if (it.door === 'right bottom') delete it.door;
  const plan = rerun3(PLAN_1224, empty);
  assert.equal(plan.map.length, 12);
  assert.equal(plan.map[10].level, 'Right door: middle and bottom bins');
});

test('a fridge whose door rows do not name both doors is left as it is', () => {
  const raw = structuredClone(PLAN_1224);
  raw.map[8].level = 'Door: other bins';
  const plan = rerun3(raw);
  assert.equal(plan.map.length, 11, 'only the left door\'s own two-bin row is divided');
  assert.equal(plan.map[9].level, 'Door: other bins');
});

test('eggs on the map are not offered again, and other things that share a word are', () => {
  assert.equal(rerun3().spotted, undefined);
  const raw = structuredClone(PLAN_1224);
  raw.spotted = [{ name: 'Bread crumbs', row: 2 }, { name: 'Takeout sauce packets', row: 1 }, { name: 'Loose eggs', row: 1 }];
  assert.deepEqual(rerun3(raw).spotted.map((s) => s.name), ['Bread crumbs', 'Takeout sauce packets', 'Loose eggs']);
});

test('a contents chip is not listed beside its own things, and stays when it is all there is', () => {
  const plan = rerun3();
  assert.deepEqual(plan.map[4].items.map((i) => i.name), ['Potatoes', 'Carrots']);
  assert.doesNotMatch(plan.map[4].zone, /fresh produce/i);
  assert.ok(names(plan).includes('Raw meat & fish') && names(plan).includes('Frozen meals'));
  const raw = structuredClone(PLAN_1224);
  raw.map[4].items = raw.map[4].items.slice(2);
  assert.ok(names(rerun3(raw)).includes('Fresh produce'));
});

test('what holds a chip is a thing of that kind, not a word inside another thing', () => {
  assert.ok(categoryHeldBy(['La Croix'], 'Drinks'));
  assert.ok(!categoryHeldBy(['Coffee creamer'], 'Drinks'));
  assert.ok(!categoryHeldBy(['Peanut butter'], 'Dairy & eggs'));
  assert.ok(!categoryHeldBy(['Small sauce cups'], 'Condiments & sauces'));
  assert.ok(!categoryHeldBy(['Frozen vegetables & fruit'], 'Fresh produce'));
  assert.ok(!categoryHeldBy(['Drinks'], 'Drinks'));
});

test('a zone title names what the shelf holds, not the tray it sits in', () => {
  const plan = rerun3();
  assert.equal(plan.map[1].zone, 'Takeout containers · Sauce cups');
  assert.match(plan.map[5].zone, /Raw meat & fish/);
  assert.ok(plan.steps.some((s) => /existing tray/.test(s.task)), 'the step still says what the tray is for');
});

/* ---- re-run 4 (12-23, live, after #317) ---- */
const rerun4 = (plan = PLAN_RERUN4, scan = SCAN_RERUN4) => validated(plan, { scan, categories: CATS_1224, categoriesTouched: true });
const held = (plan, re) => (plan.map.find((r) => re.test(r.level)) || { items: [] }).items.map((i) => i.name);

test('raw meat leaves the crisper row for a drawer of its own', () => {
  const plan = rerun4();
  assert.deepEqual(held(plan, /^Crisper drawer$/), ['Potatoes']);
  const meat = plan.map.find((r) => r.level === 'Second crisper drawer: raw meat only');
  assert.deepEqual(meat.items.map((i) => i.name), ['Raw meat']);
  assert.equal(meat.surface, 'drawer');
  assert.equal(meat.zone, 'Raw meat in a sealed tray');
  const veg = plan.map[meat.shelfIndex - 1];
  assert.equal(veg.zone, 'Potatoes');
  assert.doesNotMatch(veg.why, /meat/i, 'the reason about meat goes with the meat');
  assert.deepEqual(plan.steps.find((s) => /raw meat/.test(s.task)).rows, [meat.shelfIndex]);
  assert.match(prompt, /in a map row of its own that holds nothing else/);
  // The two drawers stand side by side in the drawing.
  const p = fridgePlan({ setup: 'frenchdoor', map: plan.map, layout: plan.layout, width: 36, height: 69, depth: 24 });
  const [a, b] = [p.slots.get(veg.shelfIndex), p.slots.get(meat.shelfIndex)];
  assert.ok(a.y === b.y && a.x < b.x);
});

test('meat that cannot be given a drawer gets a note, and cooked or sliced meat is left alone', () => {
  const one = structuredClone(PLAN_RERUN4);
  one.map[3].level = 'Crisper drawer';
  one.safetyNotes = [];
  const plan = rerun4(one);
  assert.deepEqual(held(plan, /^Crisper drawer$/), ['Potatoes', 'Raw meat']);
  assert.ok(plan.safetyNotes.some((n) => /^Keep raw meat in a sealed tray of its own/.test(n)));
  const deli = structuredClone(PLAN_RERUN4);
  deli.map[3].items[1].name = 'Sliced deli turkey';
  assert.deepEqual(held(rerun4(deli), /^Crisper drawers$/), ['Potatoes', 'Sliced deli turkey']);
});

test('the bottle rack is a row of its own under the shelf the photos show, with no eggs on it', () => {
  const plan = rerun4();
  assert.equal(plan.map[1].level, 'Middle shelf: leftovers');
  assert.equal(plan.map[2].level, 'Bottle rack under the middle shelf');
  assert.deepEqual(plan.map[2].items.map((i) => i.name), ['Modelo Especial cans', 'LaCroix sparkling water']);
  assert.equal(plan.map[2].zone, 'Beer cans · Sparkling water');
  assert.equal(plan.map[3].level, 'Lower shelf');
  assert.deepEqual(plan.map[3].items.map((i) => i.name), ['Eggs']);
  assert.deepEqual(plan.steps.find((s) => /bottle rack/.test(s.task)).rows, [2]);
  assert.deepEqual(plan.steps.find((s) => /wipe the shelves/.test(s.task)).rows, [1, 3], 'a shelf step follows its shelf');
  assert.match(prompt, /never merge it into a shelf's row/);
  // The read did not say which shelf: it goes right after the one it was named with.
  const unsure = rerun4(PLAN_RERUN4, { ...SCAN_RERUN4, bottleRack: { shelf: null } });
  assert.equal(unsure.map[3].level, 'Bottle rack under the lower shelf');
});

test('eggs on a row that is only the rack move to the shelf above it', () => {
  const raw = structuredClone(PLAN_RERUN4);
  raw.map[2].level = 'Bottle rack';
  const plan = rerun4(raw);
  assert.deepEqual(held(plan, /^Bottle rack$/), ['Modelo Especial cans', 'LaCroix sparkling water']);
  assert.ok(held(plan, /^Middle shelf/).includes('Eggs'));
});

test('two door bins in one row get a row each, with something in both', () => {
  const plan = rerun4();
  assert.deepEqual(held(plan, /^Left door: top bin$/), ['Starbucks coffee creamer']);
  assert.deepEqual(held(plan, /^Left door: middle bin$/), ['Hot sauce']);
  assert.equal(plan.map.length, 13);
  assert.deepEqual(plan.map.map((r) => r.shelfIndex), plan.map.map((_, i) => i));
  assert.deepEqual(plan.layout.sections.map((s) => s.rows), [[0, 1, 2, 3], [4, 5, 12], [6, 7, 8], [9, 10, 11]]);
  // The client keeps all thirteen, one to a level.
  const ai = normalizeAi(structuredClone(plan));
  assert.deepEqual(ai.map.map((m) => m.shelfIndex), plan.map.map((r) => r.shelfIndex));
  // One thing cannot fill two bins, so that row stays as it is.
  const one = structuredClone(PLAN_RERUN4);
  one.map[4].items.pop();
  assert.ok(rerun4(one).map.some((r) => r.level === 'Left door: top and middle bins'));
});

test('a thing goes to the door bin the photo read saw it in', () => {
  const raw = structuredClone(PLAN_RERUN4);
  const scan = structuredClone(SCAN_RERUN4);
  scan.items.find((i) => i.name === 'Hot sauce').door = 'left top';
  const plan = rerun4(raw, scan);
  assert.deepEqual(held(plan, /^Left door: top bin$/), ['Hot sauce']);
  assert.deepEqual(held(plan, /^Left door: middle bin$/), ['Starbucks coffee creamer']);
});

test('the step that sorts the door bins covers every bin on both doors', () => {
  const plan = rerun4();
  assert.deepEqual(plan.steps.find((s) => /^Sort door bins/.test(s.task)).rows, [6, 7, 8, 9, 10, 11]);
  const left = structuredClone(PLAN_RERUN4);
  Object.assign(left.steps[6], { task: 'Sort the left door bins', rows: [4, 5] });
  assert.deepEqual(rerun4(left).steps[6].rows, [6, 7, 8], 'a step for one door stays on that door');
});

test('a fridge title drops a part nothing on the row answers to, and the client makes no item of it', () => {
  const plan = rerun4();
  assert.equal(plan.map[0].zone, 'Dairy · Protein shakes');
  const items = (p, i) => normalizeAi(structuredClone(p)).map[i].items.map((x) => x.name);
  assert.deepEqual(items(plan, 0), ['Greek yogurt', 'Shredded cheese', 'Protein shakes']);
  // Something the photos show and the plan placed nowhere is still named.
  const milk = structuredClone(PLAN_RERUN4);
  milk.map[0].zone = 'Dairy · Oat milk';
  const scan = structuredClone(SCAN_RERUN4);
  scan.items.push({ name: 'Oat milk', shelf: 0, count: 1, flags: [] });
  assert.ok(items(rerun4(milk, scan), 0).includes('Oat milk'));
  assert.ok(!items(rerun4(milk), 0).includes('Oat milk'));
});

test('a safety note names the shelf, not what the shelf is for', () => {
  const raw = structuredClone(PLAN_RERUN4);
  raw.map[0].items.push(raw.map[1].items.pop());
  const plan = rerun4(raw);
  assert.ok(plan.safetyNotes.includes('Mustard or mayo jar moved down to the middle shelf, so nothing heavy or breakable sits overhead.'), plan.safetyNotes.join(' | '));
});

/* ---------- Re-run 5 (12-24) ---------- */

const rerun5 = (plan = PLAN_RERUN5, scan = SCAN_RERUN5) => validated(plan, { scan, categories: CATS_1224, categoriesTouched: true });

test('butter in a door bin is not taken for the one jar of peanut butter', () => {
  const plan = rerun5();
  assert.deepEqual(held(plan, /^Right door: top bin$/), ['Butter']);
  assert.ok(names(plan).includes('Peanut butter'));
  // One salsa under two names is still one salsa.
  const twice = structuredClone(PLAN_RERUN5);
  twice.map[7].items.push({ name: 'Salsa jar', size: 's', flags: [] });
  assert.deepEqual(names(rerun5(twice)).filter((n) => /salsa/i.test(n)), ["Mateo's medium salsa"]);
});

test('butter the plan forgot goes back to its bin, though peanut butter is planned', () => {
  const raw = structuredClone(PLAN_RERUN5);
  raw.map[8] = { ...raw.map[8], level: 'Right door: middle bin', zone: "Mateo's medium salsa", items: raw.map[9].items };
  raw.map[9] = { ...raw.map[9], level: 'Right door: bottom bin', zone: 'Beer bottles', items: [raw.map[10].items[0]] };
  raw.map[10] = { ...raw.map[10], level: 'Right door: bottom bin', zone: 'Ketchup', items: [raw.map[10].items[1]] };
  assert.deepEqual(held(rerun5(raw), /^Right door: top bin$/), ['Butter']);
});

test('peanut butter in a two-bin row does not follow the butter the read saw', () => {
  const raw = structuredClone(PLAN_RERUN5);
  raw.map[0].items = raw.map[0].items.filter((i) => i.name !== 'Peanut butter');
  raw.map[8] = { ...raw.map[8], level: 'Right door: top and middle bins', zone: 'Peanut butter · Butter', items: [{ name: 'Peanut butter', size: 's', flags: [] }, ...raw.map[8].items] };
  raw.map[9] = { ...raw.map[9], level: 'Right door: bottom bin' };
  const plan = rerun5(raw);
  assert.deepEqual(held(plan, /^Right door: top bin$/), ['Butter']);
  assert.deepEqual(held(plan, /^Right door: middle bin$/), ['Peanut butter']);
});

test('a bin nothing was seen in shares its neighbour\'s things, so no door bin is empty', () => {
  const plan = rerun5();
  const doors = plan.map.filter((r) => /door:/.test(r.level));
  assert.deepEqual(doors.map((r) => r.level), ['Left door: top bin', 'Left door: middle bin', 'Left door: bottom bin',
    'Right door: top bin', 'Right door: middle bin', 'Right door: bottom bin']);
  assert.ok(doors.every((r) => r.items.length > 0));
  assert.deepEqual(plan.steps.find((s) => /^Sort door bins/.test(s.task)).rows, doors.map((r) => r.shelfIndex));
});

/* ---------- Re-run 6 (12-24) ---------- */

/* What the live site answered: re-run 5's plan with no freezer row, and the
   note that said why. */
const NO_FREEZER_NOTE = 'No frozen food is visible, so the freezer drawer is not planned here.';
const noFreezer = () => {
  const raw = structuredClone(PLAN_RERUN5);
  raw.map.pop();
  raw.steps.pop();
  raw.geometry = { ...raw.geometry, shelfCount: 11, shelfYFracs: raw.geometry.shelfYFracs.slice(0, 11) };
  raw.layout.sections[1].rows = [4, 5];
  raw.safetyNotes = [NO_FREEZER_NOTE, 'Raw meat stays sealed in its own drawer.'];
  return raw;
};
const rerun6 = (raw, more = {}) => validated(raw, { scan: SCAN_RERUN5, categories: CATS_1224, categoriesTouched: true, setup: { id: 'frenchdoor' }, ...more });

test('ticked frozen food gets a freezer row, and the note that denied it goes', () => {
  const plan = rerun6(noFreezer());
  const last = plan.map[plan.map.length - 1];
  assert.equal(last.level, 'Freezer drawer');
  assert.deepEqual(last.items.map((i) => i.name), ['Frozen meals', 'Frozen vegetables & fruit']);
  assert.deepEqual(plan.safetyNotes, ['Raw meat stays sealed in its own drawer.']);
  const filed = plan.layout.sections.filter((s) => s.rows.includes(last.shelfIndex));
  assert.deepEqual(filed.map((s) => s.label), ['Freezer'], 'its own section, not the right door\'s');
  assert.equal(rerun6(noFreezer(), { setup: { id: 'topfreezer' } }).map.at(-1).level, 'Freezer');
});

test('frozen food the plan put on a shelf moves to that new row, once', () => {
  const raw = noFreezer();
  raw.map[1].items.push({ name: 'Frozen meals', size: 'm', flags: [] });
  const plan = rerun6(raw);
  assert.deepEqual(held(plan, /^Freezer drawer$/).sort(), ['Frozen meals', 'Frozen vegetables & fruit']);
  assert.equal(names(plan).filter((n) => n === 'Frozen meals').length, 1);
});

test('no freezer row is made up when no frozen food was ticked, or a second one when there is one', () => {
  const plain = rerun6(noFreezer(), { categories: ['Leftovers', 'Drinks'] });
  assert.ok(!plain.map.some((r) => /freez/i.test(r.level)));
  assert.ok(plain.safetyNotes.includes(NO_FREEZER_NOTE));
  assert.ok(!rerun6(noFreezer(), { categoriesTouched: false }).map.some((r) => /freez/i.test(r.level)));
  assert.equal(rerun6(structuredClone(PLAN_RERUN5)).map.filter((r) => /freez/i.test(r.level)).length, 1);
});

test('the page puts a ticked frozen chip in the freezer, or says where it goes, never on a fridge shelf', () => {
  const without = normalizeAi(rerun6(noFreezer(), { categories: ['Leftovers', 'Drinks'] }));
  applyCategoryEdits(without, CATS_1224, { archetype: 'fridge' });
  assert.ok(!names(without).some((n) => /frozen/i.test(n)));
  assert.equal(without.safetyNotes.filter((n) => /^Keep frozen food in the freezer/.test(n)).length, 1);
  // A freezer row that shares no word with the chip still takes it.
  const raw = structuredClone(PLAN_RERUN5);
  Object.assign(raw.map[11], { zone: 'Ice cubes', items: [{ name: 'Ice cubes', size: 's', flags: [] }] });
  raw.map[3].items.push({ name: 'Freezer bags', size: 's', flags: [] });
  const plan = normalizeAi(rerun6(raw));
  applyCategoryEdits(plan, CATS_1224, { archetype: 'fridge' });
  assert.deepEqual(plan.map.at(-1).items.map((i) => i.name), ['Ice cubes', 'Frozen meals', 'Frozen vegetables & fruit']);
});

test('the analysis is told to plan a freezer for ticked frozen food', () => {
  assert.match(prompt, /When their contents list has frozen food, the plan has a freezer row for it, even when no photo shows the freezer/);
});
