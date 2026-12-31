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

/* A tester's pantry, 2026-12-30: chip bags drawn as handbags, French fried
   onions as an onion bulb, a box of graham crackers as a jar of jam and the
   smallest bottles on the shelf as shipping cartons. "It's creating
   confusion", they said, and stopped trusting the plan. Every name here is
   one a real plan used and an earlier rule read by a word inside it. */
test('a food is not drawn as the thing a word in its name also means', () => {
  for (const [name, picture] of Object.entries({
    'Chip bags': 'snack', 'Gnocchi bags': 'pasta', 'Overflow bulk bags': 'totes', 'Bags & purses': 'handbag', 'Gym bag': 'handbag',
    'French fried onions': 'snack', Onions: 'onion', 'Taco seasoning': 'snack',
    'Honey Maid graham crackers': 'crackers', 'Honey jar': 'jam', 'Crackers and fruit pouches': 'crackers',
    'Pure vanilla extract': 'sauce', 'Almond extract': 'sauce', 'Pumpkin spice syrup': 'sauce',
    'Crushed tomatoes (can)': 'can', 'Canned tomatoes and beans': 'can', 'Canned tuna and fish': 'can', 'Canned drinks': 'soda',
    'Baking soda': 'flour', 'Corn meal': 'flour', 'Gingerbread cake & cookie mix': 'crackers', Bread: 'bread',
    'Spice packets': 'snack', Ice: 'ice', 'Steamer meals': 'frozenmeal', 'Curling iron': 'hairtool',
    'Whisks and tongs': 'utensils', 'Wine rack bottles': 'wine', 'Teacup and saucer': 'coffee', 'Sauce cups': 'saucecup',
    'Can openers and scissors': 'utensils', 'Rice cooker': 'appliance', 'Paint cans': 'paint', 'Lime green lidded cup': 'glasses',
    'Bags of rice, lentils and oats': 'pasta', Oats: 'cereal', 'Protein bars': 'snack', 'Laundry hamper': 'basket',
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
