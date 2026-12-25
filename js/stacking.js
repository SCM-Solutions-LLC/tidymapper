/* What can stand on what, when one thing is put directly on another.

   Saawan, 12-25: "people even place products on top of each other". A riser
   and a bin were the only ways to use the room over a thing. A stack needs a
   flat, firm thing below and something steady above, and this says which are
   which from the words of the plan. When it is not sure it says no: the thing
   then stands beside, as it always has.

   Pure, for the wall view, the 3D view and the plan's own drawing alike. A
   stack is saved as `spot: 'on:<item id>'` on the thing above
   (js/wallView.js). */

/** As many things as one stack is drawn with. */
export const MOST_HIGH = 3;

const CLOTH = new Set(['linen', 'garment']);
const FIRM = new Set(['can', 'container', 'food', 'dish']);
/* Crushed, round, open at the top, or not something anyone stands things on. */
const SOFT = /\begg|bread|\bbuns?\b|bagel|tortilla|\bchips?\b|\bcakes?\b|pastr|salad|\bfruit|vegetable|produce|snack|granola|berr(?:y|ies)|\bbags?\b|pouch|packet|purse|luggage|basket|\bglass(?:es)?\b|stemware|\bvases?\b|candle|flower|plant|lamp|blender|mixer|toaster|vacuum|helmet|\bballs?\b|\btoys?\b|\biron\b|\bfans?\b|creamer|detergent|softener|equipment|scar(?:f|ves)|lights|\bmeat\b|chicken|poultry|\bfish\b/i;
const OPEN_BIN = /\b(?:bins?|caddy|organizers?|crates?|trays?|dispensers?)\b/i;
const STACKS_ANYWAY = /frozen|\bboxe?s?\b|\bcases?\b|stack|\blids?\b/i;
/* Rolls off, drips on what is below, or falls and breaks. */
const NOT_UP = /\braw\b|\bmeat\b|chicken|poultry|\bfish\b|\bglass(?:es)?\b|stemware|\bvases?\b|\bballs?\b|lamp|vacuum|\bfruit\b|vegetable|produce/i;

const flagged = (thing, flag) => (thing.flags || []).includes(flag);
const plain = (thing) => !!thing && !thing.container && !thing.organizer && !thing.riserKind;

/** Whether something can stand on this. `w` and `h` in inches, when known. */
export function firmTop(thing) {
  if (!plain(thing) || flagged(thing, 'fragile')) return false;
  const name = String(thing.name || '');
  if (thing.kind === 'linen' || thing.kind === 'garment') return !/pillow|duvet|comforter/i.test(name);
  if (!FIRM.has(thing.kind)) return false;
  if ((SOFT.test(name) || OPEN_BIN.test(name)) && !(STACKS_ANYWAY.test(name) && !/\begg|\bglass(?:es)?\b/i.test(name))) return false;
  // A tall narrow thing tips.
  return !(thing.h && thing.w && thing.h > thing.w * 2.2);
}

/** Whether `top` can stand on `base`. */
export function sitsOn(top, base) {
  if (!firmTop(base) || !plain(top) || top === base) return false;
  const name = String(top.name || '');
  if (flagged(top, 'heavy') && !flagged(base, 'heavy')) return false;
  if (flagged(top, 'sharp') || (flagged(top, 'chemical') && !flagged(base, 'chemical'))) return false;
  if (CLOTH.has(base.kind)) return CLOTH.has(top.kind);
  if (!FIRM.has(top.kind) && !CLOTH.has(top.kind) && top.kind !== 'small-item') return false;
  if (NOT_UP.test(name) && !/frozen/i.test(name)) return false;
  return !(top.w && base.w && top.w > base.w * 1.5 + 0.5);
}

/** The id under a saved spot `on:<id>`, or ''. */
export const stackedOnId = (spot) => (typeof spot === 'string' && spot.startsWith('on:') ? spot.slice(3) : '');
