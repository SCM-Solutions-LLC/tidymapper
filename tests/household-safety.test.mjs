import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePlan, lowerHeavyOverhead, secureHazards, reachKidItems, KID_REACH_IN } from '../supabase/functions/_shared/planSchema.js';
import { householdRisk, hazardFlagFor, dogToxicFood, heavyByName, overheadKind } from '../supabase/functions/_shared/hazards.js';

/* Household safety, decided by the validator's repairs rather than left to
   the prompt (P0 of the 2026-12-15 remediation). Every plan here is a fixture
   built for the rule it tests; no model call is made.

   A five-row reach-in pantry, 84in tall. Row heights from the fracs:
   0: 84*(1-0.08)=77in, 1: 84*(1-0.28)=60in (eye), 2: 84*(1-0.48)=44in,
   3: 84*(1-0.68)=27in, 4: floor. */
const FRACS = [0.08, 0.28, 0.48, 0.68, 1];
function row(i, over = {}) {
  const levels = ['Top shelf', 'Eye-level shelf', 'Middle shelf', 'Low shelf', 'Floor'];
  return {
    level: levels[i], icon: 'middle', zone: over.zone || 'Mixed', why: 'Like with like.',
    shelfIndex: i, safety: over.safety || { flag: null, why: null }, items: over.items || [],
    surface: over.surface || (i === 4 ? 'floor' : 'shelf'),
    ...(over.eye !== undefined ? { eye: over.eye } : i === 1 ? { eye: true } : {}),
  };
}
function pantry(rowsOver = {}, steps) {
  return {
    spaceType: 'Pantry', summary: 'A reach-in pantry.',
    map: [0, 1, 2, 3, 4].map((i) => row(i, rowsOver[i] || {})),
    geometry: { unit: 'in', width: 36, height: 84, depth: 16, shelfCount: 5, shelfYFracs: FRACS.slice(), estimated: true },
    steps: steps || Array.from({ length: 5 }, (_, i) => ({ task: `Sort shelf ${i + 1}`, time: '10 min', why: 'Keeps zones clear.' })),
    productNeeds: [],
  };
}
const ctx = (household) => ({ effort: 'Quick refresh', household });
const TODDLER = { kids: { present: true, ageYears: { min: 2, max: 2 } }, pets: { present: false, types: [] } };
const DOG = { kids: { present: false }, pets: { present: true, types: ['Dog'] } };
const CAT = { kids: { present: false }, pets: { present: true, types: ['Cat'] } };
const BOTH = { kids: { present: true, ageYears: { min: 3, max: 6 } }, pets: { present: true, types: ['Dog', 'Cat'] } };
const NONE = { kids: { present: false, answered: true }, pets: { present: false, types: [] } };
const where = (plan, name) => plan.map.find((r) => (r.items || []).some((i) => i.name === name));

test('householdRisk reads the household the way every rule needs it', () => {
  assert.deepEqual(householdRisk(TODDLER), { kidsPresent: true, youngKids: true, petsPresent: false, dog: false, cat: false, unknown: false });
  assert.equal(householdRisk({ kids: { present: true } }).youngKids, true, 'no ages given is not evidence of an older child');
  assert.equal(householdRisk({ kids: { present: true, ageYears: { min: 12 } } }).youngKids, false);
  assert.equal(householdRisk(DOG).dog, true);
  assert.equal(householdRisk(DOG).cat, false);
  assert.equal(householdRisk({ pets: { present: true, types: ['Other'] } }).cat, true, 'a pet nobody named is treated as a climber');
  assert.equal(householdRisk({ pets: { present: true } }).cat, true);
  assert.equal(householdRisk(null).unknown, true, 'no household answers at all');
  assert.equal(householdRisk({ kids: { present: false, answered: false } }).unknown, true);
  assert.equal(householdRisk(NONE).unknown, false);
});

test('hazard and heavy names: food is food, cans are heavy, a can opener is not', () => {
  assert.equal(hazardFlagFor('Cooking spray'), null);
  assert.equal(hazardFlagFor('Coffee pods'), null);
  assert.equal(hazardFlagFor('Laundry pods'), 'chemical');
  assert.equal(hazardFlagFor('Paint cans'), 'chemical');
  assert.equal(hazardFlagFor('Box cutter'), 'sharp');
  assert.equal(dogToxicFood('Dark chocolate bars'), true);
  assert.equal(dogToxicFood('Raisins'), true);
  assert.equal(dogToxicFood('Rice'), false);
  assert.equal(heavyByName('Canned tomatoes'), true);
  assert.equal(heavyByName('Can opener'), false);
  assert.equal(overheadKind({ name: 'Stand mixer', flags: [] }), 'heavy');
});

/* ---------- toddlers ---------- */

test('toddler: bleach on the low shelf moves up out of reach, with a badge and a note', () => {
  const p = pantry({ 3: { items: [{ name: 'Bleach', flags: ['chemical'] }, { name: 'Paper towels', flags: [] }] } });
  const r = validatePlan(p, ctx(TODDLER));
  assert.equal(r.ok, true, r.errors.join('\n'));
  const to = where(r.value, 'Bleach');
  assert.equal(to.shelfIndex, 0, 'the highest row out of reach');
  assert.ok(to.safety.flag, 'the row that now holds it says why');
  assert.ok(r.value.safetyNotes.some((n) => /Bleach moved up to the top shelf/.test(n)));
});

test('toddler: an unflagged medicine is recognised by name and moved', () => {
  const p = pantry({ 2: { items: [{ name: "Children's medicine", flags: [] }] } });
  const r = validatePlan(p, ctx(TODDLER));
  assert.equal(r.ok, true, r.errors.join('\n'));
  const it = r.value.map.flatMap((x) => x.items).find((i) => /medicine/.test(i.name));
  assert.ok(it.flags.includes('chemical'), 'the flag is added, so later rules read it too');
  assert.notEqual(where(r.value, "Children's medicine").shelfIndex, 2);
});

test('toddler: an after-school snack on the top shelf comes down to where a child reaches', () => {
  const p = pantry({ 0: { items: [{ name: 'Snack packs', flags: ['kid-frequent'] }] } });
  const r = validatePlan(p, ctx(TODDLER));
  assert.equal(r.ok, true, r.errors.join('\n'));
  const to = where(r.value, 'Snack packs');
  assert.ok(84 * (1 - FRACS[to.shelfIndex]) <= KID_REACH_IN || to.surface === 'floor');
  assert.ok(r.value.safetyNotes.some((n) => /a child can reach without climbing/.test(n)));
});

test('toddler: a kid-frequent item is not put on a row that holds a hazard', () => {
  const p = pantry({
    0: { items: [{ name: 'Juice boxes', flags: ['kid-frequent'] }] },
    2: { items: [{ name: 'Vitamins', flags: [] }] },
  });
  const r = validatePlan(p, ctx(TODDLER));
  assert.equal(r.ok, true, r.errors.join('\n'));
  const juice = where(r.value, 'Juice boxes');
  assert.ok(!juice.items.some((i) => (i.flags || []).includes('chemical')));
});

test('toddler: heavy and breakable things come down to waist height, never onto the kid-safe row', () => {
  const p = pantry({
    0: { items: [{ name: 'Glass jars', flags: ['fragile'] }, { name: 'Slow cooker', flags: [] }] },
    3: { safety: { flag: 'kid-safe', why: 'Snacks your toddler can reach.' }, items: [{ name: 'Crackers', flags: ['kid-frequent'] }] },
  });
  const r = validatePlan(p, ctx(TODDLER));
  assert.equal(r.ok, true, r.errors.join('\n'));
  for (const n of ['Glass jars', 'Slow cooker']) {
    const to = where(r.value, n);
    assert.notEqual(to.shelfIndex, 0, n);
    assert.notEqual(to.safety.flag, 'kid-safe', n);
  }
});

/* ---------- dogs ---------- */

test('dog only: cleaners and chocolate on the floor move up; height is enough for a dog', () => {
  const p = pantry({ 4: { items: [{ name: 'Dog food bin', flags: ['heavy'] }, { name: 'Dish soap and cleaners', flags: [] }, { name: 'Chocolate chips', flags: [] }] } });
  const r = validatePlan(p, ctx(DOG));
  assert.equal(r.ok, true, r.errors.join('\n'));
  assert.equal(where(r.value, 'Dog food bin').shelfIndex, 4, 'the dog food stays on the floor');
  for (const n of ['Dish soap and cleaners', 'Chocolate chips']) {
    const to = where(r.value, n);
    assert.ok(84 * (1 - FRACS[to.shelfIndex]) >= KID_REACH_IN, `${n} is out of a dog's reach`);
  }
  assert.ok(where(r.value, 'Chocolate chips').items.find((i) => i.name === 'Chocolate chips').flags.includes('pet-toxic'));
  for (const row of r.value.map) assert.notEqual(row.safety.flag, 'kid-safe', 'no kid badge in a home without kids');
});

/* ---------- cats ---------- */

test('cat only: a high shelf is not a barrier, so the row asks for a latch, in words that do not claim one exists', () => {
  const p = pantry({ 0: { items: [{ name: 'Bleach', flags: ['chemical'] }] } });
  const r = validatePlan(p, ctx(CAT));
  assert.equal(r.ok, true, r.errors.join('\n'));
  const top = where(r.value, 'Bleach');
  assert.equal(top.shelfIndex, 0, 'already out of reach of a dog or child, so not moved');
  assert.equal(top.safety.flag, 'lock-or-latch');
  assert.match(top.safety.why, /Cats can climb/);
  assert.match(top.safety.why, /add a latch if this spot has none/);
});

test('cat only: a keep-high badge from the model is upgraded, not trusted', () => {
  const p = pantry({ 0: { safety: { flag: 'keep-high', why: 'Out of reach.' }, items: [{ name: 'Pest spray', flags: ['chemical'] }] } });
  const r = validatePlan(p, ctx(CAT));
  assert.equal(r.ok, true, r.errors.join('\n'));
  assert.equal(where(r.value, 'Pest spray').safety.flag, 'lock-or-latch');
});

/* ---------- children and pets together ---------- */

test('kids, a dog and a cat: hazard moves out of reach AND gets a latch; kid snacks stay reachable', () => {
  const p = pantry({
    3: { items: [{ name: 'Dishwasher pods', flags: [] }, { name: 'Fruit snacks', flags: ['kid-frequent'] }] },
  });
  const r = validatePlan(p, ctx(BOTH));
  assert.equal(r.ok, true, r.errors.join('\n'));
  const pods = where(r.value, 'Dishwasher pods');
  assert.ok(84 * (1 - FRACS[pods.shelfIndex]) >= KID_REACH_IN);
  assert.equal(pods.safety.flag, 'lock-or-latch');
  assert.equal(where(r.value, 'Fruit snacks').shelfIndex, 3);
});

/* ---------- nobody said ---------- */

test('unknown household: hazards still go out of reach, with no badge the validator would reject', () => {
  const p = pantry({ 3: { items: [{ name: 'Drain cleaner', flags: ['chemical'] }] } });
  const r = validatePlan(p, ctx(null));
  assert.equal(r.ok, true, r.errors.join('\n'));
  assert.ok(84 * (1 - FRACS[where(r.value, 'Drain cleaner').shelfIndex]) >= KID_REACH_IN);
  for (const row of r.value.map) assert.equal(row.safety.flag, null);
});

test('a household that said no kids and no pets is left as the model planned it', () => {
  const p = pantry({ 3: { items: [{ name: 'Drain cleaner', flags: ['chemical'] }] } });
  const r = validatePlan(p, ctx(NONE));
  assert.equal(r.ok, true, r.errors.join('\n'));
  assert.equal(where(r.value, 'Drain cleaner').shelfIndex, 3);
});

/* ---------- no safe place ---------- */

test('no shelf out of reach: the row is latched and a note says to store it somewhere that latches', () => {
  const p = pantry({ 2: { items: [{ name: 'Oven cleaner', flags: ['chemical'] }] } });
  p.geometry.height = 40;   // a low cabinet: nothing reaches 48in
  const r = validatePlan(p, ctx(TODDLER));
  assert.equal(r.ok, true, r.errors.join('\n'));
  assert.equal(where(r.value, 'Oven cleaner').safety.flag, 'lock-or-latch');
  assert.ok(r.value.safetyNotes.some((n) => /Nothing in this space is out of reach for oven cleaner/.test(n) && /elsewhere in your home/.test(n)));
});

/* ---------- overhead, without the model's eye marker ---------- */

test('no eye-level row marked: heavy things on a 77in shelf still come down', () => {
  const p = pantry({ 0: { items: [{ name: 'Canned goods', flags: [] }, { name: 'Paper towels', flags: [] }] }, 1: { eye: false } });
  for (const r of p.map) delete r.eye;
  lowerHeavyOverhead(p, ctx(NONE));
  assert.equal(where(p, 'Canned goods').shelfIndex, 4, 'heavy goes to the lowest row, the floor');
  assert.equal(where(p, 'Paper towels').shelfIndex, 0, 'light things stay');
});

test('an eye-level marker on a shelf over your head is not trusted: things there still come down', () => {
  const p = pantry({ 0: { eye: true, items: [{ name: 'Glass bottles', flags: ['fragile'] }] }, 1: { eye: false } });
  lowerHeavyOverhead(p, ctx(NONE));
  assert.notEqual(where(p, 'Glass bottles').shelfIndex, 0);
});

test('with a young child, a heavy chemical overhead moves only to a row still well out of reach', () => {
  const p = pantry({ 0: { items: [{ name: 'Bleach jug', flags: ['heavy', 'chemical'] }] } });
  lowerHeavyOverhead(p, ctx(TODDLER));
  assert.equal(where(p, 'Bleach jug').shelfIndex, 1, 'to the 60in row, not down to the 27in one');
});

/* ---------- one instruction, several moved things ---------- */

test('a step naming several moved things is rewritten once, and agrees with every one of them', () => {
  const p = pantry({ 0: { zone: 'Appliances · Bottles', items: [{ name: 'Slow cooker', flags: ['heavy'] }, { name: 'Glass bottles', flags: ['fragile'] }] } }, [
    { task: 'Put the slow cooker and glass bottles on the top shelf', time: '10 min', why: 'Clears the counter.', rows: [0] },
    { task: 'Sort snacks', time: '10 min', why: 'Easy to find.' },
    { task: 'Label bins', time: '10 min', why: 'Easy to find.' },
  ]);
  const r = validatePlan(p, ctx(NONE));
  assert.equal(r.ok, true, r.errors.join('\n'));
  const step = r.value.steps[0];
  assert.doesNotMatch(step.task, /top shelf/, step.task);
  assert.match(step.task, /lower shelves/, 'two things, two rows: the step says lower shelves');
  assert.ok(!r.value.map[0].items.length);
  assert.doesNotMatch(r.value.map[0].zone, /Bottles/);
});

test('a hazard moved up: the step that put it on the floor now names its new shelf', () => {
  const p = pantry({ 4: { items: [{ name: 'Bleach', flags: ['chemical'] }] } }, [
    { task: 'Put the bleach on the floor', time: '5 min', why: 'Heavy.', rows: [4] },
    { task: 'Sort snacks', time: '10 min', why: 'Easy to find.' },
    { task: 'Label bins', time: '10 min', why: 'Easy to find.' },
  ]);
  const r = validatePlan(p, ctx(TODDLER));
  assert.equal(r.ok, true, r.errors.join('\n'));
  assert.doesNotMatch(r.value.steps[0].task, /floor/, r.value.steps[0].task);
  assert.ok(r.value.steps[0].rows.includes(where(r.value, 'Bleach').shelfIndex));
});

/* ---------- multi-wall heights ---------- */

test('walk-in: the top shelf of the third wall is read as high, not as the floor', () => {
  const walls = ['left', 'left', 'left', 'back', 'back', 'back', 'right', 'right', 'right'];
  const p = {
    spaceType: 'Walk-in pantry', summary: 'A U-shaped walk-in.',
    map: walls.map((w, i) => ({
      level: `${w} ${i % 3}`, icon: 'middle', zone: 'Mixed', why: 'Like with like.', shelfIndex: i,
      safety: { flag: null, why: null }, items: [], surface: 'shelf', wall: w, tier: i % 3, ...(i % 3 === 1 ? { eye: true } : {}),
    })),
    geometry: { unit: 'in', width: 72, height: 96, depth: 72, shelfCount: 9, shelfYFracs: [0.1, 0.4, 0.8, 0.1, 0.4, 0.8, 0.1, 0.4, 0.8], estimated: true },
    layout: { type: 'walkin-u' },
    steps: Array.from({ length: 5 }, (_, i) => ({ task: `Sort wall ${i + 1}`, time: '10 min', why: 'Keeps zones clear.' })),
    productNeeds: [],
  };
  // Fracs restart per wall, so the validator spaces them evenly over all
  // nine rows: row 6 (the right wall's top shelf) would read about 37in.
  p.map[6].items.push({ name: 'Bleach', flags: ['chemical'] });
  p.map[8].items.push({ name: 'Kibble bin', flags: [] });
  const r = validatePlan(p, ctx(TODDLER));
  assert.equal(r.ok, true, r.errors.join('\n'));
  const bleach = where(r.value, 'Bleach');
  assert.ok(84 * 0 + 96 * (1 - r.value.geometry.shelfYFracs[bleach.shelfIndex]) >= KID_REACH_IN,
    'whatever it lands on passes the prompt\'s own height rule');
});

test('walk-in with no eye marks: a heavy pot on the third wall\'s top shelf is seen as overhead and comes down that wall', () => {
  const walls = ['left', 'left', 'left', 'back', 'back', 'back', 'right', 'right', 'right'];
  const p = {
    spaceType: 'Walk-in pantry', summary: 'A U-shaped walk-in.',
    map: walls.map((w, i) => ({
      level: `${w} shelf ${i % 3}`, icon: 'middle', zone: 'Mixed', why: 'Like with like.', shelfIndex: i,
      safety: { flag: null, why: null }, items: [], surface: 'shelf', wall: w, tier: i % 3,
    })),
    geometry: { unit: 'in', width: 72, height: 96, depth: 72, shelfCount: 9, shelfYFracs: [0.1, 0.4, 0.8, 0.1, 0.4, 0.8, 0.1, 0.4, 0.8], estimated: true },
    layout: { type: 'walkin-u' },
    steps: Array.from({ length: 5 }, (_, i) => ({ task: `Sort wall ${i + 1}`, time: '10 min', why: 'Keeps zones clear.' })),
    productNeeds: [],
  };
  p.map[6].items.push({ name: 'Cast iron pans', flags: [] });
  const r = validatePlan(p, ctx(NONE));
  assert.equal(r.ok, true, r.errors.join('\n'));
  const to = where(r.value, 'Cast iron pans');
  assert.equal(to.wall, 'right', 'same wall');
  assert.ok(to.shelfIndex > 6, `moved down from the top of the right wall (now ${to.level})`);
});

/* ---------- the repairs keep each other's promises ---------- */

test('secureHazards and reachKidItems are no-ops for a plan that already follows the rules', () => {
  const p = pantry({
    0: { safety: { flag: 'keep-high', why: 'Out of reach.' }, items: [{ name: 'Bleach', flags: ['chemical'] }] },
    3: { items: [{ name: 'Snack packs', flags: ['kid-frequent'] }] },
  });
  const before = JSON.stringify(p);
  secureHazards(p, ctx(TODDLER));
  reachKidItems(p, ctx(TODDLER));
  assert.equal(JSON.stringify(p), before);
});

test('the prompt tells the model what the repair writes: a latch is recommended, not assumed', async () => {
  const { readFileSync } = await import('node:fs');
  const fn = readFileSync(new URL('../supabase/functions/analyze-space/index.ts', import.meta.url), 'utf8');
  assert.match(fn, /"lock-or-latch" flag is a recommendation, not a description/);
  assert.match(fn, /never say the zone is already locked/);
});

test('the browser sends whether the household questions were answered', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../js/plan.js', import.meta.url), 'utf8');
  assert.match(src, /answered:!!state\.householdTouched \|\| h\.kids\.present==='yes'/);
  assert.match(src, /answered:!!state\.householdTouched \|\| h\.pets\.present==='yes'/);
});
