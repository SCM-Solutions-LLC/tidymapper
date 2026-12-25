import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectionFor } from '../js/catalog.js';
import { semanticItemKind } from '../js/three/itemKinds.js';

test('the shopping list opens with only the recommended things ticked', () => {
  const need = (priority) => ({ type: 'clear-bin', qty: 1, priority });
  assert.equal(selectionFor(need('high'), 0).checked, true);
  assert.equal(selectionFor(need('nice'), 0).checked, false);
  // What the reader added themselves is on the list, extra or not.
  assert.equal(selectionFor({ ...need('nice'), addedByUser: true }, 0).checked, true);
  // A plan that ranks nothing leaves nothing out.
  assert.equal(selectionFor(need(undefined), 0).checked, true);
});

test('a shirt is folded in a drawer and hangs on a rod', () => {
  assert.equal(semanticItemKind('Everyday shirts', 'drawer'), 'linen');
  assert.equal(semanticItemKind('Everyday shirts', 'rod'), 'garment');
});
