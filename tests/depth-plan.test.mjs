import { test } from 'node:test';
import assert from 'node:assert/strict';
import { depthLanes, ranksOfRow, plannedPlacements, zoneText, titleLists, markUnsure } from '../js/depthPlan.js';
import { arrangedRows } from '../js/arrangedPlan.js';
import { overviewHtml } from '../js/planOverview.js';
import { placementFor } from '../js/placement.js';
import { normalizeAi } from '../js/plan.js';
import { toastTime } from '../js/ui.js';
import { itemIdFor } from '../js/wallView.js';

const it = (name, ...flags) => ({ name, size: 'm', flags });
const row = (names, more = {}) => ({ lv: 'Middle shelf', shelfIndex: 0, surface: 'shelf', zone: '', why: '', items: names.map((n) => (typeof n === 'string' ? it(n) : n)), ...more });
const back = (r, space) => r.items.filter((_, i) => depthLanes(r, space)[i]).map((x) => x.name);

test('tall things and spares stand at the back, short ones in front', () => {
  assert.deepEqual(back(row(['Cereal boxes', 'Peanut butter', 'Canned soup'])), ['Cereal boxes']);
  assert.deepEqual(back(row(['Tea', 'Soup backstock', 'Honey'])), ['Soup backstock']);
});
test('a heavy or everyday thing stays in front, however tall', () => {
  assert.deepEqual(back(row([it('Flour', 'heavy'), 'Spices', 'Tea'])), []);
  assert.deepEqual(back(row(['Everyday cereal', 'Spices', 'Tea'])), []);
});
test('a crowd goes in two rows, and never more than half of it behind', () => {
  const eight = row(['Cereal boxes', 'Crackers', 'Granola bars', 'Pasta', 'Peanut butter', 'Tea', 'Coffee', 'Honey']);
  assert.deepEqual(back(eight), ['Cereal boxes', 'Crackers', 'Granola bars', 'Pasta']);
  const same = row(['Salsa', 'Pickles', 'Jam', 'Peanut butter', 'Honey', 'Salsa verde']);
  assert.equal(back(same).length, 1, 'six alike leave five in front');
});
test('only a shelf with depth to spare has a back', () => {
  const names = ['Cereal boxes', 'Peanut butter', 'Canned soup'];
  for (const surface of ['door', 'rod', 'drawer', 'floor']) assert.deepEqual(back(row(names, { surface })), [], surface);
  assert.deepEqual(back(row(names), { depth: 10 }), []);
  assert.deepEqual(back(row(names, { lv: 'Bottle rack' })), []);
  assert.deepEqual(back(row(names.slice(0, 2))), []);
  // At 12 inches a slim box leaves room in front of it; a wide one does not.
  assert.deepEqual(back(row(names), { depth: 12 }), ['Cereal boxes']);
  assert.deepEqual(back(row(['Paper towels', 'Spices', 'Tea']), { depth: 12 }), []);
});

test('the page, and the drawings as placements, say the same order', () => {
  const r = row(['Cereal boxes', 'Peanut butter', 'Canned soup']);
  assert.deepEqual(ranksOfRow(r).back.map((x) => x.name), ['Cereal boxes']);
  assert.deepEqual(plannedPlacements([r], {}, itemIdFor), [{ itemId: '0-0-cereal-boxes', shelfIndex: 0, slot: 0, lane: 1 }]);
  const html = overviewHtml([r], placementFor([r], { layout: null, archetype: 'shelves' }), { shelf: {} });
  assert.match(html, /At the front: Peanut butter, Canned soup\. Behind: Cereal boxes/);
});
test('a shelf its owner arranged keeps the owner’s order', () => {
  const r = row(['Cereal boxes', 'Peanut butter', 'Canned soup']);
  const [own] = arrangedRows([r], { placements: [{ itemId: '0-0-cereal-boxes', shelfIndex: 0, slot: 0 }, { itemId: '0-1-peanut-butter', shelfIndex: 0, slot: 1, lane: 1 }] });
  assert.deepEqual(ranksOfRow(own).back.map((x) => x.name), ['Peanut butter']);
});

test('a title that lists things lists all of them; one that says what a shelf is for is left alone', () => {
  const listed = row(['Cereal boxes', 'Crackers', 'Tea', 'Honey'], { zone: 'Cereal boxes · Crackers' });
  assert.equal(zoneText(listed), 'Cereal boxes · Crackers · Tea · Honey');
  assert.equal(zoneText(row(['Chips', 'Crackers', 'Tea'], { zone: 'Daily snacks · Crackers' })), 'Daily snacks · Crackers');
  assert.equal(titleLists(row(['Chips'], { zone: 'Chips' })), false);
  const [moved] = arrangedRows([listed, row([], { shelfIndex: 1 })], { placements: [{ itemId: '0-0-cereal-boxes', shelfIndex: 1, slot: 0 }] });
  assert.equal(moved.zone, 'Crackers · Tea · Honey', 'what was moved off is off the title');
});

test('"not sure" stays with a thing until its owner names it', () => {
  const plan = { map: [row(['Chip bags', 'Crackers', 'Tea bags'])] };
  const scan = { items: [{ name: 'Chip bag', uncertain: true }, { name: 'Crackers', uncertain: true }, { name: 'Crackers' }] };
  markUnsure(plan, scan);
  assert.deepEqual(plan.map[0].items.map((x) => !!x.unsure), [true, false, false]);
  const kept = normalizeAi(plan).map;
  assert.equal(kept[0].items[0].unsure, true, 'a saved plan keeps it');
  const html = overviewHtml(kept, placementFor(kept, { layout: null, archetype: 'shelves' }), {});
  assert.match(overviewHtml([{ ...kept[0], zone: 'Chip bags' }], placementFor(kept, { layout: null, archetype: 'shelves' }), {}), /Chip bags \(not sure\)/);
  assert.ok(html);
  const id = '0-0-chip-bags';
  const [named] = arrangedRows(kept, { placements: [{ itemId: id, shelfIndex: 0, slot: 0 }], contents: { [id]: { name: 'Pretzels' } } });
  assert.deepEqual(named.items.filter((x) => x.unsure), []);
  assert.equal(named.items[0].name, 'Pretzels');
});

test('a message stays five seconds at least, and longer the more it says', () => {
  assert.equal(toastTime('Saved.'), 5000);
  assert.ok(toastTime('This product is not in the list right now so nothing was added. Try again once the list loads.') > 6000);
});
