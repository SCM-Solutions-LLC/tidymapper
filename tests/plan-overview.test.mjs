import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overviewOf, overviewHtml, shortLabels, stock } from '../js/planOverview.js';
import { placementFor } from '../js/placement.js';
import { mergeRepeats, normalizeAi } from '../js/plan.js';

/* Saawan's fridge as it was saved on 12-18, before the analysis made sure a
   thing has one home, and as it still opened on 12-25. */
const row = (shelfIndex, lv, surface, zone, names, more = {}) => ({
  shelfIndex, lv, surface, zone, items: names.map((name) => ({ name, size: 'm', flags: [] })), why: 'Because.', eye: false, ...more,
});
const saved = () => ({
  map: [
    row(0, 'Top shelf', 'shelf', 'Dairy · Yogurt · Shredded cheese', ['Greek yogurt', 'Shredded cheese', 'Dairy']),
    row(1, 'Middle shelf', 'shelf', 'Leftovers · Takeout containers · Bread', ['Takeout containers (leftovers)', 'Bread', 'Eggs'], { eye: true }),
    row(2, 'Bottle rack under middle shelf', 'shelf', 'Beer bottles · Modelo cans · Sparkling water', ['Modelo cans', 'Sparkling water (La Croix)', 'Beer bottles']),
    row(3, 'Crisper drawers', 'drawer', 'Potatoes · Carrots · Fresh produce', ['Potatoes', 'Carrots', 'Fresh produce']),
    row(4, 'Left door: top bin', 'door', 'Salsa · Hot sauces', ['Salsa', 'Hot sauce bottles']),
    row(5, 'Left door: bottom bin', 'door', 'Beer bottles · Canned drink', ['Canned drink', 'Beer bottles'], { why: 'Heavy glass bottles sit low in the sturdy bottom bin.' }),
    row(6, 'Right door: top bin', 'door', 'Ketchup · Pickled pepperoncini · Olives', ['Ketchup', 'Pickled pepperoncini', 'Olives']),
    row(7, 'Freezer drawer', 'drawer', 'Frozen meals · Frozen vegetables & fruit', ['Frozen meals', 'Frozen vegetables & fruit']),
  ],
  layout: { type: 'fridge', sections: [
    { id: 'shelves', label: 'Main shelves', place: 'upper', rows: [0, 1, 2] }, { id: 'drawers', label: 'Crispers', place: 'lower', rows: [3] },
    { id: 'left-door', label: 'Left door', place: 'left', rows: [4, 5] }, { id: 'right-door', label: 'Right door', place: 'right', rows: [6] },
    { id: 'freezer', label: 'Freezer', place: 'floor', rows: [7] }] },
  geometry: { shelfCount: 8 },
});
const draw = (plan, about = {}) => overviewOf(plan.map, placementFor(plan.map, { layout: plan.layout, archetype: 'fridge' }),
  { layout: plan.layout, archetype: 'fridge', ...about });
const holds = (plan, name) => plan.map.filter((r) => r.items.some((it) => it.name === name)).map((r) => r.lv);

test('a saved fridge that lists one thing in two places opens with it in one', () => {
  const plan = mergeRepeats(saved());
  assert.deepEqual(holds(plan, 'Beer bottles'), ['Bottle rack under middle shelf']);
  const bin = plan.map[5];
  assert.equal(bin.zone, 'Canned drink');
  assert.equal(bin.why, 'Holds canned drink.', 'the reason still talks about the bottles that left');
  assert.equal(plan.map[2].zone, 'Beer bottles · Modelo cans · Sparkling water');
  // Opening it again, and the share link's second reading, change nothing.
  const once = JSON.stringify(plan);
  assert.equal(JSON.stringify(mergeRepeats(plan)), once);
  assert.deepEqual(holds(mergeRepeats(normalizeAi(plan)), 'Beer bottles'), ['Bottle rack under middle shelf']);
});

test('a shelf is not emptied to end a repeat, and a pantry may keep one group on two shelves', () => {
  const plan = saved();
  plan.map[5].items = [{ name: 'Beer bottles', size: 'm', flags: [] }];
  assert.equal(mergeRepeats(plan).map[5].items.length, 1);
  const pantry = { map: [row(0, 'Top shelf', 'shelf', 'Cans', ['Cans', 'Rice']), row(1, 'Lower shelf', 'shelf', 'Cans', ['Cans', 'Oats'])], layout: { type: 'shelves' } };
  assert.deepEqual(holds(mergeRepeats(pantry), 'Cans'), ['Top shelf', 'Lower shelf']);
  assert.equal(mergeRepeats(null), null);
});

test('each spot gets a word or two, uncut, and no name twice', () => {
  const names = shortLabels(mergeRepeats(saved()).map, 'fridge').map((l) => l.label);
  assert.deepEqual(names, ['Dairy', 'Leftovers', 'Drinks', 'Produce', 'Sauces', 'Canned drink', 'Condiments', 'Frozen food']);
  // A second shelf of drinks says which drinks it holds.
  const drinks = [row(0, 'Top shelf', 'shelf', 'Soda · Juice', ['Soda', 'Juice']), row(1, 'Lower shelf', 'shelf', 'Beer · Wine', ['Beer', 'Wine'])];
  assert.deepEqual(shortLabels(drinks, 'fridge').map((l) => l.label), ['Drinks', 'Beer']);
  // Outside a kitchen the plan's own first words name the shelf.
  assert.deepEqual(shortLabels([row(0, 'x', 'shelf', 'Paint (stain) · Solvents', ['Paint', 'Solvents'])], 'garage').map((l) => l.label), ['Paint']);
});

test('a fridge is drawn with its doors either side and its freezer where it is', () => {
  const plan = saved();
  const french = draw(plan, { setup: 'frenchdoor' });
  assert.deepEqual([french.left, french.body, french.right, french.freezer, french.where], [[4, 5], [0, 1, 2, 3], [6], [7], 'below']);
  assert.equal(draw(plan, { setup: 'topfreezer' }).where, 'above');
  assert.equal(draw(plan, { setup: 'sidebyside' }).where, 'beside');
  assert.equal(draw(plan).where, 'below', 'a shared plan carries no setup, so its own order says');
});

test('every row is drawn once, whatever shape the plan is', () => {
  const flat = (o) => [...(o.left || []), ...(o.right || []), ...(o.body || []), ...(o.freezer || []), ...(o.floor || []), ...(o.columns || []).flatMap((c) => c.rows)].sort((a, b) => a - b);
  const all = [0, 1, 2, 3, 4, 5, 6, 7];
  assert.deepEqual(flat(draw(saved())), all);
  // Two rows sharing an index, and two cabinets side by side.
  const twin = saved(); twin.map[1].shelfIndex = 0;
  assert.deepEqual(flat(draw(twin)), all);
  const two = saved();
  two.layout = { type: 'drawer-bank', sections: [{ id: 'a', label: 'Left unit', place: 'left', rows: [0, 1, 2, 3] }, { id: 'b', label: 'Right unit', place: 'right', rows: [4, 5, 6, 7] }] };
  const o = overviewOf(two.map, placementFor(two.map, { layout: two.layout, archetype: 'drawer-bank' }), { layout: two.layout, archetype: 'drawer-bank' });
  assert.deepEqual(flat(o), all);
  two.map[1].shelfIndex = 0;
  assert.deepEqual(flat(overviewOf(two.map, placementFor(two.map, { layout: two.layout, archetype: 'drawer-bank' }), { layout: two.layout, archetype: 'drawer-bank' })), all);
  assert.deepEqual((o.columns || []).map((c) => c.label), ['Left unit', 'Right unit']);
  const room = { map: ['Left wall: shelf', 'Left wall: shelf', 'Back wall: shelf'].map((lv, i) => row(i ? i - 1 : 0, lv, 'shelf', `Thing ${i}`, [`Thing ${i}`])), layout: { type: 'walkin-u', sections: [] } };
  const r = overviewOf(room.map, placementFor(room.map, { layout: room.layout, archetype: 'walkin-u' }), { archetype: 'walkin-u' });
  assert.deepEqual(flat(r), [0, 1, 2]);
});

test('a saved space loses the repeat when it opens, unless its owner arranged it', async () => {
  const { state } = await import('../js/state.js');
  const { applyLoadedSpace } = await import('../js/db.js');
  const open = (arrangement) => {
    applyLoadedSpace({ data: { id: 's1', space: 'fridge', plan: saved(), plan_meta: {}, arrangement }, beforePhotoUrl: null, afterRenderUrl: null });
    return holds(state.ai, 'Beer bottles').length;
  };
  assert.equal(open(null), 1);
  // An arrangement finds a thing by its place in the row, so nothing moves up.
  assert.equal(open({ version: 3 }), 2);
});

/* Saawan, 12-25, on the first version: "it makes it seem like there is sooo
   much space available and you're only having one object per shelf". */
test('a shelf shows everything the plan puts there, and more of what comes in numbers', () => {
  assert.deepEqual(stock(['Potatoes', 'Carrots', 'Fresh produce'], 5), ['Potatoes', 'Potatoes', 'Carrots', 'Carrots', 'Fresh produce']);
  assert.deepEqual(stock(['Ketchup', 'Mustard jar'], 5), ['Ketchup', 'Mustard jar'], 'one jar became several');
  assert.deepEqual(stock(['Hot sauce bottles', 'Swiss'], 4), ['Hot sauce bottles', 'Hot sauce bottles', 'Hot sauce bottles', 'Swiss']);
  // More things than room are all still there.
  assert.equal(stock(['Butter', 'Bread', 'Ketchup', 'Mustard'], 3).length, 4);
  const plan = mergeRepeats(saved());
  const html = overviewHtml(plan.map, placementFor(plan.map, { layout: plan.layout, archetype: 'fridge' }), { layout: plan.layout, archetype: 'fridge', setup: 'frenchdoor', space: 'fridge' });
  const spots = html.split('<button').slice(1);
  assert.equal(spots.length, plan.map.length);
  for (const spot of spots) {
    const row = plan.map[Number(/data-row="(\d+)"/.exec(spot)[1])];
    const shown = (spot.match(/<svg/g) || []).length;
    assert.ok(shown >= Math.max(row.items.length, 3), `${row.lv} shows ${shown}`);
  }
});
