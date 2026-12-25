/* ============================================================
   What makes a thing dangerous to store in the wrong place, read off its
   name. One vocabulary for the validator's repairs (planSchema.js) and the
   browser's own placement (js/personalize.js), which used to keep two lists
   that disagreed: the server knew "sprays" and "syringes", the browser knew
   "paint", "ammonia" and "batteries", so the same item was a hazard on one
   side of the wire and ordinary stock on the other.

   Pure: no zod, no Deno, no DOM, so the browser can import it (build-site.sh
   copies it beside scanSchema.js).
   ============================================================ */

/* Chemicals and medicine. Cooking spray and oil spray are food. Vitamins are
   on the list because gummy vitamins are a real poisoning risk. */
const CHEMICAL_NAME = /\b(?:bleach|clean(?:ing|ers?|ser)|detergents?|disinfect\w*|sprays?|medicines?|medications?|meds|pills?|vitamins?|supplements?|pesticides?|insecticides?|poisons?|chemicals?|solvents?|paints?|ammonia|lighter fluid|antifreeze|batter(?:y|ies)|(?:dishwasher|laundry|detergent|tide) pods?)\b/i;
const NOT_CHEMICAL = /\bcooking spray\b|\boil spray\b|\bprotein supplements?\b/i;
const SHARP_NAME = /\b(?:knife|knives|blades?|razors?|scissors|syringes?|needles?|box cutters?)\b/i;

/* The medicines among them. They carry the same flag, because they need the
   same distance from children, but they are never kept with the cleaners: a
   bottle picked up by mistake is how people are poisoned. */
const MEDICINE_NAME = /\b(?:medicines?|medications?|meds|pills?|vitamins?|supplements?)\b/i;
export function isMedicine(name) {
  const n = String(name == null ? '' : name);
  return MEDICINE_NAME.test(n) && !NOT_CHEMICAL.test(n);
}

/** 'chemical', 'sharp' or null. */
export function hazardFlagFor(name) {
  const n = String(name == null ? '' : name);
  if (SHARP_NAME.test(n)) return 'sharp';
  if (CHEMICAL_NAME.test(n) && !NOT_CHEMICAL.test(n)) return 'chemical';
  return null;
}

/** Every hazard flag a name implies, as a list (the browser's shape):
    "Pet medication syringes" is both. */
export function hazardFlagsFor(name) {
  const n = String(name == null ? '' : name);
  return [
    ...(CHEMICAL_NAME.test(n) && !NOT_CHEMICAL.test(n) ? ['chemical'] : []),
    ...(SHARP_NAME.test(n) ? ['sharp'] : []),
  ];
}

/* Foods that poison a dog in the amounts a pantry holds. Narrow on purpose:
   onions and coffee are argued about, and a list that flags half the pantry
   stops being read. Sugar-free gum is the xylitol case. */
const DOG_TOXIC_NAME = /\b(?:chocolates?|cocoa|cacao|raisins?|grapes?|xylitol|sugar[- ]free gum|macadamias?)\b/i;
export function dogToxicFood(name) {
  return DOG_TOXIC_NAME.test(String(name == null ? '' : name));
}

/* Heavy by name, for the model that forgot the flag. A real pantry plan put
   canned goods on the top shelf with no "heavy" flag, so the overhead repair
   never saw them. Things a person lifts with two hands or in a stack: cans,
   appliances, bulk bags, cases of drinks, cast iron. A single "can opener"
   is not heavy. */
const HEAVY_NAME = /\b(?:canned|cans|tins|tinned|bulk|case of|cases of|appliances?|stand mixers?|mixers?|slow cookers?|instant pots?|pressure cookers?|air fryers?|blenders?|food processors?|dutch ovens?|cast iron|gallons?|jugs?|flour bags?|sugar bags?|rice bags?|bags? of (?:rice|flour|sugar|potatoes)|potatoes|water bottles|sodas?|drink cases?|paint cans?|kibble|dog food|cat food)\b/i;
const NOT_HEAVY = /\bcan openers?\b|\bempty\b/i;
export function heavyByName(name) {
  const n = String(name == null ? '' : name);
  return HEAVY_NAME.test(n) && !NOT_HEAVY.test(n);
}

/* Glass containers. "Glasses" alone are drinking glasses, often kept high on
   purpose, so they are not on the list. */
const BREAKABLE_NAME = /\b(?:bottles?|bottled|jars?|jugs?|carafes?|decanters?)\b|\bglass\b(?!es)/i;
const GLASS_CONTAINER = /\bglass\b(?!es)/i;
const CONTAINER_WORD = /\b(?:bottles?|bottled|jars?|jugs?)\b/i;

/** 'heavy', 'breakable' or null: what makes an item unsafe over someone's head. */
export function overheadKind(item) {
  const flags = (item && item.flags) || [];
  const name = String((item && item.name) || '');
  if (flags.includes('heavy') || heavyByName(name)) return 'heavy';
  if (flags.includes('fragile') && BREAKABLE_NAME.test(name)) return 'breakable';
  if (GLASS_CONTAINER.test(name) && CONTAINER_WORD.test(name)) return 'breakable';
  return null;
}

/* Who is in the house, in the terms the placement rules need. Every rule
   reads this one function so the server repair, the validator and the
   browser agree.

   - youngKids: a child aged 9 or under, or kids with no age given. An age
     nobody gave is not evidence of an older child.
   - dog / cat: the pet types the user gave. A pet of a type nobody named
     ("Other", or pets with no type) counts as a climber, because the prompt
     already says a pet type nobody can identify gets a latch, not height.
   - unknown: the household step was never answered, so nobody has said
     there are no children. Hazards still go out of reach, but no safety
     badge can be set, since the validator rejects a badge for a household
     with no kids and no pets. */
export const YOUNG_KID_MAX_AGE = 9;
export function householdRisk(household) {
  const h = household && typeof household === 'object' ? household : null;
  const kids = (h && h.kids) || {};
  const pets = (h && h.pets) || {};
  const kidsPresent = kids.present === true;
  const ageYears = kids.ageYears;
  const youngKids = kidsPresent
    && (!ageYears || !Number.isFinite(Number(ageYears.min)) || Number(ageYears.min) <= YOUNG_KID_MAX_AGE);
  const petsPresent = pets.present === true;
  const types = (Array.isArray(pets.types) ? pets.types : []).map((t) => String(t).toLowerCase());
  const dog = petsPresent && types.includes('dog');
  const cat = petsPresent && (types.includes('cat') || types.includes('other') || !types.length);
  const unknown = !h || kids.answered === false;
  return { kidsPresent, youngKids, petsPresent, dog, cat, unknown };
}
