/* The plan at a glance: the unit in the masthead, its doors, shelves and
   drawers where they really are, what goes on each, and a word or two for it.

   Saawan, 12-25, on a fridge plan: "why are there two different visuals of
   the fridge?" The old one drew each part as a cupboard of its own, printed
   every zone in full until it was cut off ("Shredded…"), and stood the same
   box, jar and bottle on every shelf. "Where things go" is the list of what
   lives where; this is the map of it, so a spot names its shelf and a press
   goes there.

   Its first version stood one thing on each shelf. Saawan, the same day: "it
   makes it seem like there is sooo much space available". So a shelf shows
   everything the plan puts there, and more of whatever comes in numbers. */
import { escapeHtml } from './ui.js';
import { groupPicture, itemPicture, pictureFor } from './itemPictures.js';
import { levelLabel } from './placement.js';
import { ranksOfRow } from './depthPlan.js';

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

/* One name for each row, and the things on it. A name is used once: the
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
    return { label, things };
  });
}

/* What is kept by the several, so a row of it is what the shelf looks like:
   cans, towels, produce. One jar of mayonnaise stays one jar. */
const comesInNumbers = (name) => /(?:[^s]s|\b(?:drink|produce|meat|fish|fruit|food|yogurt|cheese|dairy|water|gear|makeup|bedding|clothing|skincare|backstock|overflow))$/i
  .test(partsOf(name).join(' ').trim());
const MOST_SHOWN = 6;

/* The things on a shelf with room for `slots`, in the plan's order, like
   beside like. Never fewer than the plan has, up to MOST_SHOWN. */
export function stock(things, slots) {
  const shown = things.slice(0, MOST_SHOWN), many = shown.map(() => 1);
  let left = slots - shown.length;
  while (left > 0 && shown.some(comesInNumbers)) {
    for (let i = 0; i < shown.length && left > 0; i++) if (comesInNumbers(shown[i])) { many[i] += 1; left -= 1; }
  }
  return shown.flatMap((name, i) => Array(many[i]).fill(name));
}

/* A shelf its owner arranged (js/arrangedPlan.js): the front row, what stands
   behind it and what is at the back, each with its stacks, its risers and its
   bins. What was arranged is all there; where a row has room left, more of
   what comes in numbers stands beside its own. */
const alone = (s) => !s.bin && !s.riser && !s.above.length;
function ranksOf(stands, across, fill = false) {
  return [2, 1, 0].map((n) => ({ n, lane: stands.filter((s) => s.lane === n) })).filter((l) => l.lane.length).map(({ n, lane }) => {
    let row = lane;
    // More than there is width for: one of each is enough to say what is here.
    if (row.length > across) row = row.filter((s, i) => !alone(s) || row.findIndex((o) => alone(o) && o.name === s.name) === i);
    let left = n && !fill ? 0 : across - row.reduce((sum, s) => sum + (s.bin ? 1.5 : 1), 0);
    const many = new Map(row.map((s) => [s, 0]));
    const more = row.filter((s, i) => !s.bin && comesInNumbers(s.name) && row.findIndex((o) => !o.bin && o.name === s.name) === i);
    while (left >= 1 && more.length) for (const s of more) if (left >= 1) { many.set(s, many.get(s) + 1); left -= 1; }
    return { n, row: row.flatMap((s) => [s, ...Array(many.get(s)).fill({ lane: n, name: s.name, above: [], under: '', riser: false, bin: null })]) };
  });
}
const standPicture = (s, surface) => (alone(s) ? itemPicture(s.name, surface)
  : s.bin ? groupPicture({ names: s.bin, bin: true }, surface)
    : groupPicture({ names: [s.name, ...s.above], riser: s.riser, under: s.under }, surface));
const inWords = (s) => (s.bin ? `${s.bin.join(', ') || 'nothing yet'} in ${s.name === 'Bin' ? 'a bin' : `“${s.name}”`}`
  : [...s.above].reverse().concat(s.name).join(' on ') + (s.under ? ` on a riser over ${s.under}` : s.riser ? ' on a riser' : ''));
/* What the pictures of an arranged shelf show, for someone who hears it. */
function saidOf(stands) {
  const deep = stands.some((s) => s.lane > 0);
  const named = [['At the front', 0], ['Behind', 1], ['At the back', 2]].map(([word, n]) => {
    const said = [...new Set(stands.filter((s) => s.lane === n).map(inWords))];
    return said.length ? `${deep ? `${word}: ` : ''}${said.join(', ')}` : '';
  }).filter(Boolean);
  return deep || !stands.every(alone) ? `${named.join('. ')}. ` : '';
}

/* A shelf nobody has arranged, with the plan's own two rows
   (js/depthPlan.js): the back one first, so it is drawn behind. */
const stand = (lane) => (it) => ({ lane, name: it.name, above: [], under: '', riser: false, bin: null });
const planned = (m, space) => { const r = m.stands ? null : ranksOfRow(m, space); return r ? [...r.back.map(stand(r.middle.length ? 2 : 1)), ...r.middle.map(stand(1)), ...r.front.map(stand(0))] : m.stands; };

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
  const rowsIn = (list) => (list ? list.length : 0);
  const tallest = Math.max(1, rowsIn(o.body) + (o.where === 'beside' ? 0 : rowsIn(o.freezer)), ...(o.columns || []).map((c) => c.rows.length));
  /* A spot standing two or three times as tall as the shelves beside it is
     filled upwards: what comes in numbers has more of itself above it. */
  const spot = (across, deep) => (i) => {
    const m = rows[i], { things } = labels[i], stands = planned(m, about.shelf);
    const lv = levelLabel(m.lv);
    const named = stands && !stands.length ? lv : labels[i].label;
    // What the photo could not make out is not stated as a fact up here.
    const doubt = (m.items || []).some((it) => it && it.unsure && it.name.toLowerCase() === named.toLowerCase());
    const label = doubt ? `${named} (not sure)` : named;
    const tallBin = deep > 1 && m.surface === 'door';
    const front = stock(things.length ? things : [label], tallBin ? across * 2 - 1 : across);
    const pics = (list) => list.map((name) => itemPicture(name, m.surface)).join('');
    // What hangs from a rod hangs side by side, however it was arranged.
    const arranged = stands && (!stands.length || (m.surface !== 'rod' && (!stands.every(alone) || stands.some((s) => s.lane > 0))));
    // In a tall door bin the tail of the list stands behind, in the gaps.
    const ranks = arranged ? [] : tallBin ? [pics(front.slice(across)), pics(front.slice(0, across))].filter(Boolean)
      : Array.from({ length: !front.some(comesInNumbers) ? 1 : m.surface === 'rod' ? Math.min(2, deep) : deep }, (_, back) => front.map((name) => (
        !back || comesInNumbers(name) ? itemPicture(name, m.surface) : '<i class="ip"></i>')).join('')).reverse();
    return `<button type="button" class="ov-spot" data-row="${Number.isInteger(m.shelfIndex) ? m.shelfIndex : i}" data-surface="${escapeHtml(m.surface || 'shelf')}"`
      + ` aria-label="${escapeHtml(`${label === lv ? lv : `${label}, ${lv}`}. ${!arranged ? '' : saidOf(stands) || 'Nothing here. '}Show this spot`)}"><span class="ov-name">${escapeHtml(label)}</span>`
      + ranks.map((r) => `<span class="ov-rank">${r}</span>`).join('')
      + (arranged && stands.length ? `<span class="ov-own" style="--across:${across}">${ranksOf(stands, across, stands !== m.stands).map(({ row }, i, all) => `<span class="ov-rank" data-back="${all.length - 1 - i}"${all.length > 1 ? ` data-where="${!i ? 'Back' : i < all.length - 1 ? 'Middle' : 'Front'}" style="--at:${all.length - 1 - i}"` : ''}>${row.map((s) => standPicture(s, m.surface)).join('')}</span>`).join('')}</span>` : '') + '</button>';
  };
  const box = (cls, list, across) => {
    if (!list || !list.length) return '';
    const deep = across < 5 ? Math.min(3, Math.max(1, Math.round(tallest / list.length))) : 1;
    return `<div class="ov-box ${cls}">${list.map(spot(across, deep)).join('')}</div>`;
  };
  // One rack on a door is drawn as that, not as a tall empty door.
  const door = (side, list) => box(`ov-door ov-${side}${list && list.length === 1 && tallest > 2 ? ' ov-rack' : ''}`, list, 3);
  const doors = `${o.left && o.left.length ? ' has-left' : ''}${o.right && o.right.length ? ' has-right' : ''}`;
  const bodyAcross = o.where === 'beside' ? 4 : doors ? 5 : 8;
  const main = o.columns
    ? `<div class="ov-cols" style="--n:${o.columns.length}">${o.columns.map((c) => `<div class="ov-col">${box('ov-case', c.rows, o.columns.length > 2 ? 3 : 4)}<span class="ov-cap">${escapeHtml(c.label)}</span></div>`).join('')}</div>`
    : box('ov-case', o.body, bodyAcross);
  return `<div class="ov-unit${doors}${o.where ? ` freezer-${o.where}` : ''}">`
    + box('ov-freezer', o.freezer, o.where === 'beside' ? 3 : bodyAcross) + door('left', o.left) + main + door('right', o.right)
    + '</div>' + box('ov-floor', o.floor, 8);
}
