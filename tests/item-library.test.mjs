import { test } from 'node:test';
import assert from 'node:assert/strict';
import { libraryFor, cleanItemName } from '../js/itemLibrary.js';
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
