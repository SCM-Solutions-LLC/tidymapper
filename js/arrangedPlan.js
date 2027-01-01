/* The plan's rows as their owner arranged them.

   Saawan, 12-25, on the drawing at the top of the plan: "there are definitely
   going to be several different products in the back, middle, and front of the
   shelves", risers are "an option that some have", and "people even place
   products on top of each other". All of that is saved when a space is
   arranged (js/wallView.js), and the plan page went on drawing the plan as it
   was first written. This reads the saved arrangement back into rows: what is
   on each shelf now, and how it stands there.

   Pure. The plan itself is not changed: a row that comes out is a copy. */
import { itemIdFor } from './wallView.js';
import { isGone, lineOf, shownName } from './arrangeEdits.js';
import { stackedOnId, MOST_HIGH } from './stacking.js';
import { titleLists } from './depthPlan.js';

const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
const at = (spot, prefix) => (typeof spot === 'string' && spot.startsWith(prefix) ? spot.slice(prefix.length) : '');

/** A thing's place from the front: 0, 1 or 2.
 *  @typedef {{ lane: number, name: string, above: string[], under: string, riser: boolean, bin: string[]|null }} Stand */

/** The rows with what is on them now in `items`, and in `stands` each thing,
 *  stack or bin from left to right. Null when nothing was arranged.
 *  @param {any[]} rows @param {any} arrangement
 *  @returns {any[]|null} */
export function arrangedRows(rows, arrangement) {
  const placed = new Map(list(arrangement && arrangement.placements).filter((p) => p.itemId).map((p) => [String(p.itemId), p]));
  if (!placed.size) return null;
  const edits = (arrangement && arrangement.contents) || {};
  const index = rows.map((m, i) => (Number.isInteger(m.shelfIndex) ? m.shelfIndex : i));
  const known = new Set(index);

  /* Everything there is, each with where it was put; one the arrangement does
     not name is where the plan has it. */
  const things = new Map();
  const add = (id, name, item, row, slot) => {
    if (isGone(edits, id)) return;
    const p = placed.get(id), moved = p && known.has(p.shelfIndex) ? p : null;
    const made = { ...item, name };
    // Its owner gave it a name, so now somebody is sure what it is.
    if (name !== item.name) delete made.unsure;
    things.set(id, { id, row, item: made, shelf: moved ? moved.shelfIndex : index[row], slot: moved ? Number(moved.slot) || 0 : slot,
      lane: moved ? Math.max(0, Number(moved.lane) || 0) : 0, spot: moved ? String(moved.spot || '') : '' });
  };
  let matched = 0;
  rows.forEach((m, r) => (m.items || []).forEach((it, k) => {
    if (!it || !it.name) return;
    const id = itemIdFor(index[r], k, it.name), name = shownName(edits, id, it.name);
    if (placed.has(id)) matched += 1;
    add(id, name, it, r, k);
    for (const unit of placed.keys()) if (unit !== id && lineOf(unit) === id) add(unit, name, it, r, k);
  }));
  const extras = list(arrangement.extras).filter((d) => d.id && d.name);
  extras.forEach((d) => { if (placed.has(String(d.id))) add(String(d.id), shownName(edits, String(d.id), String(d.name)), { size: d.size || 'm', flags: [] }, 0, 1e3); });
  if (!matched && !extras.length) return null;
  const bins = new Map(list(arrangement.containers).filter((b) => b.id).map((b) => [String(b.id), {
    id: String(b.id), bin: true, name: String(b.label || '').trim(), shelf: known.has(b.shelfIndex) ? b.shelfIndex : index[0],
    slot: Number(b.slot) || 0, lane: Math.max(0, Number(b.lane) || 0), holds: [] }]));

  const all = [...things.values()].sort((a, b) => a.slot - b.slot);
  const on = new Map(), under = new Map(), within = new Set();
  for (const t of all) {
    const bin = bins.get(at(t.spot, 'in:')), host = things.get(stackedOnId(t.spot)), riser = things.get(at(t.spot, 'under:'));
    if (bin) { bin.holds.push(t); within.add(t); }
    else if (host && host !== t && !on.has(host)) { on.set(host, t); within.add(t); }
    else if (riser && riser !== t && !under.has(riser)) { under.set(riser, t); within.add(t); }
  }
  const risers = new Set(list(arrangement.risers).map(String));
  const pile = (foot) => {
    const out = [];
    for (let t = on.get(foot); t && t !== foot && out.length < MOST_HIGH - 1 && !out.includes(t); t = on.get(t)) out.push(t);
    return out;
  };
  const feet = [...all.filter((t) => !within.has(t)), ...bins.values()].sort((a, b) => a.slot - b.slot);
  return rows.map((m, r) => {
    // Two rows can carry one index: each keeps its own, and what was moved
    // there goes on the first.
    const first = index.indexOf(index[r]) === r;
    const here = feet.filter((f) => f.shelf === index[r] && (index[f.row] === index[r] ? f.row === r : first));
    const items = [], stands = [];
    const take = (t) => { if (!items.some((it) => it.name === t.item.name)) items.push(t.item); return t.item.name; };
    for (const f of here) {
      if (f.bin) {
        stands.push({ lane: Math.min(2, f.lane), name: f.name || 'Bin', above: [], under: '', riser: false, bin: [...new Set(f.holds.map(take))] });
        continue;
      }
      const name = take(f), below = under.get(f);
      stands.push({ lane: Math.min(2, f.lane), name, above: pile(f).map(take), under: below ? take(below) : '', riser: !!below || risers.has(f.id), bin: null });
    }
    // A title that lists what was here lists what is here now.
    return { ...m, items, stands, zone: titleLists(m) && items.length ? items.map((it) => it.name).join(' · ') : m.zone };
  });
}
