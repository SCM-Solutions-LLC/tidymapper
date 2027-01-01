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
const DEEP = 13;          // and below this only slim things leave room in front of them
const SLIM = 9;
const TALLER = 1.35;      // this much over the shortest thing counts as tall
const TALL = 6;           // and no thing under this hides anything
const ACROSS = 5;         // more than this side by side is a crowd

const sizeOf = (it) => {
  const rough = roughSize(it.name, it.size);
  const kind = semanticItemKind(it.name, 'shelf');
  return { kind, h: rough ? rough.h : semanticItemHeight(kind, it.size), w: rough ? rough.w : 6 };
};

/** The place of each item of a row from the front: 0 in front, 1 at the
 *  back. All 0 where a shelf has no back worth using.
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
  const may = things.filter((t) => !t.heavy && !EVERYDAY.test(t.name) && t.kind !== 'garment' && (depth >= DEEP || t.w <= SLIM));
  const order = may.slice().sort((a, b) => Number(SPARE.test(b.name)) - Number(SPARE.test(a.name)) || b.h - a.h || b.i - a.i);
  const back = new Set(order.filter((t) => SPARE.test(t.name) || (t.h >= TALL && t.h >= low * TALLER)).slice(0, most));
  const front = () => things.filter((t) => !back.has(t));
  const crowded = () => front().length > ACROSS || (width > 0 && front().reduce((sum, t) => sum + t.w, 0) > width);
  for (const t of order) if (back.size < most && crowded()) back.add(t);
  back.forEach((t) => { lanes[t.i] = 1; });
  return lanes;
}

/** A row's things by where they stand, for one the owner has not arranged
 *  and one they have: `{ back: [], front: [] }` of items, or null when it is
 *  all one row. */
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
  const back = items.filter((it) => laneOf(it) > 0), front = items.filter((it) => !(laneOf(it) > 0));
  return back.length && front.length ? { back, front } : null;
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
