/* Pure semantic classifier shared by the 3D renderer and tests. 3D objects
   should read as the thing named in the plan, not as interchangeable boxes. */

/** @type {[string, RegExp][]} */
const RULES = [
  // Drinks sold in cans, before "water" and "beer" read them as bottles. A
  // case of them is a box, and a bottle that says so stays a bottle.
  ['container', /(?:la ?croix|seltzer|beer|soda|water|shakes?)\b.*\b(?:box|case|pack)\b/i],
  ['can', /^(?!.*\bbottles?\b).*(?:\b(?:beer|soda|drink|seltzer|water) cans?\b|la ?croix|seltzer|sparkling water)/i],
  ['shoe', /shoe|boot|sneaker|slipper/i],
  ['linen', /towel|linen|bedding|blanket|duvet|sheet|pillow|washcloth|knit|tee|sweater|folded/i],
  ['bottle', /bottle|spray|refill|skincare|makeup|shampoo|conditioner|lotion|cleaner|drink|coffee|tea|sauce|juice|milk|beer|soda|wine|water|ketchup|mustard|mayo|creamer|dressing|syrup|\boils?\b|vinegar/i],
  ['can', /\bcan(?:ned|s)?\b|jar|spice|paint|yogurt|jam\b|jelly|pickle|salsa|pepperoncini/i],
  ['dish', /plate|bowl|mug|glass|dish/i],
  ['tool', /tool|utensil|scissor|hammer|driver|wrench|cord|cable|batter(?:y|ies)|fastener|hardware|tape/i],
  ['produce', /carrot|potato|onion|garlic|apple|orange|lemon|lime|tomato|pepper(?!oncini)|cucumber|zucchini|squash|avocado|banana|berr(?:y|ies)|grape|melon|celery|broccoli|cabbage|lettuce|greens?\b|herbs?\b|mushroom/i],
  ['food', /fruit|vegetable|produce|meat|fish|snack|breakfast|pasta|grain|meal|food/i],
  ['container', /bin|basket|box|tote|luggage|bag|purse|container|backstock|overflow/i],
  ['garment', /shirt|blouse|blazer|jacket|dress|skirt|pants|jeans|clothes|clothing|coat|top|wear|outfit/i],
];

export function semanticItemKind(name, surface) {
  if (surface === 'rod') return 'garment';
  if (surface === 'pegboard') return 'tool';
  const text = String(name || '');
  for (const [kind, pattern] of RULES) {
    // Folded: a shirt in a drawer was drawn standing up on a hanger.
    if (pattern.test(text)) return kind === 'garment' && surface === 'drawer' ? 'linen' : kind;
  }
  return surface === 'drawer' ? 'small-item' : 'container';
}

/* A potato is brown and has no stem. The palette deals colours in turn, and
   a round red thing with a stem reads as an apple. */
const POTATO = /\b(?:potato(?:es)?|yams?)\b/i;
export const isPotato = name => POTATO.test(String(name || ''));

export const ITEM_HEIGHTS = {
  garment: { s: 14, m: 20, l: 28 },
  shoe: { s: 4, m: 5, l: 6.5 },
  linen: { s: 4, m: 6, l: 8 },
  bottle: { s: 5, m: 8, l: 11 },
  can: { s: 4.5, m: 6, l: 8 },
  dish: { s: 5, m: 7, l: 9 },
  tool: { s: 6, m: 9, l: 12 },
  food: { s: 5, m: 7, l: 9 },
  produce: { s: 3, m: 4, l: 5.5 },
  container: { s: 5, m: 7, l: 10 },
  'small-item': { s: 4, m: 6, l: 8 },
};

export function semanticItemHeight(kind, size) {
  const values = ITEM_HEIGHTS[kind] || ITEM_HEIGHTS.container;
  return values[size] || values.m;
}
