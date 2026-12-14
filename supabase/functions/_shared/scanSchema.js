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
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) return null;
  const cap = Number.isInteger(shelfCount) && shelfCount > 0 ? shelfCount : SCAN_SHELVES_MAX;
  return n < cap ? n : null;
}

/**
 * Clean a scan answer. Anything malformed is dropped rather than rejected:
 * the scan only pre-fills answers the user can see and change, so a partial
 * answer is still useful and a rejected one would cost them the whole read.
 *
 * @param {any} raw  the model's JSON
 * @param {{setups?: string[], categories?: string[]}} [allowed]  ids and chip labels the step offers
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
  const seenNames = new Set();
  for (const it of Array.isArray(r.items) ? r.items : []) {
    if (!it || typeof it !== 'object') continue;
    const name = clean(it.name).slice(0, NAME_MAX);
    if (!name || VAGUE.test(name) || seenNames.has(name.toLowerCase())) continue;
    const n = Math.round(Number(it.count));
    const flags = (Array.isArray(it.flags) ? it.flags : []).filter((f) => ITEM_FLAGS.has(f));
    items.push({
      name,
      shelf: shelfOf(it.shelf, shelfCount),
      count: Number.isFinite(n) && n >= 1 ? Math.min(n, 99) : null,
      flags: [...new Set(flags)],
    });
    seenNames.add(name.toLowerCase());
    if (items.length >= SCAN_ITEMS_MAX) break;
  }

  return { seenSetup, shelfCount, size, containers, categories, items };
}

/* True when the answer has anything worth showing. */
export function scanHasContent(scan) {
  return !!(scan && (scan.seenSetup || scan.shelfCount || scan.size
    || scan.containers.length || scan.categories.length || scan.items.length));
}

/* What the full analysis is told about the read, as plain lines for its
   untrusted context block. Item names came out of a model reading packaging,
   so they stay data there like everything else the user can edit. */
export function scanContextLines(scan) {
  if (!scanHasContent(scan)) return [];
  const lines = [];
  if (scan.items.length) {
    lines.push('Items read off their photos earlier, with the shelf each is on now (0 is the top): '
      + scan.items.map((i) => `${i.count && i.count > 1 ? `${i.count}x ` : ''}${i.name}${Number.isInteger(i.shelf) ? ` (shelf ${i.shelf})` : ''}${i.flags.length ? ` [${i.flags.join(', ')}]` : ''}`).join('; ') + '.');
  }
  if (scan.containers.length) {
    lines.push('Containers already in the space: ' + scan.containers.map((c) => containerLabel(c.type, c.count)).join(', ') + '.');
  }
  return lines;
}
