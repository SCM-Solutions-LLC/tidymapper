import test from 'node:test';
import assert from 'node:assert/strict';
import { contentsFor } from '../js/contentsExamples.js';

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
  for (const name of ['Peanut butter', 'Snack bars', 'Olive oil', 'Dad’s snacks and tapes', 'Beer bottles', '']) {
    assert.deepEqual(contentsFor(name), { example: false, things: [{ name, kind: null }] }, name);
  }
});
