/* The plan at a glance: the unit in the masthead, its doors, shelves and
   drawers where they really are, one picture and a word or two on each.

   Saawan, 12-25, on a fridge plan: "why are there two different visuals of
   the fridge?" The old one drew each part as a cupboard of its own, printed
   every zone in full until it was cut off ("Shredded…"), and stood the same
   box, jar and bottle on every shelf. "Where things go" is the list of what
   lives where; this is the map of it, so a spot names its shelf and a press
   goes there. */
import { escapeHtml } from './ui.js';
import { itemPicture, pictureFor } from './itemPictures.js';
import { levelLabel } from './placement.js';

/* A shelf holding several of one kind of food is called by the kind. Only
   for food: a garage row's first words already name it. */
const KIND = {};
for (const [label, pics] of Object.entries({
  Drinks: 'beer soda beercan seltzer water wine juice shake',
  Produce: 'potato carrot greens fruit onion',
  Dairy: 'milk yogurt cheese butter creamer',
  Sauces: 'hotsauce salsa sauce saucecup',
  Condiments: 'ketchup mustard mustardjar pickles',
  'Frozen food': 'frozenmeal frozenveg icecream ice',
})) for (const p of pics.split(' ')) KIND[p] = label;
const FOOD_SPACES = new Set(['fridge', 'pantry', 'cabinet']);

const partsOf = (zone) => String(zone || '').split(/[·•,;]|\s\/\s/)
  .map((p) => p.replace(/\s*\([^)]*\)/g, '').replace(/[“”"]/g, '').replace(/:.*$/, '').trim()).filter(Boolean);
const words = (t) => String(t).toLowerCase().match(/[a-z]{4,}/g) || [];
const sharesWord = (a, b) => { const w = new Set(words(a).map((x) => x.replace(/s$/, ''))); return words(b).some((x) => w.has(x.replace(/s$/, ''))); };

/* One name and one thing to picture for each row. A name is used once: the
   second shelf of drinks says which ones instead. */
export function shortLabels(rows, spaceId) {
  const used = new Set();
  return rows.map((m) => {
    const named = (m.items || []).filter((it) => it && it.name).map((it) => it.name);
    const parts = partsOf(m.zone);
    const things = named.length ? named : parts;
    const options = [...parts];
    if (FOOD_SPACES.has(spaceId) && parts.length > 1) {
      const kinds = things.map((n) => KIND[pictureFor(n, m.surface)]);
      const top = kinds.find((k) => k && kinds.filter((x) => x === k).length > things.length / 2);
      if (top && things.length > 1) options.unshift(top);
    }
    const label = options.find((o) => !used.has(o.toLowerCase())) || options[0] || String(m.lv || '');
    used.add(label.toLowerCase());
    const thing = things.find((n) => KIND[pictureFor(n, m.surface)] === label)
      || things.find((n) => sharesWord(n, label)) || (parts.includes(label) ? label : things[0]) || label;
    return { label, thing };
  });
}

const SIDES = ['left', 'run-a', 'back', 'run-b', 'right'];

/* Where each row is drawn. `rows` is the map; the answer holds positions in
   it. A unit has a body with its doors open either side, and a fridge's
   freezer above, below or beside the shelves. A room has its walls side by
   side with the floor under them.
   @param {any[]} rows @param {any} placement
   @param {{ layout?: any, setup?: string|null, archetype?: string }} [about] */
export function overviewOf(rows, placement, { layout, setup, archetype } = {}) {
  const idx = rows.map((m, i) => (Number.isInteger(m.shelfIndex) ? m.shelfIndex : i));
  // Two rows can carry one index, and its list then names it twice.
  const at = (list) => [...new Set(list)].flatMap((want) => idx.flatMap((n, i) => (n === want ? [i] : [])));
  if (placement.kind === 'room') {
    const cases = placement.walls.filter((w) => w.id !== 'floor' && w.id !== 'other');
    if (cases.length) {
      // A row no wall claims still has to be somewhere: the wall you face.
      const other = placement.walls.find((w) => w.id === 'other');
      const host = cases.find((w) => w.id === 'back') || cases[0];
      const floor = placement.walls.find((w) => w.id === 'floor');
      return {
        columns: cases.map((w) => ({ label: w.label, rows: at(w === host && other ? [...w.rows, ...other.rows] : w.rows) })),
        floor: floor ? at(floor.rows) : [],
      };
    }
  }
  const parts = placement.parts || [];
  const partOf = new Map(parts.flatMap((p) => at(p.rows).map((i) => [i, p])));
  const order = [...new Set([...parts.flatMap((p) => at(p.rows)), ...rows.keys()])];
  const said = (i) => { const p = partOf.get(i); return `${rows[i].lv || ''} ${p ? `${p.id} ${p.label}` : ''}`; };
  const left = [], right = [], freezer = [], body = [];
  for (const i of order) {
    if (rows[i].surface === 'door') (/\bright\b/i.test(said(i)) ? right : left).push(i);
    else if (archetype === 'fridge' && /freez/i.test(said(i))) freezer.push(i);
    else body.push(i);
  }
  /* Two cabinets side by side, named so by the plan's own sections. */
  const sections = (layout && layout.sections) || [];
  const sided = parts.map((p) => {
    const sec = sections.find((s) => s && String(s.id || s.label) === p.id);
    return { p, side: SIDES.indexOf(sec && sec.place), own: at(p.rows).filter((i) => body.includes(i)) };
  }).filter((x) => x.own.length);
  if (sided.length > 1 && new Set(sided.map((x) => x.side)).size === sided.length && sided.every((x) => x.side >= 0)) {
    return { columns: sided.sort((a, b) => a.side - b.side).map((x) => ({ label: x.p.label, rows: x.own })), left, right, floor: [] };
  }
  const where = !freezer.length || !body.length ? null
    : setup === 'sidebyside' ? 'beside' : setup === 'topfreezer' ? 'above'
      : setup || order.indexOf(freezer[0]) > order.indexOf(body[0]) ? 'below' : 'above';
  if (!where) body.push(...freezer);
  return { left, right, body, freezer: where ? freezer : [], where, floor: [] };
}

/* The drawing. Every spot is a button that carries its shelf index, the
   number a row of "Where things go" is found by (results.js showShelf). */
export function overviewHtml(rows, placement, about = {}) {
  const o = overviewOf(rows, placement, about);
  const labels = shortLabels(rows, about.space);
  const spot = (i) => {
    const m = rows[i], { label, thing } = labels[i];
    const lv = levelLabel(m.lv);
    return `<button type="button" class="ov-spot" data-row="${Number.isInteger(m.shelfIndex) ? m.shelfIndex : i}" data-surface="${escapeHtml(m.surface || 'shelf')}"`
      + ` aria-label="${escapeHtml(`${label}, ${lv}. Show this spot`)}"><span class="ov-pic">${itemPicture(thing, m.surface)}</span><span class="ov-name">${escapeHtml(label)}</span></button>`;
  };
  const box = (cls, list) => (list && list.length ? `<div class="ov-box ${cls}">${list.map(spot).join('')}</div>` : '');
  const doors = `${o.left && o.left.length ? ' has-left' : ''}${o.right && o.right.length ? ' has-right' : ''}`;
  const main = o.columns
    ? `<div class="ov-cols" style="--n:${o.columns.length}">${o.columns.map((c) => `<div class="ov-col">${box('ov-case', c.rows)}<span class="ov-cap">${escapeHtml(c.label)}</span></div>`).join('')}</div>`
    : box('ov-case', o.body);
  return `<div class="ov-unit${doors}${o.where ? ` freezer-${o.where}` : ''}">`
    + box('ov-freezer', o.freezer) + box('ov-door ov-left', o.left) + main + box('ov-door ov-right', o.right)
    + '</div>' + box('ov-floor', o.floor);
}
