import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { validatePlan, overheadKind, mergeFloorRows, lowerHeavyOverhead, KID_REACH_IN } from '../supabase/functions/_shared/planSchema.js';

/* The saved answers from the Sonnet 5.5 vs Haiku 5.5 benchmark (two runs of
   the C01-C03 pantry fixtures, 2026-12-14), replayed offline. Each file is
   the model's raw JSON and the exact context it was sent; no API call is
   made here. */
const DIR = new URL('./fixtures/benchmark-plans/', import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(name, DIR), 'utf8'));
const ALL = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();

/* Every row above its wall's eye-level row, with what overheadKind calls
   heavy or breakable on it. */
function overheadHazards(plan) {
  const found = [];
  const walls = new Map();
  for (const r of plan.map) {
    const k = r.wall == null ? '' : r.wall;
    if (!walls.has(k)) walls.set(k, []);
    walls.get(k).push(r);
  }
  for (const rows of walls.values()) {
    const eye = rows.find((r) => r.eye === true);
    if (!eye) continue;
    for (const r of rows) {
      if (r.shelfIndex >= eye.shelfIndex) continue;
      for (const it of r.items || []) if (overheadKind(it)) found.push(`${it.name} on row ${r.shelfIndex}`);
    }
  }
  return found;
}

test('the benchmark fixtures are all here', () => {
  assert.equal(ALL.length, 12);
});

test('C03, both runs: the production model put glass bottles and jars above eye level, and the validator moves them down', () => {
  for (const run of ['run1', 'run2']) {
    const { rawPlan, context } = load(`${run}-C03-sonnet.json`);
    /* Canned goods carry no "heavy" flag in either run, so the repair that
       read flags only left them on the top shelf. Heavy by name now counts
       (hazards.js heavyByName). */
    const cansUp = run === 'run1';
    assert.deepEqual(overheadHazards(rawPlan), ['Bottles and jars on row 0', ...(cansUp ? ['Canned goods on row 0'] : [])], `${run}: the fixture still shows the finding`);
    const res = validatePlan(structuredClone(rawPlan), context);
    assert.equal(res.ok, true, res.errors.join('\n'));
    assert.deepEqual(overheadHazards(res.value), [], run);
    const eye = res.value.map.find((r) => r.eye);
    assert.ok(eye.items.some((i) => i.name === 'Bottles and jars'), `${run}: a breakable that is not heavy goes to the eye-level row`);
    assert.ok(!res.value.map[0].items.some((i) => i.name === 'Bottles and jars'));
    assert.ok(res.value.safetyNotes.some((n) => /Bottles and jars moved down to the middle shelf/.test(n)), `${run}: the plan says what moved`);
    const lowest = res.value.map.filter((r) => r.surface !== 'door').sort((a, b) => b.shelfIndex - a.shelfIndex)[0];
    if (cansUp) assert.ok(lowest.items.some((i) => i.name === 'Canned goods'), `${run}: heavy cans go to the lowest row`);
    assert.ok(!res.value.safetyNotes.some((n) => n.includes('—')), 'no em dash in user-facing copy');
  }
});

test('C03 run 2: three floor zones become one floor row at the bottom, and every reference follows', () => {
  const { rawPlan, context } = load('run2-C03-sonnet.json');
  assert.equal(rawPlan.map.filter((r) => r.surface === 'floor').length, 3, 'the fixture still has the split floor');
  const res = validatePlan(structuredClone(rawPlan), context);
  assert.equal(res.ok, true, res.errors.join('\n'));
  const plan = res.value;
  assert.equal(plan.map.length, 3);
  assert.equal(plan.geometry.shelfCount, 3);
  const floors = plan.map.filter((r) => r.surface === 'floor');
  assert.equal(floors.length, 1);
  assert.equal(floors[0].shelfIndex, 2, 'the floor is the lowest row');
  assert.equal(floors[0].level, 'Floor');
  /* The model's own fracs for the two shelves survive (0.05, 0.45), and the
     floor is at the floor, instead of all five rows being re-spaced evenly
     with two floor zones drawn 32 and 19 inches up. */
  assert.deepEqual(plan.geometry.shelfYFracs, [0.05, 0.45, 1]);
  for (const name of ['Bag of rice', 'Potatoes', 'Bananas', 'Green glass bottles in box']) {
    assert.ok(floors[0].items.some((i) => i.name === name), name);
  }
  for (const step of plan.steps) for (const r of step.rows || []) assert.ok(r >= 0 && r < 3, `step row ${r}`);
  assert.deepEqual(plan.layout.sections.map((s) => s.rows), [[0, 1], [2]]);
  assert.ok(plan.productNeeds.every((n) => !/^Floor: /.test(n.targetZone)), 'product targets name the merged row');
});

test('every benchmark plan validates as it did, and none keeps a heavy or breakable item overhead', () => {
  for (const f of ALL) {
    const { rawPlan, context, validation } = load(f);
    const res = validatePlan(structuredClone(rawPlan), context);
    assert.equal(res.ok, validation.ok, `${f}: ${res.errors.join('; ')}`);
    if (!res.ok) continue;
    assert.deepEqual(overheadHazards(res.value), [], f);
    const floors = res.value.map.filter((r) => r.surface === 'floor');
    assert.ok(floors.length <= 1, f);
    if (floors.length) assert.equal(floors[0].shelfIndex, res.value.map.length - 1, `${f}: floor is last`);
    const items = (p) => p.map.flatMap((r) => (r.items || []).map((i) => i.name)).sort();
    assert.deepEqual(items(res.value), items(rawPlan), `${f}: nothing is lost or invented`);
  }
});

/* ---------- the rules, on small plans ---------- */

const row = (shelfIndex, extra = {}) => ({
  level: `Shelf ${shelfIndex}`, icon: 'middle', zone: 'Stuff', why: 'x', shelfIndex,
  safety: { flag: null, why: null }, items: [], surface: 'shelf', ...extra,
});
const plan = (map, fracs) => ({
  map, steps: [], safetyNotes: [],
  geometry: { unit: 'in', width: 36, height: 80, depth: 16, shelfCount: map.length, shelfYFracs: fracs, estimated: true },
});
const kids = { household: { kids: { present: true, ageYears: { min: 3, max: 3 } } } };
const adults = { household: { kids: { present: false } } };

test('a heavy item goes to the lowest row; a breakable one to eye level', () => {
  const p = plan([
    row(0, { items: [{ name: 'Rice bag', flags: ['heavy'] }, { name: 'Glass jars', flags: ['fragile'] }, { name: 'Paper towels', flags: [] }] }),
    row(1, { eye: true }), row(2), row(3, { surface: 'floor' }),
  ], [0.1, 0.35, 0.6, 1]);
  lowerHeavyOverhead(p, adults);
  assert.deepEqual(p.map[0].items.map((i) => i.name), ['Paper towels']);
  assert.deepEqual(p.map[1].items.map((i) => i.name), ['Glass jars']);
  assert.deepEqual(p.map[3].items.map((i) => i.name), ['Rice bag']);
});

test('with a young child, breakables go low too, at or below waist height and never to a kid-safe row', () => {
  const p = plan([
    row(0, { items: [{ name: 'Glass bottles', flags: ['fragile'] }] }),
    row(1, { eye: true }), row(2), row(3, { safety: { flag: 'kid-safe', why: 'Snacks they reach.' } }),
  ], [0.1, 0.35, 0.6, 0.85]);
  lowerHeavyOverhead(p, kids);
  assert.deepEqual(p.map[2].items.map((i) => i.name), ['Glass bottles'], 'row 2 is 32in up, row 3 is kid-safe');
});

test('a chemical stays high with a young child even if heavy, so the reach rule still holds', () => {
  const p = plan([
    row(0, { items: [{ name: 'Bleach jug', flags: ['heavy', 'chemical'] }] }),
    row(1, { eye: true }), row(2, { surface: 'floor' }),
  ], [0.1, 0.4, 1]);
  lowerHeavyOverhead(p, kids);
  assert.deepEqual(p.map[0].items.map((i) => i.name), ['Bleach jug']);
  assert.ok(80 * (1 - 0.1) >= KID_REACH_IN);
});

test('drinking glasses, fragile boxes and light things stay where the plan put them', () => {
  for (const item of [{ name: 'Wine glasses', flags: ['fragile'] }, { name: 'Cereal boxes', flags: ['fragile'] }, { name: 'Paper plates', flags: [] }]) {
    assert.equal(overheadKind(item), null, item.name);
  }
  assert.equal(overheadKind({ name: 'Glass bottled drinks', flags: [] }), 'breakable', 'named glass bottles count unflagged');
  assert.equal(overheadKind({ name: 'Olive oil bottles', flags: ['fragile'] }), 'breakable');
});

test('a rod, a door or a drawer never receives a moved item; with nowhere to go, the item stays', () => {
  const p = plan([
    row(0, { items: [{ name: 'Storage tub of books', flags: ['heavy'] }] }),
    row(1, { eye: true, surface: 'rod' }), row(2, { surface: 'drawer' }),
  ], [0.1, 0.3, 0.7]);
  lowerHeavyOverhead(p, adults);
  assert.equal(p.map[0].items.length, 1);
  assert.equal(p.safetyNotes.length, 0);
});

test('a step on the old row also names the new one when it names the item', () => {
  const p = plan([
    row(0, { items: [{ name: 'Glass jars', flags: ['fragile'] }, { name: 'Napkins' }], zone: 'Napkins · Glass jars' }),
    row(1, { eye: true, zone: 'Cereal' }),
  ], [0.1, 0.4]);
  p.steps = [{ task: 'Line up the jars', time: '5 min', why: 'x', rows: [0] }, { task: 'Stack napkins', time: '5 min', why: 'x', rows: [0] }];
  lowerHeavyOverhead(p, adults);
  assert.deepEqual(p.steps[0].rows, [0, 1]);
  assert.deepEqual(p.steps[1].rows, [0]);
  assert.equal(p.map[0].zone, 'Napkins');
  assert.equal(p.map[1].zone, 'Cereal · Glass jars');
});

/* The live run on Saawan's real pantry (12-14): the slow cooker was moved
   down, the safety note said so, and step 4 still sent it to the top shelf. */
test('a step that sends a moved item up to its old row now sends it to the new one', () => {
  const p = plan([
    row(0, { level: 'Top shelf', items: [{ name: 'Water bottle' }, { name: 'Slow cooker or small appliance', flags: ['heavy'] }] }),
    row(1, { level: 'Upper-middle shelf', eye: true }), row(2, { level: 'Lower shelf' }),
  ], [0.1, 0.4, 0.7]);
  p.steps = [
    { task: 'Move the slow cooker and small appliances to the top shelf', time: '10 min', why: 'x', rows: [0] },
    { task: 'Put the slow cooker up high', time: '5 min', why: 'x', rows: [0] },
    { task: 'Put the water bottle and slow cooker on the top shelf', time: '5 min', why: 'x', rows: [0] },
    { task: 'Wipe down the top shelf', time: '5 min', why: 'x', rows: [0] },
  ];
  lowerHeavyOverhead(p, adults);
  assert.equal(p.steps[0].task, 'Move the slow cooker and small appliances to the lower shelf');
  assert.equal(p.steps[1].task, 'Put the slow cooker on the lower shelf');
  assert.equal(p.steps[2].task, 'Put the water bottle and slow cooker on the top shelf', 'the water bottle still belongs up there');
  assert.equal(p.steps[3].task, 'Wipe down the top shelf', 'a step that does not name the item is left alone');
  assert.match(p.safetyNotes[0], /moved down to the lower shelf/);
});

test('a step naming a moved item but a different destination is left alone', () => {
  const p = plan([
    row(0, { level: 'Top shelf', items: [{ name: 'Glass jars', flags: ['fragile'] }] }),
    row(1, { level: 'Eye level', eye: true }), row(2, { level: 'Bottom shelf' }),
  ], [0.1, 0.4, 0.7]);
  p.steps = [{ task: 'Refill the glass jars and put them at eye level', time: '10 min', why: 'x', rows: [0] }];
  lowerHeavyOverhead(p, adults);
  assert.equal(p.steps[0].task, 'Refill the glass jars and put them at eye level');
});

test('floor rows on walls, or with different safety flags, are not merged', () => {
  const walled = plan([row(0, { wall: 'left', surface: 'floor' }), row(1, { wall: 'back', surface: 'floor' }), row(2, { wall: 'back' })], [0.2, 0.5, 0.8]);
  mergeFloorRows(walled);
  assert.equal(walled.map.length, 3);
  const flagged = plan([row(0), row(1, { surface: 'floor', safety: { flag: 'lock-or-latch', why: 'Dog food.' } }), row(2, { surface: 'floor' })], [0.2, 0.5, 0.8]);
  mergeFloorRows(flagged);
  assert.equal(flagged.map.length, 3);
});

test('a single floor row that is not last moves to the bottom', () => {
  const p = plan([row(0, { surface: 'floor', items: [{ name: 'Water case' }] }), row(1), row(2)], [0.2, 0.5, 0.8]);
  p.steps = [{ task: 'Stack water', time: '5 min', why: 'x', rows: [0, 2] }];
  mergeFloorRows(p);
  assert.deepEqual(p.map.map((r) => r.surface), ['shelf', 'shelf', 'floor']);
  assert.deepEqual(p.map.map((r) => r.shelfIndex), [0, 1, 2]);
  assert.deepEqual(p.steps[0].rows, [2, 1]);
  assert.deepEqual(p.geometry.shelfYFracs, [0.5, 0.8, 1]);
});

test('the prompt states both rules the validator now repairs', () => {
  const fn = readFileSync(new URL('../supabase/functions/analyze-space/index.ts', import.meta.url), 'utf8');
  assert.match(fn, /never sit on a row above the eye-level row/);
  assert.match(fn, /The floor is ONE level/);
});
