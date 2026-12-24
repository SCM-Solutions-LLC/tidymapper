import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lowerRowFor, aboveEye, keepLowKind, drawnHeightIn, EYE_IN as CLIENT_EYE_IN } from '../js/keepLow.js';
import { includeSpotted, applyCategoryEdits } from '../js/personalize.js';
import { normalizeAi } from '../js/plan.js';
import { getDemoScenario } from '../js/demo-scenarios.js';
import { SETUP_TYPES, scenarioKeyFor } from '../js/wizard-data.js';
import { rowHeights, EYE_IN } from '../supabase/functions/_shared/planSchema.js';

/* Heavy things and glass that someone adds by hand stay at eye level or lower
   (js/keepLow.js), as the plan's own rows do (planSchema lowerHeavyOverhead). */
const rows = [
  { shelfIndex: 0, zone: 'Top' },
  { shelfIndex: 1, zone: 'Eye', eye: true },
  { shelfIndex: 2, zone: 'Low' },
];

test('a heavy thing aimed above the eye goes to the eye row', () => {
  assert.equal(lowerRowFor({ name: 'Canned soup' }, rows, rows[0]), rows[1]);
  assert.equal(lowerRowFor({ name: 'Cast iron pan' }, rows, rows[0]), rows[1]);
});

test('glass jars go down too; a light thing, or a row at or under the eye, stays', () => {
  assert.equal(lowerRowFor({ name: 'Glass jars' }, rows, rows[0]), rows[1]);
  assert.equal(lowerRowFor({ name: 'Cereal' }, rows, rows[0]), null);
  assert.equal(lowerRowFor({ name: 'Canned soup' }, rows, rows[1]), null);
  assert.equal(lowerRowFor({ name: 'Canned soup' }, rows, rows[2]), null);
});

test('each wall has its own eye row, and a wall with none is left alone', () => {
  const room = [
    { shelfIndex: 0, wall: 'back' }, { shelfIndex: 1, wall: 'back', eye: true },
    { shelfIndex: 2, wall: 'left' }, { shelfIndex: 3, wall: 'left', eye: true },
    { shelfIndex: 4, wall: 'right' }, { shelfIndex: 5, wall: 'right' },
  ];
  assert.equal(lowerRowFor({ name: 'Water bottles' }, room, room[2]), room[3]);
  assert.equal(lowerRowFor({ name: 'Water bottles' }, room, room[4]), null);
});

test('an eye row that takes nothing passes the thing to the next row under it that does', () => {
  const r = [{ shelfIndex: 0 }, { shelfIndex: 1, eye: true, surface: 'rod' }, { shelfIndex: 2, surface: 'drawer' }, { shelfIndex: 3, surface: 'shelf' }];
  assert.equal(lowerRowFor({ name: 'Paint cans' }, r, r[0]), r[3]);
});

test('a plan thing goes by its flags; a missing row is not above anything', () => {
  assert.equal(keepLowKind({ name: 'Mixer bowl', flags: ['heavy'] }), 'heavy');
  assert.equal(aboveEye(rows, null), false);
  assert.equal(aboveEye(rows, rows[0]), true);
});

test('glass named by what it holds counts; a plain jar or a wine glass does not', () => {
  for (const name of ['Wine bottles', 'Bottles of red wine', 'Mason jars', 'Vodka bottle']) assert.equal(keepLowKind({ name }), 'breakable', name);
  for (const name of ['Peanut butter jar', 'Shampoo bottles', 'Wine glasses', 'Wine rack', 'Ginger bottle']) assert.equal(keepLowKind({ name }), null, name);
});

test('a wall with no eye row is read by height when the size is known', () => {
  const room = [
    { shelfIndex: 0, wall: 'back' }, { shelfIndex: 1, wall: 'back', eye: true },
    { shelfIndex: 2, wall: 'right' }, { shelfIndex: 3, wall: 'right' },
  ];
  assert.equal(lowerRowFor({ name: 'Slow cooker' }, room, room[2], { height: 84 }), room[3]);
  // A low cabinet: its top shelf is within reach.
  assert.equal(lowerRowFor({ name: 'Slow cooker' }, room, room[2], { height: 36 }), null);
});

/* Every built-in plan: the client reads heights as the validator does, and
   nothing heavy added from any row, or by a chip, ends up over the eye. */
const PLANS = Object.entries(SETUP_TYPES).flatMap(([space, list]) => list.map((t) => ({
  id: `${space} ${t.id}`, raw: () => getDemoScenario(scenarioKeyFor(space, t.id), null, {}, null, t.id),
})));

test('row heights match the validator on every built-in plan', () => {
  assert.equal(CLIENT_EYE_IN, EYE_IN);
  for (const { id, raw } of PLANS) {
    const plan = raw();
    const { drawn } = rowHeights(plan);
    for (const row of plan.map) assert.equal(drawnHeightIn(plan.map, row, plan.geometry), drawn.get(row), `${id}: ${row.level}`);
  }
});

const tooHigh = (plan, row) => {
  const run = plan.map.filter((r) => r.wall === row.wall);
  const eye = run.find((r) => r.eye);
  return eye ? row.shelfIndex < eye.shelfIndex : rowHeights(plan).drawn.get(row) > EYE_IN;
};

test('a heavy or glass thing added back from the photo never lands overhead in a built-in plan', () => {
  for (const { id, raw } of PLANS) {
    for (let i = 0; i < raw().map.length; i++) {
      for (const name of ['Slow cooker', 'Glass jars of rice', 'Wine bottles']) {
        const plan = normalizeAi(raw());
        plan.spotted = [{ name, row: plan.map[i].shelfIndex, source: 'photo', included: false }];
        includeSpotted(plan, 0, []);
        const to = plan.map.find((r) => r.items.some((it) => it.added));
        if (to) assert.ok(!tooHigh(plan, to), `${id}: ${name} from ${plan.map[i].lv} went to ${to.lv}`);
      }
    }
  }
});

test('the note says lower down when the wall has no eye-level one', () => {
  const plan = normalizeAi(getDemoScenario(scenarioKeyFor('pantry', 'lshape'), null, {}, null, 'lshape'));
  const from = plan.map.find((r) => r.lv === 'Short run: upper shelf');
  plan.spotted = [{ name: 'Slow cooker', row: from.shelfIndex, source: 'photo', included: false }];
  includeSpotted(plan, 0, []);
  assert.ok(plan.map.find((r) => r.lv === 'Short run: lower shelf').items.some((it) => it.name === 'Slow cooker'));
  assert.ok(plan.steps.some((s) => /It goes lower down, not overhead\./.test(s.w || '')), JSON.stringify(plan.steps));
});

test('a heavy chip skips an eye row that takes nothing', () => {
  const plan = {
    cats: [], steps: [],
    map: [
      { lv: 'Top shelf', zone: 'Canned goods overflow', shelfIndex: 0, surface: 'shelf', items: [] },
      { lv: 'Rod', zone: 'Coats', shelfIndex: 1, eye: true, surface: 'rod', items: [] },
      { lv: 'Low shelf', zone: 'Shoes', shelfIndex: 2, surface: 'shelf', items: [] },
    ],
  };
  applyCategoryEdits(plan, ['Canned goods'], ['Canned goods']);
  assert.deepEqual(plan.map.map((r) => r.items.length), [0, 0, 1]);
});
