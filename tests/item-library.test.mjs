import { test } from 'node:test';
import assert from 'node:assert/strict';
import { libraryFor, cleanItemName, roughSize, SIZE_STEP } from '../js/itemLibrary.js';
import { AREAS } from '../js/wizard-data.js';
import { semanticItemKind } from '../js/three/itemKinds.js';

test('every space has a ready-made list, with no name twice and none longer than a typed name may be', () => {
  for (const area of Object.values(AREAS).flat()) {
    const groups = libraryFor(area.id);
    const names = groups.flatMap((g) => g.items);
    assert.ok(names.length >= 6, `${area.id} offers ${names.length} things`);
    assert.equal(new Set(names).size, names.length, `${area.id} repeats a name`);
    for (const n of names) assert.equal(cleanItemName(n), n, `${area.id}: ${n}`);
  }
});

test('library names are drawn as what they are', () => {
  assert.equal(semanticItemKind('Milk', 'shelf'), 'bottle');
  assert.equal(semanticItemKind('Canned soup', 'shelf'), 'can');
  assert.equal(semanticItemKind('Carrots', 'shelf'), 'produce');
  assert.equal(semanticItemKind('Sneakers', 'shelf'), 'shoe');
  assert.equal(semanticItemKind('Bath towels', 'shelf'), 'linen');
});

test('a typed name is trimmed to one line of at most 28 characters', () => {
  assert.equal(cleanItemName('  Kids   yogurt\n tubes '), 'Kids yogurt tubes');
  assert.equal(cleanItemName('x'.repeat(40)).length, 28);
  assert.equal(cleanItemName(null), '');
});

/* Saawan, 12-18: rough sizes by type. Every added thing used to be the same
   medium box whatever it was. */
test('a can, a drill and a storage tote are three different sizes, in that order', () => {
  const can = roughSize('Canned soup'), drill = roughSize('Power tools'), tote = roughSize('Camping tote');
  assert.ok(can.w < drill.w && drill.w < tote.w, JSON.stringify({ can, drill, tote }));
  assert.ok(can.h < drill.h && drill.h < tote.h);
  assert.ok(tote.w >= 20, 'a tote is about two feet across');
});

test('narrow names win over broad ones: a toothpaste box is not a toy box', () => {
  assert.ok(roughSize('Toothpaste box').w < roughSize('Kids toys box').w);
  assert.ok(roughSize('Hand towels').w < roughSize('Bath towels').w);
  assert.ok(roughSize('Pillowcases').h < roughSize('Spare pillow').h);
  assert.deepEqual(roughSize('Paint cans'), roughSize('paint'));
  assert.notDeepEqual(roughSize('Coffee creamer'), roughSize('Coffee'));
});

test('a typed name is guessed the same way, and a name no rule knows is left to its kind', () => {
  assert.deepEqual(roughSize('cordless drill'), roughSize('Power tools'));
  assert.ok(roughSize('Big storage tote').w >= 20);
  assert.equal(roughSize('Grandma stuff'), null);
  assert.equal(roughSize(''), null);
});

test('small and large scale the guess, and nothing but the three sizes does', () => {
  const m = roughSize('Cereal'), s = roughSize('Cereal', 's'), l = roughSize('Cereal', 'l');
  assert.ok(s.w < m.w && m.w < l.w && s.h < m.h && m.h < l.h);
  assert.equal(l.w, Math.round(m.w * SIZE_STEP.l * 10) / 10);
  assert.deepEqual(roughSize('Cereal', 'xl'), m);
});

test('most of every ready-made list has a size of its own', () => {
  for (const area of Object.values(AREAS).flat()) {
    const names = libraryFor(area.id).flatMap((g) => g.items);
    const known = names.filter((n) => roughSize(n));
    // Clothes are left to their kind on purpose (hanger spacing on a rod).
    const clothes = names.filter((n) => semanticItemKind(n, 'shelf') === 'garment' || semanticItemKind(n, 'shelf') === 'linen' && !roughSize(n));
    assert.equal(known.length + clothes.length, names.length, `${area.id}: ${names.filter((n) => !roughSize(n) && !clothes.includes(n))}`);
  }
});
