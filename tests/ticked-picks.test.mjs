import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getDemoScenario } from '../js/demo-scenarios.js';
import { normalizeAi } from '../js/plan.js';
import { applyCategoryEdits } from '../js/personalize.js';
import { SETUP_TYPES, SETUP_DIMS, SPACE_CFG, optionsForHousehold, scenarioKeyFor } from '../js/wizard-data.js';
import { SETUP_ARCHETYPE } from '../js/layout.js';
import { hazardFlagsFor, isMedicine } from '../supabase/functions/_shared/hazards.js';
import { dropNobodysHousehold, prepareDemoPlanState, state } from '../js/state.js';

/* Every setup, with every chip ticked and no photo: the plan Saawan got on the
   phone in all ten spaces (review of 12-24), which put medicine in with the
   cleaners, cleaners beside the food containers and left two picks out. */
const household = { adults: 2, kidCount: 0, petCount: 0, kids: { present: 'no', ages: [] }, pets: { present: 'no', types: [] }, mobility: [], notes: '' };
const plans = Object.entries(SETUP_TYPES).flatMap(([space, setups]) => setups.map((setup) => {
  const d = SETUP_DIMS[setup.id];
  const chips = optionsForHousehold(SPACE_CFG[space].categories, household);
  const plan = (measured) => {
    const ai = normalizeAi(getDemoScenario(scenarioKeyFor(space, setup.id), null, household,
      { prefs: [], budget: null, effort: 'Weekend reset', toggles: {}, dims: { w_in: d.w * 12, h_in: d.h * 12, d_in: d.d * 12 }, dimsMeasured: measured }, setup.id));
    applyCategoryEdits(ai, chips, { offered: chips, archetype: SETUP_ARCHETYPE[setup.id] });
    return ai;
  };
  return { id: setup.id, space, chips, ai: plan(false), measured: plan(true) };
}));
const names = (row) => row.items.map((i) => i.name);
const cleaner = (n) => hazardFlagsFor(n).includes('chemical') && !isMedicine(n) && !/batter/i.test(n);
const said = (ai) => JSON.stringify([ai.sum, ai.summary, ai.steps, ai.map.map((m) => [m.why, m.zone])]);
const every = (check) => {
  assert.equal(plans.length, 37);
  const bad = plans.flatMap((p) => [check(p)].flat().filter(Boolean).map((b) => `${p.id}: ${b}`));
  assert.deepEqual(bad, []);
};

test('a ticked chip that shares only a vague word with the plan still gets a place', () => {
  const held = (id) => plans.find((p) => p.id === id).ai.map.flatMap(names);
  every((p) => p.space === 'pantry' && !p.ai.map.flatMap(names).some((n) => /\b(?:drinks|water|soda|juice)\b/i.test(n)) && 'no Drinks');
  every((p) => p.chips.includes('Batteries & tools') && !held(p.id).some((n) => /batter/i.test(n)) && 'no Batteries & tools');
});

test('something from every ticked chip is on the map', () => {
  // Things the plan names in its own words, not the chip's.
  const alike = [[/pots & pans/i, /cookware|pots|pans/i], [/dishes/i, /plates|dishes/i], [/tools/i, /tools|drill|hammer|batter/i], [/first aid/i, /first[- ]aid|bandage/i]];
  const stems = (s) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2 && w !== 'and').map((w) => w.replace(/(?:es|s)$/, '').slice(0, 6));
  every((p) => {
    const all = p.ai.map.flatMap(names), text = [...all.flatMap(stems)], notes = JSON.stringify(p.ai).toLowerCase();
    return p.chips.filter((c) => !stems(c).some((w) => text.includes(w))
      && !alike.some(([chip, thing]) => chip.test(c) && all.some((n) => thing.test(n)))
      // A shape that cannot hold it safely says where it goes instead.
      && !stems(c).some((w) => notes.includes(w))).map((c) => `nowhere for ${c}`);
  });
});

test('medicine has its own latched place, never the one the cleaners are in', () => {
  every((p) => p.ai.map.filter((m) => names(m).some(isMedicine) && names(m).some(cleaner)).map((m) => `${m.lv} holds both`));
  const vanity = plans.filter((p) => p.chips.some(isMedicine) && /vanity|undersink|bath/i.test(p.space + p.id));
  assert.ok(vanity.length > 0);
  for (const p of vanity) {
    const row = p.ai.map.find((m) => names(m).some(isMedicine));
    assert.match(row.safety?.flag || '', /^(?:lock-or-latch|keep-high)$/, p.id);
    assert.ok(p.ai.steps.some((s) => /medicines in their own latched box/i.test(s.t)), `${p.id} has no step for it`);
  }
});

test('in a kitchen cabinet the cleaners share with nothing you eat from, and heavy cookware is low', () => {
  const cabinets = plans.filter((p) => p.space === 'cabinet' || p.chips.some((c) => /pots & pans/i.test(c)));
  assert.ok(cabinets.length >= 4);
  for (const { id, ai } of cabinets) {
    for (const m of ai.map.filter((r) => names(r).some(cleaner))) {
      assert.deepEqual(names(m).filter((n) => /dish|plate|glass|mug|picnic|food|container|cookware|pots|pans/i.test(n)), [], `${id} ${m.lv}`);
    }
    const at = ai.map.findIndex((m) => names(m).some((n) => /\bpots\b|cookware/i.test(n)));
    assert.ok(at >= 0 && !ai.map[at].eye && !/top|upper/i.test(ai.map[at].lv), `${id} keeps the pots at ${ai.map[at]?.lv}`);
  }
});

test('a size nobody measured is called typical, and a measured one measured', () => {
  every(({ ai }) => /measured at/i.test(said(ai)) && 'says measured');
  assert.ok(plans.filter(({ ai }) => /at a typical size of/i.test(said(ai))).length > 30);
  assert.ok(plans.filter(({ measured }) => /measured at/i.test(said(measured))).length > 30);
});

test('no plan empties a drawer onto a drawer, or knows a linen shelf is nearly empty', () => {
  every(({ ai }) => /\b(?:onto|on) the drawers?\b(?! bank)/i.test(ai.steps.map((s) => `${s.t} ${s.w}`).join(' ')) && 'onto the drawer');
  every(({ ai }) => /nearly empty|top shelf (?:is|sits) empty/i.test(said(ai)) && 'claims an empty shelf');
});

test('the sample leaves nobody at home, and the next real plan does not inherit it', () => {
  prepareDemoPlanState(state);
  assert.equal(state.household.kids.present, null);
  dropNobodysHousehold(state);
  assert.equal(state.household.adults, 2);
  assert.notEqual(state.household.kids.present, null);
  // An answer is never dropped.
  state.household = { ...state.household, adults: 1 };
  dropNobodysHousehold(state);
  assert.equal(state.household.adults, 1);
});

/* The rest of the same review: advice that read as careless. */
test('the final photo is the last step, after the ones the answers add', () => {
  const plan = getDemoScenario('pantry', null, { ...household, mobility: ['Uses a wheelchair'] },
    { prefs: [], budget: null, effort: 'Weekend reset', toggles: {} }, 'reachin');
  assert.ok(plan.steps.some((s) => /seated reach band/.test(s.task)), 'the answer added its step');
  assert.match(plan.steps.at(-1).task, /final photo/i);
});

test('hanging clothes go on a rod, and spare bedding never does', () => {
  every((p) => p.ai.map.filter((m) => p.ai.map.some((r) => r.surface === 'rod'))
    .flatMap((m) => names(m).filter((n) => (/hanging clothes/i.test(n) && m.surface !== 'rod') || (/bedding/i.test(n) && m.surface === 'rod')).map((n) => `${n} on ${m.lv}`)));
});

test('a counter keeps the appliances, and the glasses go up to eye level', () => {
  every((p) => {
    const counter = p.ai.map.find((m) => m.surface === 'worktop');
    return p.space === 'cabinet' && counter && names(counter).some((n) => /\bglasses\b/i.test(n)) && 'glasses on the counter';
  });
});

test('a cleaner is not listed twice in two wordings', () => {
  every((p) => {
    const all = p.ai.map.flatMap(names);
    return all.includes('Cleaning supplies') && all.some((n) => /^cleaning (?:spray|product)/i.test(n)) && 'cleaning supplies twice';
  });
});

test('an under-bed plan never sends anything to a bottom drawer or a top', () => {
  const steps = plans.find((p) => p.id === 'underbed').ai.steps;
  assert.doesNotMatch(JSON.stringify(steps), /bottom drawer|tray on top/i);
});

test('a fridge plan uses its door, and a top freezer comes first', () => {
  for (const p of plans.filter((q) => q.space === 'fridge')) assert.ok(p.ai.map.some((m) => m.surface === 'door'), p.id);
  assert.match(plans.find((p) => p.id === 'topfreezer').ai.map[0].lv, /freezer/i);
});
