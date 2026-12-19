import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unitCountFor, wallViewFits } from '../js/wallView.js';
import { semanticItemKind, semanticItemHeight } from '../js/three/itemKinds.js';
import { naturalItemWidth } from '../js/three/capacity.js';

/* Saawan, 12-18: "big boxes that take up a bunch of space and its labeled
   as carrots". A vegetable fell through every rule to the fallback, a ten
   inch storage box. */
test('loose produce is drawn as produce, small, not as a storage box', () => {
  for (const name of ['Carrots', 'Potatoes', 'Leafy greens (high humidity)', 'Apples', 'Bell peppers']) {
    assert.equal(semanticItemKind(name, 'drawer'), 'produce', name);
  }
  assert.ok(naturalItemWidth('produce', 'm') < naturalItemWidth('container', 'm') / 2);
  assert.ok(semanticItemHeight('produce', 'm') < semanticItemHeight('container', 'm'));
  // Things that only sound like produce keep their own kind.
  assert.equal(semanticItemKind('Orange juice', 'shelf'), 'bottle');
  assert.equal(semanticItemKind('Pepperoncini', 'door'), 'can');
  assert.equal(semanticItemKind('Beer bottles', 'door'), 'bottle');
});

test('a plural of something small is several things; a singular or a box is one', () => {
  assert.equal(unitCountFor('Beer bottles', 'bottle', 'm'), 2);
  assert.equal(unitCountFor('Modelo cans', 'can', 'm'), 3);
  assert.equal(unitCountFor('Carrots', 'produce', 'm'), 3);
  assert.equal(unitCountFor('Butter', 'container', 'm'), 1);
  assert.equal(unitCountFor('Hot sauce', 'bottle', 'm'), 1);
  assert.equal(unitCountFor('Large containers', 'container', 'l'), 1);
  // "Glass" is not a plural.
  assert.equal(unitCountFor('Wine glass', 'dish', 'm'), 1);
});

test('the wall view draws a fridge, and one wall of shelves in any space', () => {
  assert.equal(wallViewFits('fridge', 'fridge'), true);
  assert.equal(wallViewFits('pantry', 'shelves'), true);
  // Shelves are shelves wherever they hang: a linen closet, a garage, a bathroom.
  for (const space of ['linen', 'garage', 'bathroom', 'cabinet', 'workbench', 'closet']) {
    assert.equal(wallViewFits(space, 'shelves'), true, space);
    assert.equal(wallViewFits(space, 'cabinet'), true, space);
  }
  assert.equal(wallViewFits('garage', 'garage-rack'), true);
  // Drawers are packed as shelves are (js/wallParts.js).
  assert.equal(wallViewFits('dresser', 'drawer-bank'), true);
  assert.equal(wallViewFits('dresser', 'under-bed'), true);
  // Rods, counters, a sink cabinet, a bench and a ceiling rack each have a plan too.
  for (const type of ['closet-rod', 'closet-system', 'under-sink', 'counter', 'overhead-rack', 'workbench']) {
    assert.equal(wallViewFits('closet', type), true, type);
  }
  // A room with several walls opens one wall at a time.
  for (const type of ['walkin-u', 'l-run']) assert.equal(wallViewFits('pantry', type), true, type);
  assert.equal(wallViewFits('pantry', 'fridge'), false);
});
