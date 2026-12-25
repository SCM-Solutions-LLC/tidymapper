/* ============================================================
   The quick photo read (scan-space) and what the wizard may take from it.

   The full analysis runs only after Review, so every question before it used
   to be the same fixed list for everyone, and the photos step pre-filled
   nothing with a real backend (capture.js). scan-space reads the photos the
   moment they are added and returns a small inventory the next steps offer as
   "we saw this, fix anything": the setup card, a rough size, the shelf count,
   the containers already in the space, the contents chips, and the things on
   each shelf.

   Shared by the edge function (to clean the model's answer before it leaves
   the server) and the browser (to clean whatever arrives, and to hold the
   answer to the lists the step actually offers). Pure: no Deno, no DOM.
   ============================================================ */

/* Containers someone may already own. A subset of the plan's productNeeds
   types plus the plain household ones (jars, trays, boxes) that are not
   products we suggest but are things a plan can reuse. */
export const SCAN_CONTAINERS = [
  'basket', 'clear-bin', 'turntable', 'can-riser', 'shelf-riser', 'door-rack',
  'airtight-container', 'drawer-organizer', 'hook-rack', 'jar', 'tray', 'box',
];

/* Words for the chips. Plural forms are built by containerLabel. */
const CONTAINER_WORDS = {
  'basket': ['basket', 'baskets'],
  'clear-bin': ['clear bin', 'clear bins'],
  'turntable': ['turntable', 'turntables'],
  'can-riser': ['can riser', 'can risers'],
  'shelf-riser': ['shelf riser', 'shelf risers'],
  'door-rack': ['door rack', 'door racks'],
  'airtight-container': ['airtight container', 'airtight containers'],
  'drawer-organizer': ['drawer organizer', 'drawer organizers'],
  'hook-rack': ['hook rack', 'hook racks'],
  'jar': ['jar', 'jars'],
  'tray': ['tray', 'trays'],
  'box': ['box', 'boxes'],
};

export function containerLabel(type, count) {
  const w = CONTAINER_WORDS[type];
  if (!w) return '';
  const n = Number.isInteger(count) && count > 0 ? count : 1;
  return `${n} ${n === 1 ? w[0] : w[1]}`;
}

export const SCAN_ITEMS_MAX = 40;
export const SCAN_SHELVES_MAX = 12;
const ITEM_FLAGS = new Set(['chemical', 'sharp', 'heavy', 'fragile']);
/* Which door bin a thing stands in, on a fridge with two doors. Without it
   every door item reached the plan with no place at all, and the 12-24 live
   run left the fullest bin (right door, bottom) out of the map. */
export const DOOR_SPOTS = ['left top', 'left middle', 'left bottom', 'right top', 'right middle', 'right bottom'];

/* Frozen desserts, which cannot be kept anywhere but a freezer. */
export const FROZEN_DESSERT = /\b(?:ice[- ]?cream|gelato|sorbet|popsicles?|ice pops?)\b/i;

/* Which wall a thing is on in a multi-wall space (an L-shape, a U-shaped
   walk-in), the plan's own wall names (planSchema.js WALLS). Null for a
   single unit or when the model cannot tell. */
export const SCAN_WALLS = ['left', 'back', 'right', 'front'];
const NAME_MAX = 48;

/* Size bounds, in inches. Wider than any setup the wizard offers, so a real
   walk-in is never clipped; anything outside them is a misread, not a room. */
const SIZE_BOUNDS = { w_in: [8, 200], h_in: [8, 120], d_in: [4, 144] };

// eslint-disable-next-line no-control-regex
const clean = (s) => String(s == null ? '' : s).replace(/[\x00-\x1F\x7F]/g, ' ').replace(/\s+/g, ' ').trim();

/* A thing named by where it sits or its colour ("Red item bottom right")
   tells nobody what it is, the same rule the plan's "spotted" list keeps. */
const VAGUE = /^(?:(?:red|blue|green|yellow|white|black|brown|grey|gray|orange|pink|purple|small|large|big|misc(?:ellaneous)?|various|assorted|other|unknown)\s+)*(?:item|items|thing|things|object|objects|stuff|misc)$/i;

function shelfOf(v, shelfCount) {
  // Number(null) is 0, the top shelf: an unknown level must stay unknown.
  if (v == null || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) return null;
  const cap = Number.isInteger(shelfCount) && shelfCount > 0 ? shelfCount : SCAN_SHELVES_MAX;
  return n < cap ? n : null;
}

/* Words that say how a thing is packed, not what it is. Dropped when deciding
   whether two names are the same thing. */
const PACKING = new Set(['can', 'canned', 'tin', 'tinned', 'jar', 'jarred', 'bag', 'bagged', 'box', 'boxed',
  'bottle', 'bottled', 'pack', 'packet', 'container', 'tub', 'of', 'the', 'a', 'and', 'in', 'some', 'assorted']);

/* The name itself, case and plurals aside: "Onions" and "onion" are the same
   words, "Black beans (cans)" and "Canned black beans" are not (their
   itemKey is the same, which says they may be one thing, not that they are). */
export function nameKey(name) {
  return clean(name).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('es') && /(?:ch|sh|x|ss|o)es$/.test(w) ? w.slice(0, -2)
      : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');
}

/* "Black beans (cans)", "Canned black beans" and "black bean" share one key. */
export function itemKey(name) {
  const words = clean(name).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('es') && /(?:ch|sh|x|ss|o)es$/.test(w) ? w.slice(0, -2)
      : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .filter((w) => !PACKING.has(w) && !PACKING.has(w + 's'));
  return [...new Set(words)].sort().join(' ') || clean(name).toLowerCase();
}

/* A name that is only an organizer, maybe with a material or colour, and no
   contents. Returns its container type, null for an organizer with no type
   on the list, and undefined for anything that is not just an organizer.
   "Jar of peanut butter" and "Dog food bin" name what is stored, so they stay
   items. */
const ORGANIZER_DESCRIBERS = '(?:(?:empty|wire|woven|fabric|wicker|seagrass|rattan|clear|plastic|glass|mason|metal|mesh|acrylic|stackable|lidded|pull[- ]?out|tiered|small|large|big|white|black|gr[ae]y|beige|brown|storage|pantry|\\d+)\\s+)*';
/** @type {[RegExp, string | null][]} */
const ORGANIZER_ONLY = [
  [/^can (?:racks?|risers?|organi[sz]ers?|dispensers?)$/, 'can-riser'],
  [/^(?:spice (?:racks?|risers?|shelf|shelves)|shelf risers?|step shel(?:f|ves))$/, 'shelf-riser'],
  [/^(?:lazy susans?|turntables?)$/, 'turntable'],
  [/^(?:over[- ]the[- ]door |door )(?:racks?|organi[sz]ers?)$/, 'door-rack'],
  [/^(?:baskets?|bins?)$/, null],
  [/^(?:jars?|canisters?)$/, 'jar'],
  [/^(?:airtight )?(?:food )?(?:containers?|canisters?)$/, 'airtight-container'],
  [/^(?:drawers?|drawer organi[sz]ers?|basket drawers?)$/, 'drawer-organizer'],
  [/^(?:hooks?|hook racks?)$/, 'hook-rack'],
  [/^trays?$/, 'tray'],
];
export function organizerType(name) {
  const n = clean(name).toLowerCase();
  // "Glass jars (dry goods)" says what is inside: that is stored food.
  if (/[(:]|\b(?:of|with)\b/.test(n)) return undefined;
  const head = n.replace(new RegExp('^' + ORGANIZER_DESCRIBERS), '');
  for (const [re, type] of ORGANIZER_ONLY) {
    if (!re.test(head)) continue;
    if (type !== null) return type;
    /* A bare "basket" or "bin": woven, wicker and fabric ones are baskets,
       clear ones are clear bins. */
    return /\bclear|acrylic|plastic\b/.test(n) ? 'clear-bin' : 'basket';
  }
  return undefined;
}

/**
 * Clean a scan answer. Anything malformed is dropped rather than rejected:
 * the scan only pre-fills answers the user can see and change, so a partial
 * answer is still useful and a rejected one would cost them the whole read.
 *
 * @param {any} raw  the model's JSON
 * @param {{setups?: string[], categories?: string[], space?: string}} [allowed]  ids and chip labels the step offers
 */
export function normalizeScan(raw, allowed = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const setups = Array.isArray(allowed.setups) ? allowed.setups : null;
  const cats = Array.isArray(allowed.categories) ? allowed.categories : null;

  const seenSetup = typeof r.seenSetup === 'string' && (!setups || setups.includes(r.seenSetup)) ? r.seenSetup : null;

  const sc = Number(r.shelfCount);
  const shelfCount = Number.isInteger(sc) && sc >= 1 && sc <= SCAN_SHELVES_MAX ? sc : null;

  let size = null;
  if (r.size && typeof r.size === 'object') {
    const s = {};
    let ok = true;
    for (const [k, [lo, hi]] of Object.entries(SIZE_BOUNDS)) {
      const v = Math.round(Number(r.size[k]));
      if (!Number.isFinite(v) || v < lo || v > hi) { ok = false; break; }
      s[k] = v;
    }
    if (ok) size = s;
  }

  const containers = [];
  const seenTypes = new Set();
  for (const c of Array.isArray(r.containers) ? r.containers : []) {
    if (!c || !SCAN_CONTAINERS.includes(c.type) || seenTypes.has(c.type)) continue;
    const n = Math.round(Number(c.count));
    containers.push({ type: c.type, count: Number.isFinite(n) && n >= 1 ? Math.min(n, 50) : 1 });
    seenTypes.add(c.type);
  }

  /* Chips are matched case-insensitively and returned in the step's own
     spelling, so "canned goods" ticks "Canned goods". */
  const categories = [];
  for (const c of Array.isArray(r.categories) ? r.categories : []) {
    const name = clean(c);
    if (!name) continue;
    const hit = cats ? cats.find((x) => x.toLowerCase() === name.toLowerCase()) : name.slice(0, NAME_MAX);
    if (hit && !categories.includes(hit)) categories.push(hit);
  }

  const items = [];
  const byKey = new Map();
  for (const it of Array.isArray(r.items) ? r.items : []) {
    if (!it || typeof it !== 'object') continue;
    const name = clean(it.name).slice(0, NAME_MAX);
    if (!name || VAGUE.test(name)) continue;
    const n = Math.round(Number(it.count));
    const count = Number.isFinite(n) && n >= 1 ? Math.min(n, 99) : null;
    /* An organizer named as an item ("Spice rack", "Glass jars", "Can rack")
       is something they own, not something to place: it goes to containers,
       where the plan reuses it instead of shelving it (12-14 live test). */
    const organizer = organizerType(name);
    if (organizer !== undefined) {
      if (organizer) {
        const have = containers.find((c) => c.type === organizer);
        if (have) have.count = Math.max(have.count, count || 1);
        else { containers.push({ type: organizer, count: count || 1 }); seenTypes.add(organizer); }
      }
      continue;
    }
    const flags = [...new Set((Array.isArray(it.flags) ? it.flags : []).filter((f) => ITEM_FLAGS.has(f)))];
    const wall = SCAN_WALLS.includes(it.wall) ? it.wall : null;
    const uncertain = it.uncertain === true;
    const door = (allowed.space === undefined || allowed.space === 'fridge') && DOOR_SPOTS.includes(it.door) ? it.door : null;
    const shelf = door ? null : shelfOf(it.shelf, shelfCount);
    /* An unsure "ice cream" on a fresh-food shelf is a misread: it would have
       melted. Three live runs read a vanilla protein-shake case that way,
       and the plan then sent the shakes to the freezer. A guess that cannot
       be true is left out, like anything else the read could not name. */
    if (allowed.space === 'fridge' && uncertain && (shelf !== null || door) && FROZEN_DESSERT.test(name)) continue;
    /* Several photos of one space show the same things twice, and the model
       can name them two ways ("Black beans (cans)", "Canned black beans").
       When it is the same thing: one entry, the larger count (photos
       overlap, so counts never add up), every flag either copy had, and
       every name it was given (seenAs), so a scorer can trace what was
       merged.

       Only the same thing in the same place is merged. Two known shelves
       that differ, or two known walls that differ, are two places and so
       two things: the round-2 benchmark read "Cereal boxes" on one shelf and
       "Cereal" in containers two shelves down, and an L-shaped pantry has
       a shelf 2 on each wall. A copy with no shelf is merged only when it
       carries the very same name; a reworded copy with no location is kept,
       because merging on a guess silently loses a real item. */
    const key = itemKey(name);
    const sameName = (d) => nameKey(d.name) === nameKey(name);
    const samePlace = (d) => (d.wall == null || wall == null || d.wall === wall)
      // Two bins are two places, and so are a bin and a shelf.
      && (d.door == null || door == null || d.door === door)
      && !(d.door != null && shelf != null) && !(door != null && d.shelf != null)
      && ((d.shelf != null && shelf != null && d.shelf === shelf)
        || (d.shelf == null && shelf == null)
        || ((d.shelf == null || shelf == null) && sameName(d)));
    const dup = (byKey.get(key) || []).find(samePlace);
    if (dup) {
      if (count && (!dup.count || count > dup.count)) dup.count = count;
      for (const f of flags) if (!dup.flags.includes(f)) dup.flags.push(f);
      if (dup.shelf == null) dup.shelf = shelf;
      if (dup.wall == null) dup.wall = wall;
      if (dup.door == null && door) dup.door = door;
      if (!uncertain) delete dup.uncertain;
      if (!sameName(dup)) dup.seenAs = [...new Set([...(dup.seenAs || []), name])];
      continue;
    }
    if (items.length >= SCAN_ITEMS_MAX) continue;
    const entry = { name, shelf, count, flags };
    if (wall) entry.wall = wall;
    if (door) entry.door = door;
    if (uncertain) entry.uncertain = true;
    items.push(entry);
    byKey.set(key, [...(byKey.get(key) || []), entry]);
  }

  /* A thing the read named says which chip it belongs to even when the
     model did not tick that chip: a live run on a real pantry (12-14) listed
     cereal boxes and left Breakfast unticked. Only options the step offers. */
  if (cats) {
    for (const hit of impliedCategories(items, cats)) if (!categories.includes(hit)) categories.push(hit);
  }

  /* A fridge's door bins and crisper drawers are part of the appliance, not
     organizers someone bought. The live French-door run (12-16) read six
     door bins as "door-rack" and the two crispers as "drawer-organizer",
     and the plan then told the owner to "split the crispers with the
     existing drawer organizers" they never had. Neither type is a thing a
     person adds to a fridge, so on a fridge both are dropped. */
  const owned = allowed.space === 'fridge'
    ? containers.filter((c) => !FRIDGE_BUILT_INS.includes(c.type))
    : containers;

  /* The same door bins are still the fridge's shape. Dropping them from the
     owned list (above) took away the only place the read said how many the
     doors hold, and the 12-17 re-run planned one row per door for six bins.
     So a fridge read reports them as part of the appliance: its own count,
     or the old door-rack count when a read still files them there. */
  const db = Math.round(Number(r.doorBins));
  const legacy = allowed.space === 'fridge' ? containers.find((c) => c.type === 'door-rack') : null;
  const doorBins = Number.isInteger(db) && db >= 1 && db <= DOOR_BINS_MAX ? db
    : legacy ? Math.min(DOOR_BINS_MAX, legacy.count) : null;
  const br = r.bottleRack && typeof r.bottleRack === 'object' ? r.bottleRack : null;
  const bottleRack = br ? { shelf: shelfOf(br.shelf, shelfCount) } : null;

  const out = { seenSetup, shelfCount, size, containers: owned, categories, items };
  if (doorBins) out.doorBins = doorBins;
  if (bottleRack) out.bottleRack = bottleRack;
  return out;
}

/* Organizer types a fridge already has built in (see normalizeScan). */
export const FRIDGE_BUILT_INS = ['door-rack', 'drawer-organizer'];
export const DOOR_BINS_MAX = 10;

/* Item words that settle a contents chip. Conservative on purpose: a ticked
   chip the user never chose is a zone in their plan. Keyed by a pattern on
   the start of the chip's label, so "Kids' snacks" is never ticked by a
   bag of chips: only the household can say there are kids. */
const CATEGORY_FROM_ITEMS = [
  [/^breakfast\b/i, /\b(?:cereals?|oats?|oatmeal|granola|pancake|waffle)\b/i],
  [/^canned\b/i, /\b(?:cans?|canned|tinned)\b/i],
  [/^snacks?$/i, /\b(?:snacks?|chips|crackers|pretzels|popcorn|granola bars?)\b/i],
  [/^baking$/i, /\b(?:flour|baking|sugar|sprinkles|cake mix|yeast)\b/i],
  [/^drinks?$/i, /\b(?:drinks?|sodas?|juices?|bottled water|sparkling water|coffee|tea)\b/i],
  [/^spices?\b/i, /\b(?:spices?|seasonings?|salt|pepper|oils?|vinegar|sauces?)\b/i],
  [/^pet\b/i, /\b(?:pet|dog|cat|kibble|litter)\b/i],
];

export function impliedCategories(items, options) {
  const out = [];
  for (const opt of Array.isArray(options) ? options : []) {
    const rule = CATEGORY_FROM_ITEMS.find(([re]) => re.test(opt));
    if (rule && (items || []).some((i) => rule[1].test(String(i && i.name || '')))) out.push(opt);
  }
  return out;
}

/* Whether a plan's own items already hold a contents chip, so the chip needs
   no item of its own. The 12-24 fridge plan listed La Croix and Modelo cans
   and then "Drinks" beside them. Kept apart from CATEGORY_FROM_ITEMS, which
   ticks chips nobody chose and so stays narrower than this. */
/** @type {[RegExp, RegExp][]} */
const CATEGORY_HELD_BY = [
  [/^drinks?$/i, /\b(?:drinks?|sodas?|juices?|(?:sparkling |bottled )?water|seltzers?|beers?|wines?|shakes?|la croix|(?:coffee|tea)(?! creamer)|milk)\b/i],
  [/^(?:fresh )?produce$/i, /\b(?:potato(?:es)?|carrots?|onions?|garlic|apples?|oranges?|lemons?|limes?|tomato(?:es)?|cucumbers?|avocados?|bananas?|berries|grapes?|celery|broccoli|cabbage|lettuce|greens?|herbs?|mushrooms?|zucchini|bell peppers?|vegetables?|fruits?)\b/i],
  [/^dairy\b/i, /\b(?:milk|cheeses?|yogh?urts?|(?<!(?:peanut|almond|nut|apple) )butter|creamers?|eggs?)\b/i],
  [/^condiments\b/i, /\b(?:ketchup|mustard|mayo(?:nnaise)?|sauces?(?! cups?)|salsa|dressings?|relish|pickles?|jams?)\b/i],
  [/^leftovers?$/i, /\b(?:leftovers?|takeout|take-out)\b/i],
];
export function categoryHeldBy(names, category) {
  const cat = String(category || '').trim();
  const rule = CATEGORY_HELD_BY.find(([re]) => re.test(cat));
  return !!rule && (names || []).some((n) => {
    const name = String(n || '').trim();
    return name.toLowerCase() !== cat.toLowerCase() && !/\bfrozen\b/i.test(name) && rule[1].test(name);
  });
}

/* Pets the read implies: a food bin, a litter box, treats. The household
   step starts at no pets, and the 12-14 live run saw a pet food bin and
   still planned for none, which matters because pet food and pet medicine
   are placed by who can reach them. Returns the household step's own pet
   types; a pet item that names no animal is 'Other'. */
/* An animal has to be named. "Treats" are as often the family's own
   cookies, and "litter" alone is rubbish; a pet the household never
   mentioned changes where the bleach goes, so a generic word is not enough
   to add one (2026-12-15 review). "Kibble" says dog or cat food, so it
   counts, as 'Other'. */
const PET_ITEM = /\b(?:pets?|dogs?|puppy|puppies|cats?|kittens?|kibble)\b/i;
const NOT_PET = /\bcat(?:s)?\s*(?:tongue|nip)?\s*cookies?\b|\bhot dogs?\b|\bcorn dogs?\b/i;
export function petsFromScan(scan) {
  const names = (scan && Array.isArray(scan.items) ? scan.items : [])
    .map((i) => String(i && i.name || '')).filter((n) => PET_ITEM.test(n) && !NOT_PET.test(n));
  if (!names.length) return [];
  const types = [];
  if (names.some((n) => /\b(?:dogs?|puppy|puppies)\b/i.test(n))) types.push('Dog');
  if (names.some((n) => /\b(?:cats?|kittens?)\b/i.test(n))) types.push('Cat');
  return types.length ? types : ['Other'];
}

/* Styles the space already shows. Twelve jars on the shelves is someone who
   decants; a row of baskets is someone who hides packaging. Matched on the
   style step's own labels, so a space without such a card gets nothing. */
/** @type {[RegExp, (n: Record<string, number>) => boolean][]} */
const STYLE_RULES = [
  [/\bclear containers\b/i, (n) => n.jar + n['airtight-container'] + n['clear-bin'] >= 6],
  [/\bbaskets?\b/i, (n) => n.basket >= 3],
];
export function stylesFromScan(scan, labels) {
  const n = Object.fromEntries(SCAN_CONTAINERS.map((t) => [t, 0]));
  for (const c of (scan && Array.isArray(scan.containers) ? scan.containers : [])) {
    if (c && c.type in n) n[c.type] += Number(c.count) || 0;
  }
  const out = [];
  for (const label of Array.isArray(labels) ? labels : []) {
    const rule = STYLE_RULES.find(([re]) => re.test(label));
    if (rule && rule[1](n)) out.push(label);
  }
  return out;
}

/* True when the answer has anything worth showing. */
export function scanHasContent(scan) {
  return !!(scan && (scan.seenSetup || scan.shelfCount || scan.size
    || scan.containers.length || scan.categories.length || scan.items.length || scan.doorBins || scan.bottleRack));
}

/* What the full analysis is told about the read, as plain lines for its
   untrusted context block. Item names came out of a model reading packaging,
   so they stay data there like everything else the user can edit. */
export function scanContextLines(scan) {
  if (!scanHasContent(scan)) return [];
  const lines = [];
  if (scan.items.length) {
    lines.push('Items read off their photos earlier, with the shelf each is on now (0 is the top): '
      + scan.items.map((i) => `${i.count && i.count > 1 ? `${i.count}x ` : ''}${i.name}${Number.isInteger(i.shelf) ? ` (${i.wall ? `${i.wall} wall, ` : ''}shelf ${i.shelf})` : i.door ? ` (${i.door.replace(' ', ' door, ')} bin)` : i.wall ? ` (${i.wall} wall)` : ''}${i.uncertain ? ' (partly seen, not sure)' : ''}${i.flags.length ? ` [${i.flags.join(', ')}]` : ''}`).join('; ') + '.');
  }
  if (scan.containers.length) {
    lines.push('Containers already in the space: ' + scan.containers.map((c) => containerLabel(c.type, c.count)).join(', ') + '.');
  }
  const builtIn = [];
  if (scan.doorBins) builtIn.push(`${scan.doorBins} door ${scan.doorBins === 1 ? 'bin' : 'bins'} across the doors`);
  if (scan.bottleRack) builtIn.push(`a wine or bottle rack${Number.isInteger(scan.bottleRack.shelf) ? ` at shelf ${scan.bottleRack.shelf}` : ''}`);
  if (builtIn.length) lines.push(`Built into the appliance, not organizers they own: ${builtIn.join('; ')}.`);
  return lines;
}

const singular = (w) => (w.length > 3 && !w.endsWith('ss') ? w.replace(/s$/, '') : w);
export const nameWords = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')
  .split(' ').filter(Boolean).map(singular);
/* Words that join a name and say nothing about the thing: "Glass jars of dry
   goods" and "Dry goods in glass jars" are one group. */
export const JOINING = new Set(['of', 'in', 'with', 'and', 'the', 'a', 'for']);
export const groupKey = (name) => [...new Set(nameWords(name).filter((w) => !JOINING.has(w)))].sort().join(' ');

/* Every copy of a thing that a plan lists twice, except the one to keep. The
   rule and its reasons are at dropSameNameTwice in planSchema.js. Rows are
   read raw (`level`) or as the browser stores them (`lv`).
   @param {any[]} map @param {boolean} fridge
   @returns {{row: any, item: any}[]} */
export function repeatedCopies(map, fridge) {
  const rows = Array.isArray(map) ? map : [];
  const wallOf = (row) => (row.wall == null ? '' : row.wall);
  if (!fridge && new Set(rows.map(wallOf)).size < 2) return [];
  const place = (row) => (fridge ? row : wallOf(row));
  const groups = new Map();
  for (const row of rows) {
    for (const item of row.items || []) {
      const key = groupKey(item && item.name);
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ row, item });
    }
  }
  const out = [];
  for (const list of groups.values()) {
    if (new Set(list.map((x) => place(x.row))).size < 2) continue;
    const words = nameWords(list[0].item.name);
    const score = ({ row }) => {
      const said = new Set(nameWords(`${row.level ?? row.lv} ${row.zone}`));
      return words.filter((w) => said.has(w)).length * 2 + (row.eye === true ? 1 : 0);
    };
    const keep = list.reduce((best, x) => (score(x) > score(best) ? x : best), list[0]);
    out.push(...list.filter((x) => place(x.row) !== place(keep.row)));
  }
  return out;
}
