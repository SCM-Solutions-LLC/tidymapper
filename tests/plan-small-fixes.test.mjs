import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePlan, dropSameNameTwice } from '../supabase/functions/_shared/planSchema.js';
import { includeSpotted } from '../js/personalize.js';

/* Leftovers from the 12-14 live run on a real L-shaped pantry (Saawan's two
   photos): a row that kept the reason of the thing that left it, glass jars
   listed on both walls, and a heavy thing the user added back from "Also in
   your photo" landing on the top shelf. Fixtures only; no model call. */

const FRACS = [0.08, 0.28, 0.48, 0.68, 1];
function row(i, over = {}) {
  const levels = ['Top shelf', 'Eye-level shelf', 'Middle shelf', 'Low shelf', 'Floor'];
  return {
    level: levels[i], icon: 'middle', zone: over.zone || 'Mixed', why: over.why || 'Like with like.',
    shelfIndex: i, safety: over.safety || { flag: null, why: null }, items: over.items || [],
    surface: i === 4 ? 'floor' : 'shelf', ...(i === 1 ? { eye: true } : {}),
  };
}
function pantry(rowsOver = {}) {
  return {
    spaceType: 'Pantry', summary: 'A reach-in pantry.',
    map: [0, 1, 2, 3, 4].map((i) => row(i, rowsOver[i] || {})),
    geometry: { unit: 'in', width: 36, height: 84, depth: 16, shelfCount: 5, shelfYFracs: FRACS.slice(), estimated: true },
    steps: Array.from({ length: 5 }, (_, i) => ({ task: `Sort shelf ${i + 1}`, time: '10 min', why: 'Keeps zones clear.' })),
    productNeeds: [],
  };
}
const NONE = { effort: 'Quick refresh', household: { kids: { present: false, answered: true }, pets: { present: false, types: [] } } };

test('a row a repair emptied of its subject loses the reason that named it', () => {
  const p = pantry({ 0: {
    zone: 'Slow cooker · Party supplies',
    why: 'The slow cooker is used twice a year, so it lives up here. Party supplies come out rarely.',
    items: [{ name: 'Slow cooker', flags: ['heavy'] }, { name: 'Party supplies', flags: [] }],
  } });
  const r = validatePlan(p, NONE);
  assert.equal(r.ok, true, r.errors.join('\n'));
  const top = r.value.map[0];
  assert.deepEqual(top.items.map((i) => i.name), ['Party supplies']);
  assert.equal(top.why, 'Party supplies come out rarely.');
});

test('a reason that only named what left is rebuilt from what the row holds', () => {
  const p = pantry({ 0: {
    zone: 'Slow cooker · Napkins',
    why: 'The slow cooker is used twice a year.',
    items: [{ name: 'Slow cooker', flags: ['heavy'] }, { name: 'Napkins', flags: [] }],
  } });
  const r = validatePlan(p, NONE);
  assert.equal(r.ok, true, r.errors.join('\n'));
  assert.equal(r.value.map[0].why, 'Holds napkins.');
});

test('a reason on a row no repair touched is left as the model wrote it', () => {
  const p = pantry({ 2: { why: 'The slow cooker cookbook lives with the pasta.', items: [{ name: 'Pasta', flags: [] }] } });
  const r = validatePlan(p, NONE);
  assert.equal(r.ok, true, r.errors.join('\n'));
  assert.equal(r.value.map[2].why, 'The slow cooker cookbook lives with the pasta.');
});

/* An L-shaped room: rows 0-2 on the back wall, 3-5 on the left. */
function lRoom(items) {
  const rows = [0, 1, 2, 3, 4, 5].map((i) => ({
    level: ['Top shelf', 'Eye-level shelf', 'Lower shelf'][i % 3], icon: 'middle', zone: 'Mixed', why: 'Like with like.',
    shelfIndex: i, safety: { flag: null, why: null }, items: (items[i] || []).map((name) => ({ name, flags: [] })),
    surface: 'shelf', wall: i < 3 ? 'back' : 'left', ...(i % 3 === 1 ? { eye: true } : {}),
  }));
  return { map: rows, layout: { type: 'l-run' } };
}
const namesOn = (plan, i) => plan.map[i].items.map((it) => it.name);

test('jars of dry goods listed on both walls stay on one wall', () => {
  const plan = lRoom({ 1: ['Glass jars of dry goods', 'Cereal'], 4: ['Dry goods in glass jars', 'Pet treats'] });
  dropSameNameTwice(plan);
  const holders = plan.map.filter((r) => r.items.some((it) => /jar/i.test(it.name)));
  assert.equal(holders.length, 1, JSON.stringify(plan.map.map((r) => r.items)));
  assert.deepEqual(namesOn(plan, 4), ['Pet treats']);
});

test('a big group run over two shelves of one wall is left alone', () => {
  const plan = lRoom({ 1: ['Canned goods'], 2: ['Canned goods'], 4: ['Pet treats'] });
  dropSameNameTwice(plan);
  assert.deepEqual(namesOn(plan, 1), ['Canned goods']);
  assert.deepEqual(namesOn(plan, 2), ['Canned goods']);
});

test('one wall: the same name on two shelves is not a room repair', () => {
  const plan = { map: [0, 1].map((i) => ({ shelfIndex: i, level: 'Shelf', zone: 'Snacks', items: [{ name: 'Snacks', flags: [] }] })), layout: { type: 'shelves' } };
  dropSameNameTwice(plan);
  assert.equal(plan.map.every((r) => r.items.length === 1), true);
});

test('a heavy thing added back from the photo goes no higher than eye level', () => {
  const plan = {
    map: [0, 1, 2].map((i) => ({ shelfIndex: i, level: ['Top shelf', 'Eye level', 'Floor'][i], zone: ['Party supplies', 'Snacks', 'Bulk'][i],
      items: [], ...(i === 1 ? { eye: true } : {}), surface: i === 2 ? 'floor' : 'shelf', safety: { flag: null, why: null } })),
    spotted: [{ name: 'Slow cooker', row: 0, source: 'photo' }],
    steps: [],
  };
  includeSpotted(plan, 0);
  assert.equal(plan.map[0].items.length, 0, 'not back on the top shelf');
  assert.deepEqual(plan.map[1].items.map((i) => i.name), ['Slow cooker']);
  assert.match(plan.steps[0].w, /not overhead/);
});

test('a light thing added back from the photo still goes where the photo saw it', () => {
  const plan = {
    map: [0, 1].map((i) => ({ shelfIndex: i, level: ['Top shelf', 'Eye level'][i], zone: 'Mixed', items: [], ...(i === 1 ? { eye: true } : {}), surface: 'shelf', safety: { flag: null, why: null } })),
    spotted: [{ name: 'Paper napkins', row: 0, source: 'photo' }],
    steps: [],
  };
  includeSpotted(plan, 0);
  assert.deepEqual(plan.map[0].items.map((i) => i.name), ['Paper napkins']);
});
