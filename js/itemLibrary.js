/* The ready-made things someone can add to a space by name (Saawan, 12-18:
   items come from the photo scan, from "a ready-made library", or typed in).
   Names only: what a thing is drawn as and its rough size come from the
   name, the same way a plan's own items get theirs (three/itemKinds.js,
   three/capacity.js). Rough sizes are the point; nobody measures a jar. */

const LIBRARY = {
  fridge: [
    ['Drinks', ['Milk', 'Juice', 'Water bottle', 'Soda cans', 'Coffee creamer']],
    ['Dairy and eggs', ['Eggs', 'Butter', 'Cheese', 'Yogurt', 'Sour cream jar']],
    ['Produce', ['Apples', 'Carrots', 'Lettuce', 'Tomatoes', 'Berries', 'Lemons']],
    ['Jars and sauces', ['Ketchup', 'Mustard', 'Mayo', 'Salsa', 'Pickles', 'Jam', 'Salad dressing']],
    ['Meals', ['Leftovers', 'Lunch meat', 'Raw meat', 'Frozen meals', 'Frozen vegetables', 'Ice cream']],
  ],
  pantry: [
    ['Boxes and bags', ['Cereal', 'Pasta', 'Rice', 'Flour', 'Sugar', 'Crackers', 'Chips']],
    ['Cans and jars', ['Canned soup', 'Canned beans', 'Canned tomatoes', 'Peanut butter jar', 'Spices', 'Honey jar']],
    ['Bottles', ['Olive oil', 'Vinegar', 'Soy sauce', 'Syrup', 'Water bottles']],
    ['Snacks', ['Snack bars', 'Fruit snacks', 'Popcorn', 'Cookies']],
    ['Other', ['Paper towels', 'Lunch boxes', 'Baking box']],
  ],
  cabinet: [
    ['Dishes', ['Plates', 'Bowls', 'Mugs', 'Glasses', 'Kids cups']],
    ['Cooking', ['Pots', 'Pans', 'Mixing bowls', 'Baking sheets', 'Food containers']],
    ['Other', ['Water bottles', 'Spices', 'Coffee', 'Tea']],
  ],
  drawers: [
    ['Kitchen', ['Forks and spoons', 'Cooking utensils', 'Scissors', 'Dish towels', 'Foil and wrap']],
    ['Junk drawer', ['Batteries', 'Tape', 'Charging cables', 'Pens', 'Small tools']],
  ],
  closet: [
    ['Clothes', ['Shirts', 'Pants', 'Dresses', 'Jackets', 'Sweaters', 'Folded tees']],
    ['Shoes and bags', ['Sneakers', 'Boots', 'Slippers', 'Purses', 'Luggage']],
    ['Other', ['Blankets', 'Hats box', 'Kids toys box']],
  ],
  dresser: [
    ['Folded', ['Folded tees', 'Sweaters', 'Jeans', 'Pajama pants', 'Socks box', 'Underwear box']],
  ],
  bathroom: [
    ['Daily', ['Shampoo', 'Conditioner', 'Lotion', 'Toothpaste box', 'Makeup', 'Skincare']],
    ['Backstock', ['Towels', 'Washcloths', 'Cleaner spray', 'Toilet paper box', 'First aid box']],
  ],
  linen: [
    ['Linens', ['Bath towels', 'Hand towels', 'Sheets', 'Pillowcases', 'Blankets', 'Spare pillow']],
    ['Other', ['Cleaner spray', 'Toilet paper box', 'Medicine box']],
  ],
  garage: [
    ['Tools', ['Hand tools', 'Power tools', 'Extension cords', 'Hardware jars', 'Tape']],
    ['Supplies', ['Paint cans', 'Cleaner spray', 'Motor oil', 'Garden box']],
    ['Gear', ['Sports box', 'Kids toys box', 'Camping tote', 'Holiday tote', 'Boots']],
  ],
  workbench: [
    ['Tools', ['Hammer', 'Screwdrivers', 'Wrenches', 'Power tools', 'Tape']],
    ['Hardware', ['Screws jar', 'Nails jar', 'Fasteners', 'Batteries', 'Cords']],
  ],
};

/** The groups offered for a space: `[{ label, items: [name] }]`. */
export function libraryFor(space) {
  return (LIBRARY[space] || LIBRARY.pantry).map(([label, items]) => ({ label, items: items.slice() }));
}

/** What someone typed, as a thing's name: trimmed, one line, at most 28 characters. */
export function cleanItemName(text) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, 28);
}
