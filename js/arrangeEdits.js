/* What an owner changed about the things themselves, on top of the plan.

   Saawan, 12-24: "what if i want to add or remove something from the list or
   rename something ... i want to be able to add/remove things from the boxes
   as well." The plan stays as it was written. What is different from it is
   kept in the arrangement, beside where things stand:

     extras       things added by name (`own~1`)
     containers   bins packed by hand (`bin~1`)
     edits        by the plan's own item id: { name, things, gone }

   An item id is made from the plan's name (three/scene.js itemIdFor), so a
   new name never touches it, and everything saved against it still finds it.

   Pure: each change takes `{ placements, extras, containers, edits }` and
   gives back a new one, for the wall view and the 3D view alike. */

import { contentsFor } from './contentsExamples.js';
import { cleanItemName } from './itemLibrary.js';

/** As many as one box's list shows well. Past this its owner is asked, and
 *  may go on; saved lists stop at `LONGEST`, which only a mistake reaches. */
export const MOST_INSIDE = 12;
const LONGEST = 100;

/* The wall view stands each bottle of "Beer bottles" on its own, as `<id>~2`;
   they are one line of the plan. A thing or bin of one's own is itself. */
export const lineOf = id => (/^(?:own|bin)~\d+$/.test(String(id)) ? String(id) : String(id).replace(/~\d+$/, ''));
const binIdOf = p => (p && typeof p.spot === 'string' && p.spot.startsWith('in:') ? p.spot.slice(3) : '');

/** Saved edits as this code expects them, whatever was stored. */
export function cleanEdits(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, e] of Object.entries(raw)) {
    if (!e || typeof e !== 'object') continue;
    const edit = {};
    const name = typeof e.name === 'string' ? cleanItemName(e.name) : '';
    if (name) edit.name = name;
    if (Array.isArray(e.things)) {
      edit.things = e.things.filter(t => t && typeof t.name === 'string' && cleanItemName(t.name)).slice(0, LONGEST)
        .map(t => ({ name: cleanItemName(t.name), kind: typeof t.kind === 'string' ? t.kind : null }));
    }
    if (e.gone === 'all' || e.gone === 'one') edit.gone = e.gone;
    if (Object.keys(edit).length) out[id] = edit;
  }
  return out;
}

/** Taken off the plan's drawing: the whole line, or this one of several. */
export function isGone(edits, id) {
  const line = lineOf(id), all = edits && edits[line], own = edits && edits[id];
  return !!((all && all.gone === 'all') || (own && own.gone));
}
export const shownName = (edits, id, name) => (edits && edits[lineOf(id)] && edits[lineOf(id)].name) || name;

/** What a line holds (contentsExamples.js), with its owner's changes. A list
 *  its owner has touched is theirs, and no longer an example. */
export function contentsWith(edit, planName) {
  if (edit && edit.things) return { example: false, things: edit.things.map(t => ({ ...t })) };
  const was = contentsFor(planName);
  if (!edit || !edit.name) return was;
  // A box of snacks renamed "Lunch corner" still holds those.
  const now = contentsFor(edit.name);
  return now.example || (!was.example && was.things.length < 2) ? now : was;
}

const withEdit = (work, id, patch) => {
  const line = lineOf(id), edit = { ...work.edits[line], ...patch };
  for (const k of Object.keys(edit)) if (edit[k] == null) delete edit[k];
  const edits = { ...work.edits };
  if (Object.keys(edit).length) edits[line] = edit; else delete edits[line];
  return { ...work, edits };
};
const isOwn = (work, id) => work.extras.some(d => String(d.id) === String(id));
const isBin = (work, id) => work.containers.some(c => String(c.id) === String(id));
const nextId = (work, word) => {
  const ids = [...work.extras, ...work.containers].map(d => d.id).concat(work.placements.map(p => p.itemId));
  const re = new RegExp(`^${word}~(\\d+)$`);
  return `${word}~${1 + Math.max(0, ...ids.map(id => Number((re.exec(String(id)) || [])[1]) || 0))}`;
};

/** Something new on a shelf, by name. `id` on the answer is what it is called. */
export function addThing(work, text, shelfIndex, spot = '') {
  const name = cleanItemName(text);
  if (!name) return null;
  const id = nextId(work, 'own');
  return { ...work, id,
    extras: [...work.extras, { id, name, size: 'm' }],
    placements: [...work.placements, { itemId: id, shelfIndex, slot: 1e3, ...(spot ? { spot } : {}) }] };
}
/** An empty bin on a shelf. */
export function addBin(work, shelfIndex) {
  const id = nextId(work, 'bin');
  return { ...work, id, containers: [...work.containers, { id, label: '', shelfIndex, slot: 1e3 }] };
}

/** Off the drawing. What was in a bin stays, on the shelf the bin stood on.
 *  `one` takes a single one of a line the wall view draws as several. */
export function removeThing(work, id, { one = false } = {}) {
  id = String(id);
  if (isBin(work, id)) {
    const bin = work.containers.find(c => String(c.id) === id);
    return { ...work, containers: work.containers.filter(c => c !== bin),
      placements: work.placements.map((p, k) => (binIdOf(p) === id
        ? { itemId: p.itemId, shelfIndex: bin.shelfIndex, slot: (Number(bin.slot) || 0) + 0.001 * (k + 1) } : p)) };
  }
  if (isOwn(work, id)) {
    const edits = { ...work.edits };
    delete edits[id];
    return { ...work, edits, extras: work.extras.filter(d => String(d.id) !== id), placements: work.placements.filter(p => String(p.itemId) !== id) };
  }
  if (!one) return withEdit(work, id, { gone: 'all' });
  return { ...work, edits: { ...work.edits, [id]: { ...work.edits[id], gone: 'one' } } };
}

/** A new name; the plan's own name again takes the change back. */
export function renameThing(work, id, planName, text) {
  const name = cleanItemName(text);
  if (!name) return null;
  if (isBin(work, id)) return { ...work, containers: work.containers.map(c => (String(c.id) === String(id) ? { ...c, label: name.slice(0, 24) } : c)) };
  if (isOwn(work, id)) return { ...work, extras: work.extras.map(d => (String(d.id) === String(id) ? { ...d, name } : d)) };
  return withEdit(work, id, { name: name === planName ? null : name });
}

/* ---------- the list of what is in a box ----------

   A bin packed by hand holds things that are each their own; any other box
   has a list of names. `list` is that list as it is shown, and `at` a place in
   it: what is pressed is what changes, in whatever order it was drawn. */
const inBin = (work, id) => work.placements.filter(p => binIdOf(p) === String(id)).sort((a, b) => (a.slot || 0) - (b.slot || 0));
const plain = list => list.map(t => ({ name: t.name, kind: t.kind || null }));

export function addInside(work, id, list, text, { anyway = false } = {}) {
  const name = cleanItemName(text);
  if (!name) return null;
  if (isBin(work, id)) {
    if (!anyway && inBin(work, id).length >= MOST_INSIDE) return null;
    return addThing(work, name, work.containers.find(c => String(c.id) === String(id)).shelfIndex, `in:${id}`);
  }
  return (!anyway && list.length >= MOST_INSIDE) || list.length >= LONGEST ? null : withEdit(work, id, { things: [...plain(list), { name, kind: null }] });
}
/** `stays` on the answer: it was the plan's own, so it is out on the shelf. */
export function removeInside(work, id, list, at) {
  if (isBin(work, id)) {
    const p = inBin(work, id)[at];
    if (!p) return null;
    if (isOwn(work, p.itemId)) return removeThing(work, p.itemId);
    const bin = work.containers.find(c => String(c.id) === String(id));
    return { ...work, stays: true, placements: work.placements.map(q => (q === p
      ? { itemId: p.itemId, shelfIndex: bin.shelfIndex, slot: (Number(bin.slot) || 0) + 0.5 } : q)) };
  }
  return list[at] ? withEdit(work, id, { things: plain(list).filter((_, k) => k !== at) }) : null;
}
export function renameInside(work, id, list, at, text) {
  const name = cleanItemName(text);
  if (!name) return null;
  if (isBin(work, id)) {
    const p = inBin(work, id)[at];
    return p ? renameThing(work, p.itemId, null, name) : null;
  }
  return list[at] ? withEdit(work, id, { things: plain(list).map((t, k) => (k === at ? { name, kind: null } : t)) }) : null;
}
/** Start the list from nothing, for a list that was only examples. */
export const clearInside = (work, id) => (isBin(work, id) ? null : withEdit(work, id, { things: [] }));

/* ---------- when the shelves change ----------

   An item id starts with its row, and adding or taking out a shelf renumbers
   the rows. The items keep their order, so the third "Pasta" before is the
   third after, and its changes go with it. */
export function moveEdits(edits, before, after, idFor) {
  if (!edits || !Object.keys(edits).length || !before || !before.length) return edits;
  const walk = map => {
    const seen = new Map(), out = new Map();
    map.forEach(row => (row.items || []).forEach((it, k) => {
      const n = seen.get(it.name) || 0;
      seen.set(it.name, n + 1);
      out.set(`${it.name}\n${n}`, idFor(row.shelfIndex, k, it.name));
    }));
    return out;
  };
  const to = walk(after), renamed = new Map();
  walk(before).forEach((id, key) => { if (to.has(key)) renamed.set(id, to.get(key)); });
  return Object.fromEntries(Object.entries(edits).map(([id, e]) => {
    const line = lineOf(id), next = renamed.get(line);
    return [next ? next + id.slice(line.length) : id, e];
  }));
}
