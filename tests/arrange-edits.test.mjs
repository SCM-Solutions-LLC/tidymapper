import test from 'node:test';
import assert from 'node:assert/strict';
import { addBin, addInside, addThing, cleanEdits, clearInside, contentsWith, isGone, moveEdits, removeInside, removeThing, renameInside, renameThing, shownName, MOST_INSIDE } from '../js/arrangeEdits.js';

const start = () => ({ placements: [{ itemId: '1-0-daily-snacks', shelfIndex: 1, slot: 0 }], extras: [], containers: [], edits: {} });
const SNACKS = '1-0-daily-snacks';
const names = (w, id, plan) => contentsWith(w.edits[id], plan).things.map(t => t.name);

test('the first change to a typical list makes it the owner’s, as it was shown', () => {
  const shown = [{ name: 'Snack bars', kind: 'food' }, { name: 'Crackers', kind: 'container' }];
  const w = removeInside(start(), SNACKS, shown, 0);
  assert.deepEqual(contentsWith(w.edits[SNACKS], 'Daily snacks'), { example: false, things: [{ name: 'Crackers', kind: 'container' }] });
  assert.equal(contentsWith(undefined, 'Daily snacks').example, true);
  const more = addInside(w, SNACKS, contentsWith(w.edits[SNACKS], 'Daily snacks').things, '  Trail   mix ');
  assert.deepEqual(names(more, SNACKS, 'Daily snacks'), ['Crackers', 'Trail mix']);
  const said = renameInside(more, SNACKS, contentsWith(more.edits[SNACKS]).things, 0, 'Pretzels');
  assert.deepEqual(names(said, SNACKS, 'Daily snacks'), ['Pretzels', 'Trail mix']);
  assert.deepEqual(names(clearInside(said, SNACKS), SNACKS, 'Daily snacks'), []);
});

test('a list has an end, and nothing is added without a name', () => {
  const full = Array.from({ length: MOST_INSIDE }, (_, i) => ({ name: `T${i}`, kind: null }));
  assert.equal(addInside(start(), SNACKS, full, 'One more'), null);
  assert.equal(addInside(start(), SNACKS, [], '   '), null);
  assert.equal(addThing(start(), ' ', 1), null);
});

test('past the end of a list, one more goes in when its owner says so, and a save keeps it', () => {
  const full = Array.from({ length: MOST_INSIDE }, (_, i) => ({ name: `T${i}`, kind: null }));
  const w = addInside(start(), SNACKS, full, 'One more', { anyway: true });
  assert.deepEqual(names(w, SNACKS, full).slice(-2), ['T11', 'One more']);
  assert.equal(cleanEdits(JSON.parse(JSON.stringify(w.edits)))[SNACKS].things.length, MOST_INSIDE + 1);
});

test('a renamed line keeps its id and its box; its old name again is no change', () => {
  const w = renameThing(start(), SNACKS, 'Daily snacks', 'Lunch corner');
  assert.equal(shownName(w.edits, SNACKS, 'Daily snacks'), 'Lunch corner');
  assert.equal(shownName(w.edits, `${SNACKS}~2`, 'Daily snacks'), 'Lunch corner');
  assert.equal(contentsWith(w.edits[SNACKS], 'Daily snacks').things[0].name, 'Crackers', 'a name that says nothing keeps what was in it');
  assert.equal(contentsWith({ name: 'Baking' }, 'Daily snacks').things[0].name, 'Flour');
  assert.equal(contentsWith({ name: 'Vinegar' }, 'Olive oil').things[0].name, 'Vinegar');
  assert.deepEqual(renameThing(w, SNACKS, 'Daily snacks', 'Daily snacks').edits, {});
});

test('one of several is taken off alone, or the whole line at once', () => {
  const one = removeThing(start(), `${SNACKS}~1`, { one: true });
  assert.equal(isGone(one.edits, `${SNACKS}~1`), true);
  assert.equal(isGone(one.edits, SNACKS), false);
  const all = removeThing(start(), `${SNACKS}~1`);
  assert.equal(isGone(all.edits, SNACKS), true);
  assert.equal(isGone(all.edits, `${SNACKS}~2`), true);
  assert.equal(isGone(removeThing(start(), SNACKS, { one: true }).edits, `${SNACKS}~2`), false);
});

test('a bin holds things of its own; the plan’s own goes back on the shelf', () => {
  let w = addBin(start(), 1);
  const bin = w.id;
  assert.equal(bin, 'bin~1');
  w = addInside(w, bin, [], 'Batteries');
  w.placements = w.placements.map(p => (p.itemId === SNACKS ? { ...p, spot: `in:${bin}`, slot: 0 } : p));
  assert.deepEqual(w.extras, [{ id: 'own~1', name: 'Batteries', size: 'm' }]);
  const out = removeInside(w, bin, [], 0);
  assert.equal(out.stays, true);
  assert.equal(out.placements.find(p => p.itemId === SNACKS).spot, undefined);
  const gone = removeInside(w, bin, [], 1);
  assert.deepEqual([gone.extras.length, gone.placements.length], [0, 1]);
  assert.equal(renameInside(w, bin, [], 1, 'Tape').extras[0].name, 'Tape');
  assert.equal(renameThing(w, bin, null, 'Odds and ends').containers[0].label, 'Odds and ends');
  const flat = removeThing(w, bin);
  assert.equal(flat.containers.length, 0);
  assert.ok(flat.placements.every(p => !p.spot), 'what was in it is on the shelf');
  assert.equal(flat.extras.length, 1);
});

test('changes follow their things when a shelf is added above them', () => {
  const row = (shelfIndex, ...items) => ({ shelfIndex, items: items.map(name => ({ name })) });
  const id = (s, k, n) => `${s}-${k}-${n.toLowerCase()}`;
  const before = [row(0, 'Rice'), row(1, 'Tea', 'Rice')], after = [row(0, 'Rice'), row(1), row(2, 'Tea', 'Rice')];
  assert.deepEqual(moveEdits({ '1-1-rice': { name: 'Oats' }, '1-1-rice~2': { gone: 'one' } }, before, after, id), { '2-1-rice': { name: 'Oats' }, '2-1-rice~2': { gone: 'one' } });
});

test('whatever was stored, only what this knows comes back', () => {
  assert.deepEqual(cleanEdits(null), {});
  assert.deepEqual(cleanEdits({ a: { name: 7, things: 'x' }, b: { things: [{ name: 'Tea' }, null, { name: '' }], gone: 'maybe' }, c: { gone: 'all' } }),
    { b: { things: [{ name: 'Tea', kind: null }] }, c: { gone: 'all' } });
});
