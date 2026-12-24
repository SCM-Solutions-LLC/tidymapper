import test from 'node:test';
import assert from 'node:assert/strict';
import { state, resetWizardAnswers } from '../js/state.js';
import { SAFETY_NONE, SAFETY_OPTIONS, safetySelection, toggleSafety, applyScanAnswers } from '../js/screens/wizard.js';
import { buildAnalysisContext } from '../js/plan.js';
import { householdRisk } from '../supabase/functions/_shared/hazards.js';

/* The photo step's one safety question (2026-12-24). It stands in for the
   household step on a quick plan, so the rules that keep cleaners and blades
   out of reach have to get the same answer from it. */

const fresh = () => { resetWizardAnswers(state); state.space = 'pantry'; };
const risk = () => householdRisk(buildAnalysisContext().household);

test('with nothing ticked the household stays unanswered, and guarded', () => {
  fresh();
  assert.deepEqual(safetySelection(), []);
  assert.equal(risk().unknown, true);
});

test('each answer reaches the safety rules as itself', () => {
  const want = {
    'Kids under 10': { youngKids: true, dog: false, cat: false },
    'Dog': { youngKids: false, dog: true, cat: false },
    'Cat': { youngKids: false, dog: false, cat: true },
    // An unnamed pet is treated as one that climbs.
    'Other pet': { youngKids: false, dog: false, cat: true },
    [SAFETY_NONE]: { youngKids: false, dog: false, cat: false },
  };
  assert.deepEqual(SAFETY_OPTIONS, Object.keys(want));
  for(const [option, expected] of Object.entries(want)){
    fresh();
    toggleSafety(option);
    assert.deepEqual(safetySelection(), [option]);
    const { youngKids, dog, cat, unknown } = risk();
    assert.deepEqual({ youngKids, dog, cat, unknown }, { ...expected, unknown: false }, option);
  }
});

test('the analysis is told who is home, never a count nobody gave', () => {
  fresh();
  toggleSafety('Kids under 10');
  toggleSafety('Dog');
  const h = buildAnalysisContext().household;
  assert.equal(h.adults, null);
  assert.deepEqual(h.kids, { present: true, count: null, ages: [], ageYears: { min: 0, max: 9 }, answered: true });
  assert.deepEqual(h.pets, { present: true, count: null, types: ['Dog'], answered: true });
});

test('unticking the last answer takes it back instead of saying "none"', () => {
  fresh();
  toggleSafety('Dog');
  toggleSafety('Dog');
  assert.deepEqual(safetySelection(), []);
  assert.equal(risk().unknown, true);
  toggleSafety(SAFETY_NONE);
  toggleSafety(SAFETY_NONE);
  assert.equal(risk().unknown, true);
});

test('"none" clears the others, and any other clears "none"', () => {
  fresh();
  toggleSafety('Cat');
  toggleSafety('Kids under 10');
  toggleSafety(SAFETY_NONE);
  assert.deepEqual(safetySelection(), [SAFETY_NONE]);
  toggleSafety('Cat');
  assert.deepEqual(safetySelection(), ['Cat']);
});

test('a pet the photos showed arrives ticked, with children still unanswered', () => {
  fresh();
  applyScanAnswers({ seenSetup: null, shelfCount: null, size: null, containers: [], categories: [], items: [{ name: 'Dog treats' }] });
  assert.deepEqual(safetySelection(), ['Dog']);
  assert.equal(risk().unknown, true, 'dog food says nothing about children');
});

test('a household already counted on its own step keeps its counts', () => {
  fresh();
  Object.assign(state.household, { adults: 1, kidCount: 3, petCount: 0 });
  state.household.kids = { present: 'yes', ages: ['Toddler', 'Teen'] };
  state.householdTouched = true;
  toggleSafety('Dog');
  assert.equal(state.householdQuick, false);
  assert.equal(buildAnalysisContext().household.kids.count, 3);
  toggleSafety('Kids under 10');
  assert.deepEqual(state.household.kids.ages, ['Teen'], 'the teenager still lives there');
  assert.equal(state.household.kids.present, 'yes');
});
