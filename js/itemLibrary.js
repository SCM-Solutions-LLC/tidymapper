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

/* ---------- rough sizes by type ----------

   Saawan, 12-18: "rough sizes by type are enough". A can is not a drill and
   a drill is not a storage tote, so a thing someone adds is drawn at about
   the size of what its name says it is: inches across the front and tall,
   as it usually stands on a shelf (a hammer lies down, a suitcase stands
   up). The first rule that matches wins, so the narrow ones come first: a
   "Toothpaste box" is a small box, not a box. A name no rule knows keeps the
   rough size of its kind (three/itemKinds.js, three/capacity.js).

   The person can still say theirs is smaller or bigger: `s` and `l` scale
   the guess (SIZE_STEP), and that choice is what is saved, never inches. */
/** @type {[RegExp, number, number][]} */
const ROUGH = [
  // Big things first: a tote is a tote whatever is in it.
  [/\b(?:storage\s+)?totes?\b|camping|holiday|storage bin/i, 24, 14],
  [/luggage|suitcase|duffel/i, 15, 26],
  [/tool\s*box|toolbox|tool chest/i, 18, 9],
  [/sports|garden box|toys? box|toy bin|kids toys/i, 18, 12],
  [/paper towel/i, 11, 11],
  [/dog food|cat food|pet food|litter/i, 14, 18],
  [/board games?|puzzles?/i, 11, 3],
  [/toilet paper/i, 13, 10],
  [/laundry|hamper/i, 18, 22],
  [/pillow(?!case)/i, 20, 7],
  [/blanket|duvet|comforter|quilt/i, 16, 8],
  [/vacuum|broom|mop/i, 12, 40],
  // Small boxes before any box.
  [/toothpaste|floss/i, 8, 3],
  [/first aid|medicine/i, 9, 6],
  [/socks|underwear/i, 10, 5],
  [/hats? box/i, 16, 8],
  [/lunch ?box/i, 9, 7],
  [/baking box|baking soda/i, 4, 5],
  // Tools.
  [/power tool|drill|sander|saw\b/i, 9, 10],
  [/hammer/i, 13, 2],
  [/screwdriver|pliers/i, 8, 2],
  [/wrench/i, 10, 2],
  [/hand tools/i, 14, 4],
  [/extension cord|\bcords?\b|hose/i, 10, 5],
  [/screws|nails|fastener|hardware/i, 4, 5],
  [/paint/i, 7, 8],
  [/motor oil|antifreeze/i, 5, 9],
  [/small tools/i, 7, 2],
  [/batter(?:y|ies)/i, 4, 2],
  [/charging|cable|charger/i, 5, 2],
  [/\btape\b/i, 4, 4],
  [/scissor/i, 8, 1],
  [/pens?\b|pencil|marker/i, 6, 1],
  // Kitchen.
  [/baking sheet|sheet pan|cutting board/i, 17, 3],
  [/\bpots?\b|dutch oven|stock ?pot/i, 10, 7],
  [/\bpans?\b|skillet/i, 11, 3],
  [/mixing bowl/i, 10, 5],
  [/plates?\b/i, 11, 4],
  [/bowls?\b/i, 7, 4],
  [/\bmugs?\b|\bcups?\b/i, 4, 4],
  [/glass(?:es)?\b/i, 3, 5],
  [/food containers?|tupperware|leftover/i, 7, 4],
  [/utensil|forks|spoons|knives|silverware/i, 11, 2],
  [/foil|plastic wrap|\bwrap\b|zip ?lock|baggies/i, 12, 3],
  [/dish ?towel/i, 8, 2],
  [/cereal/i, 8, 12],
  [/pasta|spaghetti|noodle/i, 7, 10],
  [/rice|flour|sugar|potatoes|onions/i, 7, 10],
  [/chips|pretzel/i, 9, 11],
  [/crackers|cookies|snack bars|granola|fruit snacks/i, 7, 8],
  [/popcorn/i, 6, 8],
  [/soda cans|cans of soda|seltzer/i, 15, 5],
  [/water bottles? case|case of water/i, 11, 9],
  [/\bcan(?:ned|s)?\b|soup|beans/i, 3, 4.5],
  [/spice|seasoning/i, 2, 4],
  [/peanut butter|nutella/i, 4, 5],
  [/honey/i, 3, 6],
  [/olive oil|\boils?\b/i, 3, 11],
  [/vinegar|syrup|wine/i, 3, 11],
  [/soy sauce|hot sauce/i, 2.5, 7],
  [/coffee creamer|creamer/i, 3, 7],
  [/coffee/i, 5, 7],
  [/\btea\b/i, 5, 3],
  [/milk|gallon/i, 6, 10],
  [/juice|water bottle/i, 3.5, 10],
  [/eggs/i, 12, 3],
  [/butter|cheese|lunch meat|deli/i, 6, 2],
  [/yogurt|sour cream|cottage/i, 4, 4],
  [/ketchup|mustard|mayo|dressing|bbq/i, 3, 8],
  [/salsa|pickles?|jam\b|jelly|jar/i, 4, 5],
  [/apples|oranges/i, 8, 5],
  [/lettuce|cabbage|broccoli/i, 6, 6],
  [/carrots|celery|cucumber/i, 7, 2],
  [/tomatoes|lemons|limes|peppers/i, 6, 3],
  [/berries|grapes/i, 5, 3],
  [/raw meat|chicken|beef|steak|fish/i, 9, 3],
  [/frozen meals?|pizza/i, 9, 2],
  [/frozen vegetables|frozen fruit|peas/i, 7, 10],
  [/ice cream/i, 6, 5],
  // Closet, bath, linens (clothes on a rod keep the hanger spacing of their kind).
  [/boots?\b/i, 8, 12],
  [/sneakers|shoes?\b/i, 8, 5],
  [/slippers|sandals|flip ?flops/i, 8, 3],
  [/purses?|handbags?|backpack/i, 12, 9],
  [/hand towels?/i, 8, 3],
  [/washcloth/i, 6, 2],
  [/bath towels?|beach towels?|\btowels\b/i, 12, 5],
  [/sheets?\b/i, 12, 4],
  [/pillowcase/i, 10, 2],
  [/shampoo|conditioner|body wash|lotion|cleaner|spray|bleach|detergent/i, 4, 10],
  [/makeup|cosmetic/i, 8, 4],
  [/skincare|serum|toothbrush/i, 2, 5],
  // Anything else that names a container, roughly.
  [/basket/i, 14, 9],
  [/\bbins?\b|\bbox(?:es)?\b|crate/i, 13, 9],
];

/** How much smaller or bigger than the type's usual size a person said theirs is. */
export const SIZE_STEP = { s: 0.7, m: 1, l: 1.4 };
/** The sizes in the order a tap steps through them, and how each is said. */
export const SIZE_ORDER = ['s', 'm', 'l'];
export const SIZE_WORD = { s: 'Small', m: 'Medium', l: 'Large' };

/** About how wide and tall a thing named `name` is, in inches, at the size
 *  someone said (`s`, `m` or `l`): `{ w, h }`, or null when the name says
 *  nothing a rule knows and its kind's size is the guess. */
export function roughSize(name, size = 'm') {
  const text = String(name || '');
  const hit = ROUGH.find(([re]) => re.test(text));
  if (!hit) return null;
  const k = SIZE_STEP[size] || 1;
  return { w: Math.round(hit[1] * k * 10) / 10, h: Math.round(hit[2] * k * 10) / 10 };
}
