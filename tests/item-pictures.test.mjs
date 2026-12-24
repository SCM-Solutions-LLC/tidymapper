import test from 'node:test';
import assert from 'node:assert/strict';
import { itemPicture, pictureFor, PICTURES } from '../js/itemPictures.js';

/* The names below are ones real plans used, and each sits next to a word that
   a looser rule would read wrongly: "Coats" holds "oat", "Frozen vegetables"
   holds "vegetables", "Peanut butter" holds "butter". */
test('a thing gets its own picture, not that of a word inside its name', () => {
  for (const [name, picture] of Object.entries({
    Coats: 'jacket', 'Frozen vegetables & fruit': 'frozenveg', 'Peanut butter': 'nutbutter', Butter: 'butter',
    'Mayonnaise/mustard jar': 'mustardjar', 'Beer bottles': 'beer', 'Modelo Especial (cans)': 'beercan',
    'Sparkling water (La Croix)': 'seltzer', 'Takeout containers (leftovers)': 'takeout', 'Sauce cups': 'saucecup',
    'Pepperoncini (Cento)': 'pickles', 'Raw meat & fish': 'meat', Potatoes: 'potato', 'Gift wrap & bags': 'gift',
    'Power tools': 'drill', 'Baking sheets': 'tray', 'Laundry basket': 'basket',
  })) assert.equal(pictureFor(name), picture, name);
});

test('a name nothing knows is a plain box, and every picture draws', () => {
  assert.equal(pictureFor('Miscellaneous'), 'box');
  assert.equal(pictureFor(''), 'box');
  assert.equal(new Set(PICTURES).size, PICTURES.length);
  // Drawn from the name but never carrying it: a plan's words cannot reach the markup.
  const svg = itemPicture('<img src=x onerror=alert(1)>');
  assert.match(svg, /^<svg class="ip"/);
  assert.ok(!svg.includes('onerror'));
});
