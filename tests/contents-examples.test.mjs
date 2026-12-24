import test from 'node:test';
import assert from 'node:assert/strict';
import { contentsFor, insideLine } from '../js/contentsExamples.js';

/* What a box is said to hold (js/contentsExamples.js). The one rule that
   matters: a guess is always marked as one, and a named thing is itself. */

test('a line that only names a kind of thing opens into several, marked as examples', () => {
  for (const name of ['Daily snacks', 'Spices', 'Canned goods', 'Party supplies']) {
    const c = contentsFor(name);
    assert.equal(c.example, true, name);
    assert.ok(c.things.length > 2, `${name}: ${c.things.length}`);
    assert.equal(new Set(c.things.map((t) => t.name)).size, c.things.length, `${name} repeats itself`);
    assert.ok(c.things.every((t) => !/:/.test(t.name)), 'the drawing hint is not part of the name');
  }
});

test('a thing the plan or its owner named is only ever itself', () => {
  for (const name of ['Peanut butter', 'Snack bars', 'Olive oil', 'Dad’s special mix', 'Beer bottles', 'Mac and cheese', 'Hot and cold drinks', 'Odds and ends', '']) {
    assert.deepEqual(contentsFor(name), { example: false, things: [{ name, kind: null }] }, name);
  }
});

test('a line that names several things is those things, in the plan\'s own words', () => {
  const parts = (name) => { const c = contentsFor(name); assert.equal(c.example, false, name); return c.things.map((t) => t.name); };
  assert.deepEqual(parts('Granola bars and crackers'), ['Granola bars', 'Crackers']);
  assert.deepEqual(parts('Pasta sauce, lentils, and couscous'), ['Pasta sauce', 'Lentils', 'Couscous']);
  assert.deepEqual(parts('Work shirts & blouses'), ['Work shirts', 'Blouses']);
  assert.deepEqual(parts('Tape, glue and misc'), ['Tape', 'Glue']);
});

test('the line of words never says a typical thing is in there', () => {
  const says = (name) => { const c = contentsFor(name); return insideLine(c.things, c.example); };
  assert.match(says('Daily snacks'), /^Things like: Crackers, snack bars/);
  assert.equal(says('Granola bars and LEGO'), 'Inside: Granola bars, LEGO');
  assert.equal(insideLine([{ name: 'Car' }, { name: 'Car' }, { name: 'AA batteries' }], false), 'Inside: Car × 2, AA batteries');
  assert.equal(insideLine([], false), '');
});
