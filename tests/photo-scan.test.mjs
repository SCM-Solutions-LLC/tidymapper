import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeScan, scanContextLines, containerLabel, SCAN_ITEMS_MAX, impliedCategories, petsFromScan, stylesFromScan } from '../supabase/functions/_shared/scanSchema.js';
import { buildContext } from '../supabase/functions/_shared/promptContext.js';
import { validatePlan, placeSpottedHazards, hazardFlagFor } from '../supabase/functions/_shared/planSchema.js';
import { state, resetWizardAnswers } from '../js/state.js';
import { applyScanAnswers, retractScanAnswers, WIZARD_STEPS } from '../js/screens/wizard.js';
import { FLOW, FLOW_SCREENS } from '../js/router.js';
import { buildAnalysisContext } from '../js/plan.js';
import { dimsMeasured } from '../js/wizard-data.js';

/* The quick photo read (2026-12-12). Saawan tested a real pantry and found the
   plan read like a template: every question before the analysis was the same
   fixed list for everyone, because the photos were only read after Review.
   The photos now come second and are read straight away; these tests hold the
   rules for what that read may fill in, and the safety repair found in the
   same plan. */

const PANTRY = { setups: ['cabinet', 'reachin', 'walkin', 'lshape', 'butler'],
  categories: ['Dry goods & grains', 'Canned goods', 'Snacks', 'Breakfast', 'Baking', "Kids' snacks"] };

/* ---------- the cleaner ---------- */

test('a scan keeps what the steps can use and drops what they cannot', () => {
  const scan = normalizeScan({
    seenSetup: 'walkin',
    shelfCount: 6,
    size: { w_in: 60, h_in: 96, d_in: 48 },
    containers: [{ type: 'basket', count: 3 }, { type: 'basket', count: 9 }, { type: 'spaceship', count: 1 }, { type: 'turntable' }],
    categories: ['canned goods', 'Snacks', 'Cereal boxes'],
    items: [
      { name: 'Dog food bin', shelf: 5, count: 1, flags: ['heavy'] },
      { name: 'Red item', shelf: 2 },
      { name: 'Bleach', shelf: 5, flags: ['chemical', 'explosive'] },
      { name: 'dog food bin', shelf: 5 },
      { name: 'Black beans (cans)', shelf: 9, count: 6 },
    ],
  }, PANTRY);
  assert.equal(scan.seenSetup, 'walkin');
  assert.equal(scan.shelfCount, 6);
  assert.deepEqual(scan.size, { w_in: 60, h_in: 96, d_in: 48 });
  // One entry per type, the first wins; unknown types go; a missing count is one.
  assert.deepEqual(scan.containers, [{ type: 'basket', count: 3 }, { type: 'turntable', count: 1 }]);
  // Chips come back in the step's own spelling; one the step does not offer goes.
  assert.deepEqual(scan.categories, ['Canned goods', 'Snacks']);
  // A colour-and-position name and a duplicate go; a shelf the space lacks becomes unknown.
  assert.deepEqual(scan.items.map((i) => i.name), ['Dog food bin', 'Bleach', 'Black beans (cans)']);
  assert.deepEqual(scan.items[1].flags, ['chemical']);
  assert.equal(scan.items[2].shelf, null);
  assert.equal(scan.items[2].count, 6);
});

test('a setup the step does not offer, a size out of bounds and a junk answer read as nothing', () => {
  const scan = normalizeScan({ seenSetup: 'spaceship', shelfCount: 40, size: { w_in: 2000, h_in: 80, d_in: 16 } }, PANTRY);
  assert.equal(scan.seenSetup, null);
  assert.equal(scan.shelfCount, null);
  assert.equal(scan.size, null);
  assert.deepEqual(normalizeScan(null), { seenSetup: null, shelfCount: null, size: null, containers: [], categories: [], items: [] });
  const many = normalizeScan({ items: Array.from({ length: 80 }, (_, i) => ({ name: `Jar ${i}` })) });
  assert.equal(many.items.length, SCAN_ITEMS_MAX);
});

test('the analysis is told what was seen, with shelves, and what they already own', () => {
  const ctx = buildContext({
    scan: { items: [{ name: 'Dog food bin', shelf: 5, count: 1, flags: ['heavy'] }, { name: 'Black beans (cans)', shelf: 2, count: 6, flags: [] }] },
    owned: [{ type: 'basket', count: 3 }, { type: 'flamethrower', count: 1 }],
    detected: ['should not appear'],
  });
  assert.match(ctx, /Dog food bin \(shelf 5\) \[heavy\]/);
  assert.match(ctx, /6x Black beans \(cans\) \(shelf 2\)/);
  assert.match(ctx, /already have: 3 baskets\./);
  assert.doesNotMatch(ctx, /flamethrower|should not appear/);
  assert.equal(containerLabel('box', 1), '1 box');
  assert.deepEqual(scanContextLines(normalizeScan({})), []);
});

/* ---------- what the read may fill in ---------- */

function freshPantry() {
  resetWizardAnswers(state);
  state.space = 'pantry';
  state.setup = 'cabinet';
  state.setupLabel = 'Cabinet';
  state.dimsFt = { w: 3, h: 7, d: 2 };
  state.dims = { w_in: 36, h_in: 84, d_in: 24, shelves: null, measured: false };
}

const SCAN = normalizeScan({
  seenSetup: 'walkin', shelfCount: 6, size: { w_in: 62, h_in: 96, d_in: 50 },
  containers: [{ type: 'basket', count: 3 }], categories: ['Snacks', 'Canned goods'],
  items: [{ name: 'Dog food bin', shelf: 5 }],
}, PANTRY);

test('an untouched wizard takes the setup, the size, the shelves, the chips and the organizers', () => {
  freshPantry();
  applyScanAnswers(SCAN);
  assert.equal(state.setup, 'walkin');
  assert.equal(state.setupTouched, false, 'the photos pick a preselection, not an answer');
  assert.deepEqual(state.dimsFt, { w: 5.25, h: 8, d: 4.25 });
  assert.equal(state.dims.shelves, 6);
  assert.equal(dimsMeasured(state.dims, state.setup), false, 'an estimate is never a measurement');
  assert.equal(state.dimsFromScan, true);
  assert.deepEqual(state.cats, ['Snacks', 'Canned goods']);
  assert.equal(state.catsTouched, false);
  assert.deepEqual(state.owned, [{ type: 'basket', count: 3 }]);
  assert.deepEqual(state.detected, ['Dog food bin']);
  const ctx = buildAnalysisContext();
  assert.deepEqual(ctx.owned, [{ type: 'basket', count: 3 }]);
  assert.equal(ctx.scan.items[0].name, 'Dog food bin');
  assert.equal(ctx.dimsMeasured, false);
});

test('answers the user gave stay theirs when a read lands', () => {
  freshPantry();
  state.setup = 'reachin'; state.setupLabel = 'Reach-in'; state.setupTouched = true;
  state.dimsFt = { w: 4, h: 7, d: 1.5 };
  state.dims = { w_in: 48, h_in: 84, d_in: 18, shelves: null, measured: true };
  state.cats = ['Baking']; state.catsTouched = true;
  state.owned = []; state.ownedTouched = true;
  applyScanAnswers(SCAN);
  assert.equal(state.setup, 'reachin');
  assert.deepEqual(state.dimsFt, { w: 4, h: 7, d: 1.5 });
  assert.equal(state.dims.shelves, null);
  assert.equal(state.dimsFromScan, false);
  assert.deepEqual(state.cats, ['Baking']);
  assert.deepEqual(state.owned, []);
  assert.equal(state.scan, SCAN, 'the read is still kept for the analysis');
});

/* ---------- the live run on Saawan's real pantry, 12-14 ---------- */

test('a thing the read named ticks its chip, but never the kids\' one', () => {
  const scan = normalizeScan({ categories: ['Snacks'], items: [{ name: 'Cereal boxes' }, { name: 'Iodized salt' }, { name: 'Bag of chips' }] }, PANTRY);
  assert.deepEqual(scan.categories, ['Snacks', 'Breakfast']);
  assert.deepEqual(impliedCategories([{ name: 'Bag of chips' }], ["Kids' snacks", 'Snacks']), ['Snacks']);
  assert.deepEqual(impliedCategories([{ name: 'Water bottle' }], ['Drinks']), [], 'a reusable bottle is not a drink');
});

test('a pet food bin in the photos adds a pet until the household step is answered', () => {
  assert.deepEqual(petsFromScan({ items: [{ name: 'Pet food bin' }] }), ['Other']);
  assert.deepEqual(petsFromScan({ items: [{ name: 'Dog treats' }, { name: 'Cat litter' }] }), ['Dog', 'Cat']);
  /* A generic word is not a pet (2026-12-15): treats and litter are as often
     the family's own snacks and rubbish, and hot dog buns are bread. A pet
     changes where the bleach goes, so only a named animal adds one. */
  for (const name of ['Treats', 'Litter', 'Hot dog buns', 'Cat tongue cookies']) {
    assert.deepEqual(petsFromScan({ items: [{ name }] }), [], name);
  }

  freshPantry();
  applyScanAnswers(normalizeScan({ items: [{ name: 'Pet food bin' }] }, PANTRY));
  assert.equal(state.household.petCount, 1);
  assert.equal(state.household.pets.present, 'yes');
  assert.deepEqual(state.household.pets.types, ['Other']);
  assert.equal(state.petsFromScan, true);
  assert.equal(buildAnalysisContext().household.pets.present, true);

  freshPantry();
  state.householdTouched = true;
  applyScanAnswers(normalizeScan({ items: [{ name: 'Pet food bin' }] }, PANTRY));
  assert.equal(state.household.petCount, 0, 'they said no pets');
});

test('jars and baskets on the shelves pick the matching style until one is chosen', () => {
  const pantryStyles = ['Clear containers', 'Baskets & bins', 'Labeled everything', 'Keep it simple'];
  assert.deepEqual(stylesFromScan({ containers: [{ type: 'jar', count: 12 }, { type: 'basket', count: 3 }] }, pantryStyles), ['Clear containers', 'Baskets & bins']);
  assert.deepEqual(stylesFromScan({ containers: [{ type: 'jar', count: 2 }] }, pantryStyles), []);

  freshPantry();
  applyScanAnswers(normalizeScan({ containers: [{ type: 'jar', count: 12 }] }, PANTRY));
  assert.deepEqual(state.styles, ['Clear containers']);

  freshPantry();
  state.styles = ['Keep it simple']; state.stylesTouched = true;
  applyScanAnswers(normalizeScan({ containers: [{ type: 'jar', count: 12 }] }, PANTRY));
  assert.deepEqual(state.styles, ['Keep it simple']);
});

test('a walk-in or L-shape is never sized from one shelf board\'s depth', () => {
  freshPantry();
  applyScanAnswers(normalizeScan({ seenSetup: 'lshape', size: { w_in: 72, h_in: 84, d_in: 15 } }, PANTRY));
  assert.equal(state.setup, 'lshape');
  assert.deepEqual(state.dimsFt, { w: 6, h: 7, d: 5 }, 'the card depth, not 1.25 ft');

  freshPantry();
  applyScanAnswers(normalizeScan({ seenSetup: 'reachin', size: { w_in: 60, h_in: 84, d_in: 15 } }, PANTRY));
  assert.equal(state.dimsFt.d, 1.25, 'a reach-in really can be that shallow');
});

test('photos come second, before the questions the read answers', () => {
  assert.deepEqual(WIZARD_STEPS.slice(0, 4), ['space', 'capture', 'setup', 'measure']);
  assert.deepEqual(FLOW.slice(1, 5), ['space', 'capture', 'setup', 'measure']);
  // Back and Continue agree with the order, every step.
  for (let i = 0; i < WIZARD_STEPS.length - 1; i++) {
    assert.equal(FLOW_SCREENS[WIZARD_STEPS[i]].next, WIZARD_STEPS[i + 1]);
    assert.equal(FLOW_SCREENS[WIZARD_STEPS[i + 1]].back, WIZARD_STEPS[i]);
  }
});

test('the scan function is declared, and runs with its own rate limit', () => {
  const toml = fs.readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8');
  assert.match(toml, /\[functions\.scan-space\]\s*\nverify_jwt = false/);
  const fn = fs.readFileSync(new URL('../supabase/functions/scan-space/index.ts', import.meta.url), 'utf8');
  assert.match(fn, /checkAndLog\(admin, 'scan-space'/);
  assert.match(fn, /normalizeScan\(/);
});

/* ---------- the safety repair ---------- */

/* The plan from Saawan's friend's pantry (2026-12-12), reduced to the rows that
   matter: a toddler in the house, and the model listed cleaning and medicine
   bottles it saw on the kids' bottom shelf under "spotted" and planned
   neither. */
function toddlerPlan() {
  const row = (shelfIndex, level, zone, items, safety = { flag: null, why: null }) =>
    ({ level, icon: 'middle', zone, why: 'Keeps like with like.', shelfIndex, safety, items, eye: shelfIndex === 1 });
  return {
    spaceType: 'Pantry',
    summary: 'A walk-in pantry with mixed snacks and dry goods.',
    map: [
      row(0, 'Overhead shelf', 'Picnic basket · Lunch bags', [{ name: 'Picnic basket', size: 'l', flags: [] }]),
      row(1, 'Top shelf', 'Granola bars · Crackers', [{ name: 'Granola bars', size: 'm', flags: [] }]),
      row(2, 'Second shelf', 'Sauces · Baking', [{ name: 'Baking boxes', size: 'm', flags: [] }]),
      row(3, 'Bottom shelf', "Kids' snacks", [{ name: "Kids' snack packs", size: 'm', flags: ['kid-frequent'] }],
        { flag: 'kid-safe', why: 'Snacks sit low so your toddler can reach them without climbing.' }),
    ],
    geometry: { unit: 'in', width: 60, height: 96, depth: 48, shelfCount: 4, shelfYFracs: [0.1, 0.35, 0.6, 0.85], estimated: true },
    steps: Array.from({ length: 7 }, (_, i) => ({ task: `Sort shelf ${i + 1}`, time: '10 min', why: 'Keeps the zones clear.' })),
    productNeeds: [],
    spotted: [{ name: 'Cleaning and medicine bottles', row: 3 }, { name: 'Pet medication syringes', row: 3 }, { name: 'Superman toaster toy', row: 0 }],
  };
}
const toddlerHome = { effort: 'Weekend project', categories: ['Snacks'], categoriesTouched: true,
  household: { kids: { present: true, ageYears: { min: 2, max: 2 } }, pets: { present: true } } };

test('cleaning products and medicine the model only "spotted" are moved up and flagged', () => {
  const v = validatePlan(toddlerPlan(), toddlerHome);
  assert.equal(v.ok, true, v.errors.join('\n'));
  const top = v.value.map.find((r) => r.shelfIndex === 0);
  assert.deepEqual(top.items.filter((i) => i.flags.includes('chemical') || i.flags.includes('sharp')).map((i) => i.name),
    ['Cleaning and medicine bottles', 'Pet medication syringes']);
  assert.equal(top.items.find((i) => i.name === 'Pet medication syringes').flags.includes('sharp'), true, 'a syringe is a needle');
  /* The household has a pet of no named type, which counts as a climber
     (hazards.js householdRisk): height is not a barrier, so the row asks
     for a latch rather than claiming "keep high" is enough. */
  assert.equal(top.safety.flag, 'lock-or-latch');
  assert.match(top.safety.why, /add a latch/i, 'the why recommends a latch; it does not say one exists');
  assert.ok(top.safety.why);
  // Not left on the kids' shelf, and no longer offered as a chip.
  assert.equal(v.value.map.find((r) => r.shelfIndex === 3).items.some((i) => i.flags.includes('chemical')), false);
  assert.deepEqual(v.value.spotted.map((s) => s.name), ['Superman toaster toy']);
});

test('with no row above a child\'s reach, the row they go on is latched', () => {
  const plan = toddlerPlan();
  plan.geometry.height = 40;   // a low cabinet: every row is under 48in
  placeSpottedHazards(plan, toddlerHome);
  const top = plan.map[0];
  assert.equal(top.safety.flag, 'lock-or-latch');
  assert.equal(validatePlan(plan, toddlerHome).ok, true);
});

test('food is not mistaken for a hazard', () => {
  assert.equal(hazardFlagFor('Cooking spray'), null);
  assert.equal(hazardFlagFor('Hot sauce'), null);
  assert.equal(hazardFlagFor('Kitchen knives'), 'sharp');
  assert.equal(hazardFlagFor('Vitamins'), 'chemical');
});

/* The deploy copies only the shared modules the browser imports, by name
   (scripts/build-site.sh). A new browser import from _shared that the script
   does not copy is a 404 on production only, and the whole app fails to boot. */
test('every shared module the browser imports is copied into the deploy', () => {
  const build = fs.readFileSync('scripts/build-site.sh', 'utf8');
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (
    e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith('.js') ? [`${dir}/${e.name}`] : []));
  const shared = new Set();
  for (const f of walk('js')) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/from\s+'[^']*supabase\/functions\/_shared\/([\w.-]+\.js)'/g)) shared.add(m[1]);
  }
  assert.ok(shared.has('scanSchema.js'), 'the browser imports the scan cleaner');
  for (const name of shared) assert.ok(build.includes(`_shared/${name}`), `${name} is imported by the browser but not copied by build-site.sh`);
});

/* ---------- round 2 (12-15): one space, several photos ---------- */

/* Two photos of one walk-in show the same shelves. The read listed things
   twice under two names and summed nothing in a way the user could see:
   "Black beans (cans)" and "Canned black beans" are one thing, counted once
   (photos overlap, so the larger count, never the sum), with every flag. */
test('the same thing seen in two photos is one item, never two', () => {
  const s = normalizeScan({ shelfCount: 6, items: [
    { name: 'Black beans (cans)', count: 4, shelf: 3, flags: [] },
    { name: 'Canned black beans', count: 6, shelf: 3, flags: ['heavy'] },
    { name: 'Onions', count: null, shelf: 5, flags: [] },
    { name: 'onion', count: 3, shelf: null, flags: [] },
    { name: 'Peanut butter', count: 1, shelf: 1, flags: [] },
    { name: 'Peanut butter jar', count: 1, shelf: 1, flags: [] },
  ] }, PANTRY);
  assert.deepEqual(s.items.map((i) => i.name), ['Black beans (cans)', 'Onions', 'Peanut butter']);
  assert.equal(s.items[0].count, 6);
  assert.deepEqual(s.items[0].flags, ['heavy']);
  assert.equal(s.items[1].count, 3);
  assert.equal(s.items[1].shelf, 5);
});

/* Number(null) is 0, so an item the read placed on no shelf was put on the
   top shelf, and the plan was told it sits there now. */
test('an item with no shelf stays on no shelf, never the top one', () => {
  const s = normalizeScan({ shelfCount: 5, items: [{ name: 'Onions', shelf: null, flags: [] }, { name: 'Rice', flags: [] }] }, PANTRY);
  assert.deepEqual(s.items.map((i) => i.shelf), [null, null]);
});

test('the very same name on two different shelves or walls is two things (2026-12-15)', () => {
  /* The merge used to accept any copy with the same name wherever it sat,
     so "Paper towels" on the top shelf and "Paper towels" on the floor
     became one entry, and an L-shaped pantry's shelf 2 on each wall merged. */
  const s = normalizeScan({ shelfCount: 5, items: [
    { name: 'Paper towels', count: 2, shelf: 0, flags: [] },
    { name: 'Paper towels', count: 6, shelf: 4, flags: [] },
    { name: 'Rice', count: 1, shelf: 2, wall: 'left', flags: [] },
    { name: 'Rice', count: 1, shelf: 2, wall: 'back', flags: [] },
    { name: 'Rice', count: 2, shelf: 2, wall: 'back', flags: [] },
  ] }, PANTRY);
  assert.deepEqual(s.items.map((i) => [i.name, i.shelf, i.wall || null, i.count]),
    [['Paper towels', 0, null, 2], ['Paper towels', 4, null, 6], ['Rice', 2, 'left', 1], ['Rice', 2, 'back', 2]]);
});

test('a reworded copy with no shelf is kept, not merged on a guess; a merge records the names it absorbed', () => {
  const s = normalizeScan({ shelfCount: 5, items: [
    { name: 'Black beans (cans)', count: 4, shelf: 3, flags: [] },
    { name: 'Canned black beans', count: null, shelf: null, flags: [] },
    { name: 'Canned black beans', count: 6, shelf: 3, flags: [] },
  ] }, PANTRY);
  assert.deepEqual(s.items.map((i) => [i.name, i.shelf]), [['Black beans (cans)', 3], ['Canned black beans', null]]);
  assert.deepEqual(s.items[0].seenAs, ['Canned black beans'], 'lineage for the scorer');
  assert.equal(s.items[0].count, 6, 'overlapping photos: the larger count, never the sum');
});

test('an item the model marks as partly seen stays marked, and the plan is told so', () => {
  const s = normalizeScan({ shelfCount: 3, items: [{ name: 'Olive oil', shelf: 1, uncertain: true, flags: [] }] }, PANTRY);
  assert.equal(s.items[0].uncertain, true);
  assert.match(scanContextLines(s)[0], /Olive oil \(shelf 1\) \(partly seen, not sure\)/);
});

test('the same name on two different shelves is two things, kept apart', () => {
  // Round 2, C01: boxes of cereal on one shelf, cereal decanted two shelves down.
  const s = normalizeScan({ shelfCount: 5, items: [
    { name: 'Cereal boxes', count: 2, shelf: 1, flags: [] },
    { name: 'Cereal', count: 1, shelf: 3, flags: [] },
  ] }, PANTRY);
  assert.deepEqual(s.items.map((i) => [i.name, i.shelf]), [['Cereal boxes', 1], ['Cereal', 3]]);
});

test('different things that share a word stay apart', () => {
  const s = normalizeScan({ items: [
    { name: 'Peanut butter', flags: [] }, { name: 'Almond butter', flags: [] },
    { name: 'Brown rice', flags: [] }, { name: 'White rice', flags: [] },
  ] }, PANTRY);
  assert.equal(s.items.length, 4);
});

/* 12-14 live test: the read listed "Spice rack" as a thing on a shelf, so the
   plan shelved an organizer the user owns. Organizer-only names become the
   containers they are; names that say what is inside stay items. */
test('an organizer named as an item becomes a container the user owns', () => {
  const s = normalizeScan({ shelfCount: 6, containers: [{ type: 'jar', count: 12 }], items: [
    { name: 'Spice rack', count: 1, flags: [] },
    { name: 'Glass jars', count: 15, flags: ['fragile'] },
    { name: 'Can rack', count: 1, flags: [] },
    { name: 'Woven baskets', count: 3, flags: [] },
    { name: 'Jars of lentils', count: 4, flags: [] },
    { name: 'Glass jars (dry goods)', count: 6, flags: [] },
    { name: 'Dog food bin', count: 1, flags: [] },
  ] }, PANTRY);
  assert.deepEqual(s.items.map((i) => i.name), ['Jars of lentils', 'Glass jars (dry goods)', 'Dog food bin']);
  const owned = Object.fromEntries(s.containers.map((c) => [c.type, c.count]));
  assert.deepEqual(owned, { jar: 15, 'shelf-riser': 1, 'can-riser': 1, basket: 3 });
});

test('the read is told the photos are one space and organizers are not items', () => {
  const fn = fs.readFileSync(new URL('../supabase/functions/scan-space/index.ts', import.meta.url), 'utf8');
  assert.match(fn, /same space from a different angle/);
  assert.match(fn, /never add counts up across photos/);
  assert.match(fn, /Organizers \(racks[^)]*\) go in "containers", never in "items"/);
  // Round 2: both models typed a wire can rack on a shelf as a door rack.
  assert.match(fn, /"door-rack" only for a rack that hangs on a door/);
});


/* ---------- photo removal and replacement (2026-12-15) ---------- */

test('removing the photos takes back what they filled in, and only that', () => {
  freshPantry();
  applyScanAnswers(normalizeScan({ seenSetup: 'walkin', shelfCount: 5, size: { w_in: 60, h_in: 96, d_in: 60 },
    containers: [{ type: 'basket', count: 3 }], categories: ['Snacks'],
    items: [{ name: 'Dog food bin', shelf: 4, flags: ['heavy'] }] }, PANTRY));
  assert.equal(state.setup, 'walkin');
  assert.equal(state.household.pets.present, 'yes');
  assert.deepEqual(state.cats, ['Snacks']);
  assert.equal(state.dimsFromScan, true);

  retractScanAnswers();
  assert.equal(state.scan, null);
  assert.equal(state.setup, 'cabinet', 'the preselection comes back');
  assert.equal(state.household.petCount, 0);
  assert.equal(state.household.pets.present, 'no');
  assert.deepEqual(state.cats, []);
  assert.deepEqual(state.owned, []);
  assert.deepEqual(state.detected, []);
  assert.equal(state.dimsFromScan, false);
  assert.equal(buildAnalysisContext().scan, null, 'the analysis is not told about photos that are gone');
});

test('a retraction never takes back an answer the user gave', () => {
  freshPantry();
  applyScanAnswers(normalizeScan({ seenSetup: 'walkin', categories: ['Snacks'],
    items: [{ name: 'Dog food bin', shelf: 4, flags: [] }], containers: [{ type: 'basket', count: 3 }] }, PANTRY));
  state.setup = 'reachin'; state.setupTouched = true;
  state.cats = ['Snacks', 'Baking']; state.catsTouched = true;
  state.owned = [{ type: 'basket', count: 2 }]; state.ownedTouched = true;
  state.householdTouched = true;
  retractScanAnswers();
  assert.equal(state.setup, 'reachin');
  assert.deepEqual(state.cats, ['Snacks', 'Baking']);
  assert.deepEqual(state.owned, [{ type: 'basket', count: 2 }]);
  assert.equal(state.household.pets.present, 'yes', 'they kept the pet on the household step');
});

test('a newer read replaces an older one: a pet from removed photos does not outlive them', () => {
  freshPantry();
  applyScanAnswers(normalizeScan({ items: [{ name: 'Cat food', shelf: 2, flags: [] }] }, PANTRY));
  assert.equal(state.household.pets.present, 'yes');
  applyScanAnswers(normalizeScan({ items: [{ name: 'Rice', shelf: 2, flags: [] }] }, PANTRY));
  assert.equal(state.household.pets.present, 'no');
  assert.deepEqual(state.detected, ['Rice']);
});

test('a reset wizard is not restored from an old read', () => {
  freshPantry();
  applyScanAnswers(normalizeScan({ categories: ['Snacks'], items: [{ name: 'Rice', shelf: 2, flags: [] }] }, PANTRY));
  freshPantry();   // a new space: state.scan is cleared
  state.cats = ['Baking'];
  applyScanAnswers(normalizeScan({ items: [{ name: 'Flour', shelf: 2, flags: [] }] }, PANTRY));
  assert.ok(!state.cats.includes('Snacks'), 'the old read\'s chips did not come back');
});

test('the photo step reuses a read for the same photos, retracts on removal and on a failed newer set', () => {
  const src = fs.readFileSync(new URL('../js/photoScan.js', import.meta.url), 'utf8');
  assert.match(src, /const cached = cachedScan\(key\)/);
  assert.match(src, /remember\(key, scan\)/);
  assert.equal((src.match(/retractScanAnswers\(\)/g) || []).length, 3, 'empty set, empty read, failed newer set');
});
