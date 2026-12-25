import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrangedRows } from '../js/arrangedPlan.js';
import { overviewHtml } from '../js/planOverview.js';
import { placementFor } from '../js/placement.js';
import { itemIdFor } from '../js/wallView.js';
import { PICTURES, topOf } from '../js/itemPictures.js';
import { firmTop, sitsOn, stackedOnId } from '../js/stacking.js';

const row = (shelfIndex, lv, names) => ({ shelfIndex, lv, surface: 'shelf', zone: names.join(' · '), items: names.map((name) => ({ name, size: 'm', flags: [] })) });
const ROWS = [
  row(0, 'Top shelf', ['Greek yogurt', 'Shredded cheese', 'Eggs']),
  row(1, 'Middle shelf', ['Takeout containers', 'Bread']),
  row(2, 'Bottom shelf', ['Soda cans']),
];
const id = (r, k) => itemIdFor(r, k, ROWS[r].items[k].name);
const put = (itemId, shelfIndex, slot, more = {}) => ({ itemId, shelfIndex, slot, ...more });
const PLAN = [put(id(0, 0), 0, 0), put(id(0, 1), 0, 1), put(id(0, 2), 0, 2), put(id(1, 0), 1, 0), put(id(1, 1), 1, 1), put(id(2, 0), 2, 0)];
const arranged = (changes, more = {}) => ({ version: 3, placements: [...PLAN.filter((p) => !changes.some((c) => c.itemId === p.itemId)), ...changes], ...more });
const names = (rows) => rows.map((r) => r.items.map((it) => it.name));
const draw = (rows) => overviewHtml(rows, placementFor(rows, { layout: null }), { space: 'fridge' });
const spotOf = (html, n) => html.split('<button').find((s) => s.includes(`data-row="${n}"`));

test('a plan nobody arranged is drawn as the plan', () => {
  assert.equal(arrangedRows(ROWS, null), null);
  assert.equal(arrangedRows(ROWS, { placements: [] }), null);
  assert.equal(arrangedRows(ROWS, { placements: [put('9-9-of-another-plan', 0, 0)] }), null);
  // Saved without a move, it still looks like the plan.
  assert.equal(draw(arrangedRows(ROWS, { placements: PLAN })), draw(ROWS));
});

test('a thing moved to another shelf leaves the one it was on', () => {
  const rows = arrangedRows(ROWS, arranged([put(id(0, 1), 2, 1)]));
  assert.deepEqual(names(rows), [['Greek yogurt', 'Eggs'], ['Takeout containers', 'Bread'], ['Soda cans', 'Shredded cheese']]);
  assert.deepEqual(names(ROWS)[0], ['Greek yogurt', 'Shredded cheese', 'Eggs'], 'the plan itself is not touched');
});

test('a stack is one pile, from the shelf up', () => {
  const rows = arrangedRows(ROWS, arranged([put(id(0, 1), 1, 0, { spot: `on:${id(1, 0)}` }), put(id(0, 0), 1, 0, { spot: `on:${id(0, 1)}` })]));
  assert.deepEqual(rows[1].stands.map((s) => [s.name, s.above]), [['Takeout containers', ['Shredded cheese', 'Greek yogurt']], ['Bread', []]]);
  const spot = spotOf(draw(rows), 1);
  assert.match(spot, /Greek yogurt on Shredded cheese on Takeout containers/);
  assert.equal(spot.match(/data-group="stack"/g).length, 1);
});

test('a riser is drawn where there is one and nowhere else', () => {
  const rows = arrangedRows(ROWS, arranged([put(id(0, 0), 1, 1, { spot: `under:${id(1, 1)}` })]));
  assert.deepEqual(rows[1].stands.map((s) => [s.name, s.riser, s.under]), [['Takeout containers', false, ''], ['Bread', true, 'Greek yogurt']]);
  const html = draw(rows);
  assert.equal(html.match(/data-group="riser"/g).length, 1);
  assert.match(spotOf(html, 1), /Bread on a riser over Greek yogurt/);
  // One that was put in and holds nothing under it yet.
  const empty = arrangedRows(ROWS, arranged([], { risers: [id(1, 1)] }));
  assert.match(spotOf(draw(empty), 1), /Bread on a riser[.,]/);
});

test('front, middle and back are three rows', () => {
  const rows = arrangedRows(ROWS, arranged([put(id(0, 1), 0, 1, { lane: 1 }), put(id(0, 2), 0, 2, { lane: 2 })]));
  const spot = spotOf(draw(rows), 0);
  assert.deepEqual([...spot.matchAll(/data-back="(\d)"/g)].map((m) => m[1]), ['2', '1', '0']);
  assert.match(spot, /At the front: Greek yogurt\. Behind: Shredded cheese\. At the back: Eggs\./);
});

test('bins, added things, new names and removals are in it', () => {
  const rows = arrangedRows(ROWS, arranged([put(id(0, 0), 0, 0, { spot: 'in:bin~1' }), put('own~1', 2, 3)], {
    containers: [{ id: 'bin~1', label: 'Snacks', shelfIndex: 0, slot: 0 }], extras: [{ id: 'own~1', name: 'Hummus', size: 's' }],
    contents: { [id(1, 1)]: { gone: 'all' }, [id(2, 0)]: { name: 'Cola' } } }));
  assert.deepEqual(rows[0].stands.find((s) => s.bin).bin, ['Greek yogurt']);
  assert.deepEqual(names(rows)[1], ['Takeout containers']);
  assert.deepEqual(names(rows)[2], ['Cola', 'Hummus']);
  assert.match(spotOf(draw(rows), 0), /Greek yogurt in “Snacks”/);
});

test('a shelf with everything taken off it says so', () => {
  const rows = arrangedRows(ROWS, arranged([put(id(2, 0), 0, 5)]));
  assert.deepEqual(rows[2].items, []);
  const spot = spotOf(draw(rows), 2);
  assert.match(spot, /Nothing here/);
  assert.doesNotMatch(spot, /class="ip/);
});

test('two rows with one index each keep their own things', () => {
  const twice = [row(0, 'Left rack', ['Ketchup']), row(0, 'Right rack', ['Olives'])];
  const a = itemIdFor(0, 0, 'Ketchup'), b = itemIdFor(0, 0, 'Olives');
  const all = arrangedRows(twice, { placements: [put(a, 0, 0), put(b, 0, 1)] }).flatMap((r) => r.items.map((it) => it.name));
  assert.deepEqual([...all].sort(), ['Ketchup', 'Olives'], 'each is there once');
});

test('things stack only where they would stay up', () => {
  const box = (name, more = {}) => ({ name, kind: 'container', w: 6, h: 4, flags: [], ...more });
  assert.ok(firmTop(box('Takeout containers')));
  assert.ok(sitsOn(box('Shredded cheese'), box('Takeout containers')));
  assert.ok(!firmTop(box('Eggs')));
  assert.ok(!firmTop(box('Serving platters', { flags: ['fragile'] })));
  assert.ok(!firmTop({ name: 'Olive oil', kind: 'bottle', w: 3, h: 11, flags: [] }));
  assert.ok(!firmTop(box('Pasta canister', { w: 3, h: 11 })), 'it tips');
  assert.ok(!sitsOn(box('Platter', { w: 14 }), box('Small box', { w: 4 })), 'too wide for what is under it');
  assert.equal(stackedOnId('on:1-0-eggs'), '1-0-eggs');
  assert.equal(stackedOnId('under:1-0-eggs'), '');
});

test('every picture has a height to stand something on', () => {
  for (const key of PICTURES) assert.ok(Number.isFinite(topOf(key)), key);
});
