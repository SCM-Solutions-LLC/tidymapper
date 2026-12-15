import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCategoryEdits, includeSpotted, hazardFlagsFor } from '../js/personalize.js';
import { normalizeAi } from '../js/plan.js';
import { SPACE_CFG } from '../js/wizard-data.js';

/* A real plan run at a friend's house (12-12): a reach-in pantry, kids and a
   dog. tests/e2e/friend-pantry.spec.mjs draws it on a phone; these pin the
   plan edits underneath. */

const row = (level, zone, shelfIndex, items, flag = null, surface = 'shelf') => ({
  level, icon: 'middle', zone, why: 'Placed for use.', eye: shelfIndex === 1, shelfIndex, surface,
  safety: { flag, why: flag ? 'For the household.' : null },
  items: items.map((name) => ({ name, size: 'm', flags: [] })),
});

const raw = () => ({
  spaceType: 'Pantry', summary: 'A reach-in pantry.', categories: [],
  map: [
    row('Overhead shelf', 'Picnic basket · Lunch bags', 0, ['Picnic basket', 'Lunch bags'], 'keep-high'),
    row('Top shelf', 'Granola bars · Crackers', 1, ['Granola bars', 'Crackers']),
    row('Third shelf', 'Beans · Lentils · Rice', 2, ['Bean and lentil jars']),
    row("Bottom shelf", "Kids' snack packs", 3, ["Kids' snack packs"], 'kid-safe'),
    row('Floor', 'Dog food bins · Dental chews', 4, ['Dog food bins'], 'lock-or-latch', 'floor'),
  ],
  geometry: { unit: 'in', width: 36, height: 84, depth: 16, shelfCount: 5 },
  steps: [{ task: 'Empty the shelves', time: '10 min', why: 'Start clean.' }],
  spotted: [{ name: 'Cleaning and medicine bottles', row: 3 }, { name: 'Pet medication syringes', row: 4 }, { name: 'Superman toaster toy', row: 3 }],
});

test('a title part no chip covers gets a chip, and one a chip covers does not', () => {
  const plan = normalizeAi(raw());
  const names = (i) => plan.map[i].items.map((it) => it.name);
  assert.deepEqual(names(4), ['Dog food bins', 'Dental chews']);
  // "Beans" and "Lentils" share a word with "Bean and lentil jars"; "Rice" does not.
  assert.deepEqual(names(2), ['Bean and lentil jars', 'Rice']);
  assert.deepEqual(names(1), ['Granola bars', 'Crackers']);
});

test('ticked canned goods go to the beans shelf, and its title names them', () => {
  const plan = applyCategoryEdits(normalizeAi(raw()), ['Snacks', 'Canned goods'], { offered: SPACE_CFG.pantry.categories });
  const holder = plan.map.filter((m) => m.items.some((it) => it.name === 'Canned goods'));
  assert.deepEqual(holder.map((m) => m.lv), ['Third shelf']);
  assert.match(holder[0].zone, /Canned goods$/);
});

test('cleaners, medicine and syringes from the photo go to the keep-high shelf with a hazard flag', () => {
  const plan = normalizeAi(raw());
  includeSpotted(plan, 0, null);
  includeSpotted(plan, 1, null);
  includeSpotted(plan, 2, null);
  const where = (name) => plan.map.filter((m) => m.items.some((it) => it.name === name)).map((m) => m.lv);
  assert.deepEqual(where('Cleaning and medicine bottles'), ['Overhead shelf']);
  assert.deepEqual(where('Pet medication syringes'), ['Overhead shelf']);
  assert.deepEqual(where('Superman toaster toy'), ['Bottom shelf'], 'a harmless thing still goes where it was seen');
  const flags = (name) => plan.map[0].items.find((it) => it.name === name).flags;
  assert.deepEqual(flags('Cleaning and medicine bottles'), ['chemical']);
  assert.deepEqual(flags('Pet medication syringes'), ['chemical', 'sharp']);
});

test('with no keep-high shelf, a hazard goes to the top shelf and the shelf is marked keep high', () => {
  const r = raw();
  r.map[0].safety = { flag: null, why: null };
  const plan = normalizeAi(r);
  includeSpotted(plan, 0, null);
  assert.equal(plan.map[0].items.at(-1).name, 'Cleaning and medicine bottles');
  assert.equal(plan.map[0].safety.flag, 'keep-high');
});

test('an overhead rack takes no hazard at all, and says where it goes instead', () => {
  const plan = normalizeAi(raw());
  includeSpotted(plan, 0, null, { archetype: 'overhead-rack' });
  assert.equal(plan.map.flatMap((m) => m.items).some((it) => it.name === 'Cleaning and medicine bottles'), false);
  assert.match(plan.safetyNotes[0], /Nothing heavy, sharp, or chemical goes on the overhead rack/);
});

test('food is not mistaken for a hazard', () => {
  for (const name of ['Cooking spray', 'Protein powder', 'Paper towels', 'Candy jar', 'Pan sauces']) {
    assert.deepEqual(hazardFlagsFor(name), [], name);
  }
  assert.deepEqual(hazardFlagsFor('Gummy vitamins'), ['chemical']);
  assert.deepEqual(hazardFlagsFor('Kitchen knives'), ['sharp']);
});

/* ---------- a ticked chip is placed by what it is (2026-12-15) ---------- */

test('a ticked cleaning chip goes to the keep-high shelf with its flag, never to a row that only shares a word', () => {
  const r = raw();
  // A low row whose title shares the word: the keyword fit used to win.
  r.map[3] = row('Bottom shelf', "Kids' snack packs · Cleaning cloths", 3, ["Kids' snack packs", 'Cleaning cloths'], 'kid-safe');
  const plan = applyCategoryEdits(normalizeAi(r), ['Snacks', 'Cleaning supplies'], { offered: [...SPACE_CFG.pantry.categories, 'Cleaning supplies'] });
  const holder = plan.map.find((m) => m.items.some((it) => it.name === 'Cleaning supplies'));
  assert.equal(holder.lv, 'Overhead shelf');
  assert.deepEqual(holder.items.find((it) => it.name === 'Cleaning supplies').flags, ['chemical']);
});

test('a ticked heavy chip never lands above the eye-level row, even when a top-shelf title names it', () => {
  const r = raw();
  r.map[0] = row('Overhead shelf', 'Picnic basket · Canned soup', 0, ['Picnic basket'], 'keep-high');
  const plan = applyCategoryEdits(normalizeAi(r), ['Snacks', 'Canned goods'], { offered: SPACE_CFG.pantry.categories });
  const holder = plan.map.find((m) => m.items.some((it) => it.name === 'Canned goods'));
  assert.notEqual(holder.lv, 'Overhead shelf');
});
