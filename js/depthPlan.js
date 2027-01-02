/* What stands at the back of a shelf and what stands in front.

   The first person to try the site (December 2026, docs/HANDOFF.md) read a
   plan that said which shelf and nothing more, and still doubted it would
   all fit: eight things on a 30 inch shelf only go in two rows. An organizer
   would say it in one breath: tall things and spares at the back, short and
   everyday things in front, so nothing hides.

   This says the same from what a row already holds: the names and their
   rough sizes. It is worked out here rather than asked of the model, so a
   saved plan and a sample plan say it too, and the page, the wall view and
   the 3D view cannot disagree. Once the owner arranges a shelf, theirs is
   the order that counts (js/arrangedPlan.js).

   Pure. */
import { roughSize } from './itemLibrary.js';
import { semanticItemKind, semanticItemHeight } from './three/itemKinds.js';

const SPARE = /\b(?:back ?stock|overflow|extras?|spares?|bulk|refills?|seasonal|holiday)\b/i;
const EVERYDAY = /\b(?:daily|every ?day|snacks?|lunch ?box(?:es)?|keys)\b/i;
const TWO_ROWS = 11;      // inches of shelf a second row needs
const THREE_ROWS = 12;    // and a third, when what stands there is small enough
const TALLER = 1.35;      // this much over the shortest thing counts as tall
const TALL = 6;           // and no thing under this hides anything
const ACROSS = 5;         // more than this side by side is a crowd

/* Front to back, in inches, is a guess from the width: what is round or flat
   is as deep as it is wide, a box or bag that stands up is thinner. */
const ROUND = new Set(['can', 'bottle', 'produce', 'dish']);
const sizeOf = (it) => {
  const rough = roughSize(it.name, it.size);
  const kind = semanticItemKind(it.name, 'shelf');
  const h = rough ? rough.h : semanticItemHeight(kind, it.size), w = rough ? rough.w : 6;
  return { kind, h, w, d: ROUND.has(kind) ? w : Math.max(Math.min(w, 4), w * (h > w ? 0.45 : 0.7)) };
};
const wide = (list) => list.reduce((sum, t) => sum + t.w, 0);
const deep = (list) => Math.max(0, ...list.map((t) => t.d));

/** The place of each item of a row from the front: 0 in front, then as many
 *  rows behind it as the things need and the depth of the shelf has room
 *  for. All 0 where a shelf has no back worth using.
 *
 *  Saawan, 01-01: "Can there only be two layers ... or can there be more
 *  based on the size of the product". A row is as deep as the deepest thing
 *  in it, and the rows together are no deeper than the shelf. A middle row
 *  is only for what two rows cannot hold: each row hides the one behind it.
 *  @param {any} row a row of the plan
 *  @param {{ depth?: number, width?: number }} [space] the shelf, in inches
 *  @returns {number[]} */
export function depthLanes(row, { depth = 14, width = 0 } = {}) {
  const items = (row && row.items) || [];
  const lanes = items.map(() => 0);
  const flat = row && row.surface && row.surface !== 'shelf';
  if (flat || items.length < 3 || !(depth >= TWO_ROWS) || /\b(?:bottle|wine|door|shoe) rack\b/i.test(`${row.lv || ''}`)) return lanes;
  const things = items.map((it, i) => ({ i, ...sizeOf(it), name: String(it.name || ''), heavy: (it.flags || []).includes('heavy') }));
  const most = Math.floor(things.length / 2);
  const low = Math.min(...things.map((t) => t.h));
  /* A heavy thing at the back is lifted over everything in front of it, and
     what is used every day is what the front is for. */
  // Nor does a thing go behind that fills the depth by itself.
  const thin = Math.min(...things.map((t) => t.d));
  const may = things.filter((t) => !t.heavy && !EVERYDAY.test(t.name) && t.kind !== 'garment' && t.d + thin <= depth);
  const order = may.slice().sort((a, b) => Number(SPARE.test(b.name)) - Number(SPARE.test(a.name)) || b.h - a.h || b.i - a.i);
  const full = (list) => list.length > ACROSS || (width > 0 && wide(list) > width);
  const inFront = (behind) => things.filter((t) => !behind.includes(t));
  /* Whether these rows fit, front to back. A thing too deep to have them
     behind it takes the whole depth where it stands, so they need width
     beside it, and something smaller to stand behind. */
  const fits = (...rows) => {
    const taken = rows.reduce((sum, list) => sum + deep(list), 0), behind = rows.flat();
    const front = inFront(behind), whole = front.filter((t) => t.d + taken > depth);
    return whole.length < front.length && (!whole.length || (width > 0 && wide(whole) + Math.max(...rows.map(wide)) <= width));
  };
  let back = order.filter((t) => SPARE.test(t.name) || (t.h >= TALL && t.h >= low * TALLER)).slice(0, most);
  for (const t of order) if (back.length < most && full(inFront(back)) && !back.includes(t)) back.push(t);
  const each = Math.min(Math.floor(things.length / 3), Math.floor(order.length / 2));
  if (depth >= THREE_ROWS && each && (full(back) || full(inFront(back)))) {
    const far = order.slice(0, each), middle = order.slice(each, each * 2);
    if (fits(far, middle)) {
      far.forEach((t) => { lanes[t.i] = 2; });
      middle.forEach((t) => { lanes[t.i] = 1; });
      return lanes;
    }
  }
  // The deepest comes forward until the rest fit.
  while (back.length && !fits(back)) { const out = deep(back); back = back.filter((t) => t !== back.find((o) => o.d === out)); }
  back.forEach((t) => { lanes[t.i] = 1; });
  return lanes;
}

/** A row's things by where they stand, for one the owner has not arranged
 *  and one they have: `{ back: [], middle: [], front: [] }` of items, or null when it
 *  is all one row. */
export function ranksOfRow(row, space) {
  const items = ((row && row.items) || []).filter((it) => it && it.name);
  let laneOf;
  if (row && row.stands) {
    const at = new Map();
    row.stands.forEach((s) => [s.name, s.under, ...s.above, ...(s.bin || [])].filter(Boolean).forEach((n) => { if (!at.has(n)) at.set(n, s.lane); }));
    laneOf = (it) => at.get(it.name) || 0;
  } else {
    const lanes = depthLanes({ ...row, items }, space);
    laneOf = (it) => lanes[items.indexOf(it)];
  }
  const used = [...new Set(items.map(laneOf))].sort((a, b) => a - b);
  if (used.length < 2) return null;
  const at = (from, to) => items.filter((it) => { const k = used.indexOf(laneOf(it)); return k >= from && k < to; });
  return { back: at(used.length - 1, used.length), middle: at(1, used.length - 1), front: at(0, 1) };
}

/** The same order as saved placements, for a drawing of a plan nobody has
 *  arranged yet. Only what stands at the back needs saying.
 *  @param {any[]} rows @param {{ depth?: number, width?: number }} space
 *  @param {(shelf: number, k: number, name: string) => string} idFor */
export function plannedPlacements(rows, space, idFor) {
  return (rows || []).flatMap((row) => depthLanes(row, space).flatMap((lane, k) => (lane
    ? [{ itemId: idFor(row.shelfIndex, k, row.items[k].name), shelfIndex: row.shelfIndex, slot: k, lane }] : [])));
}

/* ---------- the words over a shelf ---------- */

const words = (t) => String(t || '').toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length > 2).map((w) => w.replace(/s$/, ''));
const names = (part, name) => { const a = words(part), b = words(name); return a.length > 0 && (a.every((w) => b.includes(w)) || (b.length > 0 && b.every((w) => a.includes(w)))); };

const partsIn = (row) => String((row && row.zone) || '').split(/\s*[·•]\s*/).filter(Boolean);
const thingsIn = (row) => ((row && row.items) || []).filter((it) => it && it.name).map((it) => it.name);
/** Whether a row's title is a list of the things on it. */
export const titleLists = (row) => { const parts = partsIn(row), things = thingsIn(row); return parts.length > 1 && parts.every((p) => things.some((n) => names(p, n))); };

/** What a row is for, in full. A title that names things ("Chips, Crackers")
 *  was written before the last of them was added, so one shelf showed eight
 *  and named six. Such a title names them all; one that says what the shelf
 *  is for ("Daily snacks") is left as it was written. */
export function zoneText(row) {
  if (!titleLists(row)) return String((row && row.zone) || '');
  const parts = partsIn(row);
  return [...parts, ...thingsIn(row).filter((n) => !parts.some((p) => names(p, n)))].join(' · ');
}

/* ---------- what the photo could not make out ---------- */

/** Mark the plan's things the photo read was not sure of. The list of things
 *  found said "(not sure)" and the plan built from it did not. Matched by
 *  name, the whole of it, and only where every sighting was unsure. */
export function markUnsure(plan, scan) {
  const key = (n) => words(n).sort().join(' ');
  const seen = new Map();
  ((scan && scan.items) || []).forEach((it) => { const k = key(it && it.name); if (k) seen.set(k, (seen.has(k) ? seen.get(k) : true) && it.uncertain === true); });
  ((plan && plan.map) || []).forEach((row) => (row.items || []).forEach((it) => { if (seen.get(key(it.name)) === true) it.unsure = true; }));
  return plan;
}
