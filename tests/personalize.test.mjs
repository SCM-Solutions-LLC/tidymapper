import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCategoryEdits, EFFORT_STEPS, REVISIONS, applyRevision, planMinuteRange } from '../js/personalize.js';
import { getDemoScenario } from '../js/demo-scenarios.js';
import { STYLESETS, prefsForStyles } from '../js/wizard-data.js';

// Every wizard answer must leave a visible, attributable trace in the plan —
// otherwise the plan reads as a template. These tests run the deterministic
// personalization layer against real scenarios for real spaces.

const NO_KIDS = { kids: { present: 'no', ages: [] }, pets: { present: null, types: [] }, mobility: [], notes: '' };

function freshPlan(space = 'pantry', goal = 'find', answers = null) {
  return getDemoScenario(space, goal, NO_KIDS, answers);
}

function stepText(plan) {
  return plan.steps.map(s => s.task + ' ' + (s.why || '')).join(' | ');
}

/* The headline time must contain the plan's own step times, whichever effort
   was chosen. Asserting the exact string reproduced whatever the code did; this
   asserts the property that makes the number worth printing, which is what a
   table of fixed bands could not hold — one of them covered up to 100 minutes
   under the label "45–90 min". */
function assertTimeCoversSteps(plan, label = '') {
  const { lo, hi } = planMinuteRange(plan.steps);
  if (!hi) return;
  const m = String(plan.time).match(/(\d+(?:\.\d+)?)\s*(?:[–-]\s*(\d+(?:\.\d+)?))?/);
  assert.ok(m, `${label}: "${plan.time}" carries no number`);
  const unit = /hour/i.test(plan.time) ? 60 : 1;
  const low = Number(m[1]) * unit, high = Number(m[2] || m[1]) * unit;
  // rounding to 5 minutes / half hours is allowed to move each end a little
  assert.ok(low <= lo + 15 && high >= hi - 15,
    `${label}: says "${plan.time}" over ${lo}–${hi} min of steps`);
}

/* ---------- prefs: all 13 leave a trace ---------- */

const PREF_TRACES = {
  'Use only what I already own': p => p.productNeeds.length === 0 && /already own/i.test(stepText(p) + p.dontBuy),
  'Open to buying storage': p => (p.opportunities || []).some(o => /open to buying/i.test(o)),
  'Keep frequent items easy to reach': p => /easy to reach/i.test(stepText(p) + p.map.map(m => m.why).join(' ')),
  'Hide visual clutter': p => /hide visual clutter|opaque/i.test(stepText(p)),
  'Kid-friendly access': p => p.map.some(m => m.safety && m.safety.flag === 'kid-safe' && /kid-friendly/i.test(m.safety.why || '')),
  'No drilling or permanent installation': p => (p.opportunities || []).some(o => /no drilling/i.test(o)) && !p.productNeeds.some(n => ['door-rack', 'hook-rack'].includes(n.type)),
  'Minimal look': p => /minimal look/i.test(p.summary) && p.map.every(m => (m.items || []).length <= 2),
  'Labels and categories': p => /labels and categories/i.test(stepText(p)),
  'Maximize vertical space': p => /vertical space/i.test(stepText(p)),
  'Make heavy items safer': p => /heavy items safer|heavy/i.test(stepText(p)),
  'Use clear containers': p => /clear containers/i.test(stepText(p)),
  'Use baskets / hidden storage': p => /baskets/i.test(stepText(p)),
  'Easy to maintain': p => /easy to maintain|weekly reset/i.test(stepText(p)),
};

for (const [pref, check] of Object.entries(PREF_TRACES)) {
  test(`pref "${pref}" leaves a cited trace in the plan`, () => {
    const plan = freshPlan('pantry', 'find', { prefs: [pref] });
    assert.ok(check(plan), `no trace of "${pref}" — steps: ${stepText(plan)}`);
  });
}

test('prefs leave traces across different spaces, not just pantry', () => {
  for (const space of ['garage', 'closet', 'drawers', 'bathroom']) {
    const plan = freshPlan(space, 'find', { prefs: ['Labels and categories', 'Easy to maintain'] });
    assert.ok(/labels and categories/i.test(stepText(plan)), `labels trace missing in ${space}`);
    assert.ok(/easy to maintain|weekly reset/i.test(stepText(plan)), `maintain trace missing in ${space}`);
  }
});

/* ---------- toggles: all 7 leave a trace; dedupe against prefs ---------- */

const TOGGLE_TRACES = {
  rental: [{ rental: 'yes' }, p => (p.opportunities || []).some(o => /rental/i.test(o))],
  drill: [{ drill: 'no' }, p => (p.opportunities || []).some(o => /drilling isn/i.test(o))],
  heavy: [{ heavy: 'yes' }, p => /heavy/i.test(stepText(p))],
  hidden: [{ hidden: 'yes' }, p => /hidden|opaque/i.test(stepText(p))],
  daily: [{ daily: 'yes' }, p => /daily|easiest-to-reach/i.test(stepText(p))],
  rarely: [{ rarely: 'yes' }, p => /rarely used/i.test(stepText(p))],
  kids: [{ kids: 'yes' }, p => p.map.some(m => m.safety && m.safety.flag === 'kid-safe' && /kids will access/i.test(m.safety.why || ''))],
};

for (const [name, [toggles, check]] of Object.entries(TOGGLE_TRACES)) {
  test(`toggle "${name}" leaves a cited trace`, () => {
    const plan = freshPlan('pantry', 'find', { toggles });
    assert.ok(check(plan), `no trace of toggle ${name} — steps: ${stepText(plan)}`);
  });
}

test('equivalent pref + toggle produce ONE cited step, not two (dedupe)', () => {
  const plan = freshPlan('pantry', 'find', {
    prefs: ['Make heavy items safer'],
    toggles: { heavy: 'yes' },
  });
  const heavySteps = plan.steps.filter(s => /heavy items.*(lowest|bottom) shelf/i.test(s.task));
  assert.equal(heavySteps.length, 1, `expected exactly one heavy step, got ${heavySteps.length}`);
  assert.match(heavySteps[0].why, /You asked to make heavy items safer/, 'the existing step must carry the citation');
});

/* ---------- budget ---------- */

test('$0 budget: zero purchases, cited, with a shop-your-home step', () => {
  const plan = freshPlan('pantry', 'find', { budget: '$0' });
  assert.equal(plan.productNeeds.length, 0);
  assert.match(plan.dontBuy, /\$0 budget/);
  assert.match(stepText(plan), /shop your own home/i);
});

test('"Use only what I already own" also zeroes purchases even with a budget set', () => {
  const plan = freshPlan('garage', 'find', { budget: 'Under $100', prefs: ['Use only what I already own'] });
  assert.equal(plan.productNeeds.length, 0);
  assert.match(plan.dontBuy, /already own/i);
});

test('Under $50 keeps at most 3 high-priority needs', () => {
  const plan = freshPlan('pantry', 'find', { budget: 'Under $50' });
  assert.ok(plan.productNeeds.length <= 3);
  assert.ok(plan.productNeeds.every(p => p.priority === 'high'));
});

/* ---------- effort ---------- */

test('Quick reset trims to its band; safety and personalized steps survive', () => {
  const answers = {
    effort: 'Quick 30-minute reset',
    prefs: ['Labels and categories'],
    toggles: { heavy: 'yes' },
  };
  const plan = freshPlan('pantry', 'find', answers);
  assert.ok(plan.steps.length <= EFFORT_STEPS['Quick 30-minute reset'],
    `expected <=${EFFORT_STEPS['Quick 30-minute reset']} steps, got ${plan.steps.length}`);
  assert.match(stepText(plan), /labels and categories/i, 'personalized label step was trimmed');
  assert.match(stepText(plan), /heavy/i, 'safety-relevant heavy step was trimmed');
  /* This used to assert '~30 min' flat, which is the defect rather than the
     contract: the six surviving steps add up to about an hour, and the
     report printed half that. The effort answer sizes the plan; the time is
     a fact about the steps that ended up on it. */
  assertTimeCoversSteps(plan, 'Quick 30-minute reset');
});

test('Full reorganization grows to its band with cited per-zone steps', () => {
  const plan = freshPlan('pantry', 'find', { effort: 'Full reorganization' });
  assert.ok(plan.steps.length >= 12, `expected a deep plan, got ${plan.steps.length} steps`);
  assert.match(stepText(plan), /Full reorganization/, 'added steps must cite the chosen effort');
});

/* ---------- dims ---------- */

test('deep and narrow measurements produce cited advice', () => {
  const deep = freshPlan('pantry', 'find', { dims: { w_in: 36, h_in: 72, d_in: 18 } });
  // The pantry scenario already recommends a turntable, so the measurement is
  // cited on the recommendation; spaces without one get an opportunity line.
  const deepTrace = (deep.opportunities || []).some(o => /18″ deep/.test(o))
    || (deep.productNeeds || []).some(p => /18″ deep/.test(p.purpose));
  assert.ok(deepTrace, 'deep-shelf advice missing');
  const narrow = freshPlan('closet', 'find', { dims: { w_in: 20, h_in: 72, d_in: 12 } });
  assert.ok((narrow.opportunities || []).some(o => /20″ wide/.test(o)), 'narrow-space advice missing');
});

test('the depth citation on a turntable starts a new sentence', () => {
  // A need's purpose is a fragment with no full stop, and the citation was
  // appended straight onto it: the fridge read "Spin sauces into view instead
  // of digging Your shelves measure 18″ deep".
  for (const space of ['pantry', 'cabinet', 'laundry', 'bathroom', 'fridge']) {
    const plan = freshPlan(space, 'find', { dims: { w_in: 36, h_in: 72, d_in: 18 } });
    const tt = (plan.productNeeds || []).find(p => p.type === 'turntable');
    assert.ok(tt && /18″ deep/.test(tt.purpose), `${space}: no cited turntable`);
    assert.match(tt.purpose, /[.!?] Your \w+ measure 18″ deep/, `${space}: ${tt.purpose}`);
  }
});

/* ---------- differentiation: no two profiles get the same plan ---------- */

test('two different answer sets for the same space produce materially different plans', () => {
  const a = freshPlan('pantry', 'find', {
    prefs: ['Minimal look', 'Use only what I already own'],
    budget: '$0', effort: 'Quick 30-minute reset', toggles: { rental: 'yes' },
  });
  const b = freshPlan('pantry', 'find', {
    prefs: ['Maximize vertical space', 'Use clear containers', 'Labels and categories'],
    budget: 'Under $250', effort: 'Full reorganization', toggles: { heavy: 'yes', rarely: 'yes' },
  });
  assert.notEqual(a.steps.length, b.steps.length, 'step counts should differ');
  assert.notDeepEqual(a.steps.map(s => s.task), b.steps.map(s => s.task));
  assert.equal(a.productNeeds.length, 0);
  assert.ok(b.productNeeds.length > 0);
});

/* ---------- review-screen category edits (normalized shape) ---------- */

function normalizedFixture() {
  return {
    cats: ['Cereal', 'Snacks', 'Cans'],
    map: [
      { lv: 'Top shelf', zone: 'Bulk & backup', why: '', eye: false, items: [{ name: 'Cereal', size: 'm', flags: [] }] },
      { lv: 'Eye level', zone: 'Daily snacks', why: '', eye: true, items: [{ name: 'Snacks', size: 'm', flags: [] }] },
      { lv: 'Middle', zone: 'Cans & jars', why: '', eye: false, items: [{ name: 'Cans', size: 'm', flags: [] }] },
    ],
  };
}

test('unticking a category removes it from every zone', () => {
  const plan = applyCategoryEdits(normalizedFixture(), ['Cereal', 'Cans']); // Snacks unticked
  const names = plan.map.flatMap(m => m.items.map(i => i.name));
  assert.ok(!names.includes('Snacks'));
  assert.deepEqual(plan.cats, ['Cereal', 'Cans']);
});

test('an added category lands in exactly one zone (keyword fit first)', () => {
  const plan = applyCategoryEdits(normalizedFixture(), ['Cereal', 'Snacks', 'Cans', 'Jars']);
  const zonesWithJars = plan.map.filter(m => m.items.some(i => i.name === 'Jars'));
  assert.equal(zonesWithJars.length, 1);
  assert.equal(zonesWithJars[0].zone, 'Cans & jars', 'should keyword-match the jars zone');
});

test('zone labels and rationales mentioning a removed category are scrubbed', () => {
  const plan = {
    cats: ['Cereal', 'Snacks'],
    map: [{
      lv: 'Eye level', zone: 'Snacks · Cereal', eye: true,
      why: 'Snacks stay at eye level for fast mornings. Cereal boxes line up beside them.',
      items: [{ name: 'Snack packets', size: 'm', flags: [] }, { name: 'Cereal', size: 'm', flags: [] }],
    }],
  };
  applyCategoryEdits(plan, ['Cereal']); // Snacks removed
  const m = plan.map[0];
  assert.equal(m.zone, 'Cereal', 'zone label should drop the removed segment');
  assert.doesNotMatch(m.why, /snack/i, 'rationale sentence mentioning the removed category should be dropped');
  assert.match(m.why, /Cereal boxes/, 'unrelated rationale sentences survive');
  assert.deepEqual(m.items.map(i => i.name), ['Cereal'], 'stem match should drop "Snack packets"');
});

test('an added category with no keyword fit falls back to the eye-level zone', () => {
  const plan = applyCategoryEdits(normalizedFixture(), ['Cereal', 'Snacks', 'Cans', 'Pet food']);
  const zone = plan.map.find(m => m.items.some(i => i.name === 'Pet food'));
  assert.ok(zone.eye, 'fallback placement should be the eye-level zone');
});

/* The "Adjust this plan" screen offers eleven options. Six of them did
   something; the other five — minimal, kid, capacity, hide, labels — fell
   through to a re-render of the identical step list while still announcing
   "Plan revised: Maximize storage capacity" and a success toast. The
   checklist came back byte-for-byte the same. Each already had a preference
   handler doing exactly what its copy promises, so they route there now. */
test('every Adjust option that claims to revise the plan actually changes it', () => {
  const household = { kids: { present: 'no', ages: [] }, pets: { present: 'no', types: [] }, mobility: [], notes: '' };

  for (const id of Object.keys(REVISIONS)) {
    const plan = getDemoScenario('pantry', 'find', household);
    const before = JSON.stringify({ map: plan.map, steps: plan.steps, summary: plan.summary, productNeeds: plan.productNeeds });

    assert.equal(applyRevision(plan, id), true, `${id}: revision refused on a fresh plan`);
    const after = JSON.stringify({ map: plan.map, steps: plan.steps, summary: plan.summary, productNeeds: plan.productNeeds });
    assert.notEqual(after, before, `${id}: claimed to revise the plan but changed nothing`);

    // Applying the same revision twice is refused rather than compounding —
    // 'Minimal look' appends to the summary, so a second pass would repeat it.
    const repeated = JSON.parse(JSON.stringify(plan));
    assert.equal(applyRevision(plan, id), false, `${id}: applied twice`);
    assert.deepEqual(plan.map, repeated.map, `${id}: a refused revision still mutated the plan`);
    assert.equal(plan.summary, repeated.summary);
  }
});

test('an unknown Adjust option revises nothing and says so', () => {
  const plan = getDemoScenario('pantry', 'find', { kids: { present: 'no', ages: [] }, pets: { present: 'no', types: [] }, mobility: [], notes: '' });
  assert.equal(applyRevision(plan, 'fewer'), false, 'step-count options are handled separately, not as revisions');
  assert.equal(applyRevision(null, 'minimal'), false, 'a missing plan must not throw');
});

/* ---------- revisions run on the NORMALIZED plan ----------
   The Adjust screen calls applyRevision on state.ai, where steps are {t,m,w}
   — not the raw {task,time,why} the scenarios emit. The handlers used to
   assume raw and appended steps the renderer showed as "undefined". */

const { state } = await import('../js/state.js');
const { normalizeAi } = await import('../js/plan.js');

function normalizedPlan(space = 'pantry', goal = 'find', household = NO_KIDS) {
  state.dims = null; // normalizeGeometry reads the wizard's measurements
  return normalizeAi(getDemoScenario(space, goal, household));
}

test('every revision keeps the normalized step shape — no raw {task} steps, no "undefined"', () => {
  for (const id of Object.keys(REVISIONS)) {
    const plan = normalizedPlan();
    assert.equal(applyRevision(plan, id), true, `${id}: first application refused`);
    for (const st of plan.steps) {
      assert.equal(typeof st.t, 'string', `${id}: step lost its title: ${JSON.stringify(st)}`);
      assert.ok(st.t && st.t !== 'undefined', `${id}: step renders as undefined`);
      assert.ok(!('task' in st), `${id}: raw-shape step leaked into the normalized plan`);
      assert.ok((st.m ?? '') !== 'undefined' && (st.w ?? '') !== 'undefined', `${id}: time/why render as undefined`);
    }
    assert.equal(applyRevision(plan, id), false, `${id}: second application must refuse`);
  }
});

test('a revision that cites an existing step writes to the normalized field', () => {
  const plan = normalizedPlan(); // pantry has an "Add labels if available" step
  applyRevision(plan, 'labels');
  const labeled = plan.steps.find(s => /label/i.test(s.t + ' ' + s.w));
  assert.ok(labeled, 'label step missing');
  assert.match(labeled.w, /labels and categories/i, 'citation landed on the wrong field');
  assert.ok(!('why' in labeled), 'citation created a parallel raw field');
});

test('minimal look cites once, even after the style already asked for it', () => {
  state.dims = null;
  const plan = normalizeAi(getDemoScenario('closet', 'find', NO_KIDS, { prefs: ['Minimal look'] }));
  applyRevision(plan, 'minimal');
  assert.equal(plan.summary.split('You asked for a minimal look').length - 1, 1,
    `summary stacked the sentence: ${plan.summary}`);
});

test('kid-friendly revision leaves a visible trace even when a kid-safe zone already exists', () => {
  const KIDS = { kids: { present: 'yes', ages: ['Toddler'] }, pets: { present: null, types: [] }, mobility: [], notes: '' };
  const plan = normalizedPlan('pantry', 'find', KIDS);
  assert.ok(plan.map.some(m => m.safety && m.safety.flag === 'kid-safe'), 'precondition: scenario already kid-safe');
  const before = JSON.stringify(plan.map);
  assert.equal(applyRevision(plan, 'kid'), true);
  assert.notEqual(JSON.stringify(plan.map), before, '"Plan revised" announced with nothing visibly changed');
});

/* The kid-friendly revision must cite the zone that IS kid-safe and must
   never weld "you asked for kid-friendly access" onto a keep-high or
   lock-or-latch hazard zone (the bathroom's chemicals caddy sits at
   map[len-2], which the old handler picked by position). */
test('the kid revision never touches a hazard zone', () => {
  for (const space of ['pantry', 'cabinet', 'closet', 'garage', 'bathroom', 'dresser', 'linen', 'drawers', 'workbench', 'fridge']) {
    state.dims = null;
    const plan = normalizeAi(getDemoScenario(space, null,
      { kids: { present: 'yes', ages: ['Toddler'] }, pets: { present: 'no', types: [] }, mobility: [], notes: '' }));
    const hazardsBefore = plan.map
      .filter(m => m.safety && ['keep-high', 'lock-or-latch'].includes(m.safety.flag))
      .map(m => ({ lv: m.lv, flag: m.safety.flag, why: m.safety.why }));
    applyRevision(plan, 'kid');
    for (const h of hazardsBefore) {
      const now = plan.map.find(m => m.lv === h.lv);
      assert.equal(now.safety.flag, h.flag, `${space}: hazard flag on "${h.lv}" was changed`);
      assert.equal(now.safety.why, h.why, `${space}: kid citation landed on hazard zone "${h.lv}"`);
    }
    assert.ok(plan.map.some(m => m.safety && m.safety.flag === 'kid-safe'),
      `${space}: the revision promised a kid-safe zone and produced none`);
  }
});

/* ---------- goals ----------
   The wizard takes as many answers to "What bugs you most?" as the user
   wants. Only the FIRST was read, through goalIdFor(), which collapses 30 of
   the 57 options to 'unsure' — a branch that does nothing. A third of a
   whole step, including every bathroom answer but one, changed nothing. */

import { SPACE_CFG, goalIdFor } from '../js/wizard-data.js';

const ALL_GOALS = Object.entries(SPACE_CFG).flatMap(([space, cfg]) => cfg.goals.map(g => ({ space, goal: g })));

test('every goal the wizard offers leaves a step citing the user\'s own words', () => {
  assert.ok(ALL_GOALS.length >= 50, `expected the full goal set, got ${ALL_GOALS.length}`);
  for (const { space, goal } of ALL_GOALS) {
    const plan = getDemoScenario(space, goalIdFor(goal), NO_KIDS, { goals: [goal], effort: 'Full overhaul' });
    assert.ok(stepText(plan).includes(goal),
      `${space}: "${goal}" (id ${goalIdFor(goal)}) produced no step quoting it`);
  }
});

test('every selected goal is read, not just the first', () => {
  const goals = ['Can\'t find anything', 'Hard to keep tidy', 'Expired food hides in back'];
  const plan = getDemoScenario('pantry', 'find', NO_KIDS, { goals, effort: 'Full overhaul' });
  for (const g of goals) {
    assert.ok(stepText(plan).includes(g), `"${g}" was dropped — only the first goal was read`);
  }
});

test('goal advice is not duplicated when the same goal is passed twice', () => {
  const plan = getDemoScenario('pantry', 'find', NO_KIDS,
    { goals: ['Hard to keep tidy', 'Hard to keep tidy'], effort: 'Full overhaul' });
  const cited = plan.steps.filter(s => (s.why || '').includes('Hard to keep tidy'));
  assert.equal(cited.length, 1, `expected one cited step, got ${cited.length}`);
});

test('a goal-cited step survives effort trimming', () => {
  // Goal steps are personalized, so the "Quick refresh" trim must not drop
  // the one thing the user said bothers them most.
  const plan = getDemoScenario('pantry', 'find', NO_KIDS,
    { goals: ['Expired food hides in back'], effort: 'Quick refresh' });
  assert.ok(stepText(plan).includes('Expired food hides in back'),
    'the trim removed the step that cites the user\'s stated problem');
});

/* ---------- style answers must be answered, not merely matched ----------
   36 cards bridge to 17 preferences, which is fine — "Labeled drawers" and
   "Labeled shelves" are one intent in two nouns. What was not fine is what the
   bridge did on the way through. */

const STYLE_HOUSEHOLD = {
  adults: 2, kidCount: 0, petCount: 0,
  kids: { present: 'no', ages: [] }, pets: { present: 'no', types: [] },
  mobility: [], notes: '',
};
const STYLE_SETUP = {
  pantry: 'cabinet', cabinet: 'cabinet', drawers: 'drawers', closet: 'reachin',
  dresser: 'dresser', bathroom: 'undersink', linen: 'linen', garage: 'utility',
  workbench: 'workbench', fridge: 'bottomfreezer',
};
const styleAnswers = (label) => ({
  prefs: [...prefsForStyles([label])], styles: [label],
  budget: null, effort: 'Weekend reset', toggles: {}, dims: null, metric: false,
});

test('every style card leaves a trace a reader can find', () => {
  const missing = [];
  for (const [space, cards] of Object.entries(STYLESETS)) {
    for (const card of cards) {
      const plan = getDemoScenario(space, 'find', STYLE_HOUSEHOLD,
        styleAnswers(card.label), STYLE_SETUP[space]);
      const cited = plan.steps.some(s => s.cite);
      const inProse = /minimal look/i.test(plan.summary)
        || (plan.opportunities || []).some(o => o.includes(card.label));
      if (!cited && !inProse) missing.push(`${space}/${card.label}`);
    }
  }
  assert.deepEqual(missing, [], `style cards with no trace in the plan:\n${missing.join('\n')}`);
});

test('a citation never lands on a step the surface scrub is about to delete', () => {
  /* The garage projection adds "Hang hand tools on the pegboard", /hang/ matched
     it, and the scrub then removed it — a garage rack has no pegboard — so the
     answer that cited it vanished between the two. The user picked a card, the
     plan agreed with them, and then deleted the agreement. */
  const plan = getDemoScenario('garage', 'find', STYLE_HOUSEHOLD,
    styleAnswers('Everything on the wall'), 'utility');
  const cited = plan.steps.find(s => s.cite);
  assert.ok(cited, `no cited step survived: ${plan.steps.map(s => s.task).join(' | ')}`);
  assert.match(cited.task, /hook|wall rack/i,
    'cited a step that is not about wall storage');
  assert.doesNotMatch(cited.task, /pegboard/i, 'cited the pegboard step the scrub removes');
});

test('"everything on the wall" is not answered with shelf risers', () => {
  /* It bridged to "Maximize vertical space", whose handler adds risers — which
     sit ON shelves, the opposite of clearing the floor. */
  const plan = getDemoScenario('garage', 'find', STYLE_HOUSEHOLD,
    styleAnswers('Everything on the wall'), 'utility');
  const cited = plan.steps.find(s => s.cite);
  assert.doesNotMatch(cited.task, /riser/i);
});

test('a mention is not a fulfilment', () => {
  /* "Box holiday decorations into labeled bins" is a boxing step. Crediting it
     as the garage's "Big readable labels" answer left a user who asked for
     labels findable from the doorway with no labelling step and their answer
     stapled to a holiday-decorations task. */
  const plan = getDemoScenario('garage', 'find', STYLE_HOUSEHOLD,
    styleAnswers('Big readable labels'), 'utility');
  const cited = plan.steps.find(s => s.cite);
  assert.match(cited.task, /^Label\b/i,
    `cited a step that only mentions labels: "${cited.task}"`);
});

test('a styling answer is never served by a safety step', () => {
  /* "Put all chemicals in one caddy, up high" exists because bleach is
     dangerous, not because anyone likes caddies. It carries the word the
     container preferences match on, and citing it told a user who asked for
     trays and caddies that the chemical-storage rule answered their taste. */
  const plan = getDemoScenario('bathroom', 'find', STYLE_HOUSEHOLD,
    styleAnswers('Trays & caddies'), 'undersink');
  const cited = plan.steps.find(s => s.cite);
  assert.doesNotMatch(cited.task, /chemical|bleach|medicine/i,
    `styling answer cited a safety step: "${cited.task}"`);
});

test('the plan uses the container word the user picked', () => {
  /* Five spaces bridge to one basket preference, but nobody picked a bridge.
     Being told to corral things into baskets when you asked for caddies is the
     plan answering a question you did not ask. */
  const cases = [
    ['drawers', 'Trays & caddies', 'drawers', /trays and caddies/i],
    ['linen', 'Woven baskets', 'linen', /woven baskets/i],
    ['garage', 'Clear latching totes', 'utility', /latching totes/i],
    ['bathroom', 'Clear acrylic', 'undersink', /clear acrylic/i],
  ];
  for (const [space, label, setup, want] of cases) {
    const plan = getDemoScenario(space, 'find', STYLE_HOUSEHOLD, styleAnswers(label), setup);
    const cited = plan.steps.find(s => s.cite);
    assert.match(cited.task, want, `${space}/${label}: plan used its word, not theirs`);
    // and the substitution left a sentence, not a splice
    assert.doesNotMatch(cited.task, /per (?:trays|woven|latching|clear)/i,
      `${space}/${label}: noun substitution broke the sentence — "${cited.task}"`);
  }
});

test('a fallback plan owns up to the note it could not read', () => {
  /* The free-text note is the one place someone can say something no question
     asked about. It reaches the model, but a fallback plan has no model, and
     silently dropping it leaves the user believing it was considered. */
  const household = { ...STYLE_HOUSEHOLD, notes: 'the bottom shelf is warped and wobbles' };
  const plan = getDemoScenario('pantry', 'find', household,
    { ...styleAnswers('Keep it simple'), household }, 'cabinet');
  const line = (plan.opportunities || []).find(o => /You told us/.test(o));
  assert.ok(line, `no acknowledgement of the note: ${JSON.stringify(plan.opportunities)}`);
  assert.match(line, /warped/, 'did not quote the note back');
  /* It must not claim to have used it. Saying "we applied your note" when
     nothing did is worse than saying nothing. */
  assert.match(line, /nothing here accounts for it/i);
});

test('no note, no line', () => {
  const plan = getDemoScenario('pantry', 'find', STYLE_HOUSEHOLD,
    styleAnswers('Keep it simple'), 'cabinet');
  assert.equal((plan.opportunities || []).some(o => /You told us/.test(o)), false);
});

/* QA pass 2026-12-11 (SC-GAR-B2): a ticked "Paint & chemicals" on an overhead
   rack was placed on "Rack deck: front half", under the plan's own note that
   nothing chemical goes on the rack. The projection applies the rule; the
   category edit runs after it and placed the chip anyway. */
test('a ticked category the shape cannot safely hold is not put on it', async () => {
  const { normalizeAi } = await import('../js/plan.js');
  const plan = normalizeAi(getDemoScenario('garage', null, NO_KIDS, null, 'overhead'));
  applyCategoryEdits(plan, ['Holiday decor', 'Camping gear', 'Paint & chemicals'], {
    offered: ['Tools', 'Paint & chemicals', 'Sports gear', 'Camping gear', 'Holiday decor', 'Garden supplies', 'Bulk household'],
    archetype: 'overhead-rack',
  });
  const names = plan.map.flatMap(m => m.items.map(i => i.name));
  assert.ok(!names.some(n => /paint|chemical/i.test(n)), `rack holds ${names.join(', ')}`);
  assert.ok(names.includes('Holiday decor') || names.some(n => /holiday/i.test(n)), 'safe categories still land');
  assert.ok(plan.safetyNotes.some(n => /Nothing heavy, sharp, or chemical goes on the overhead rack/.test(n)));
  // The same chip on a floor-standing rack is placed as before.
  const rack = normalizeAi(getDemoScenario('garage', null, NO_KIDS, null, 'utility'));
  applyCategoryEdits(rack, ['Paint & chemicals'], { archetype: 'garage-rack' });
  assert.ok(rack.map.some(m => m.items.some(i => /paint|chemical/i.test(i.name))));
});

/* QA pass 2026-12-11 (SC-PAN-B1): the Lower shelf listed "Kid snacks" and
   "Kids' snacks" side by side, the scenario's item and the ticked chip. */
test('a possessive chip matches the item it names instead of adding a second one', () => {
  const kids = { kids: { present: 'yes', ages: ['toddler'] }, pets: { present: null, types: [] }, mobility: [], notes: '' };
  const plan = getDemoScenario('pantry', null, kids, null, 'cabinet');
  plan.map.forEach(m => { m.items = (m.items || []).map(i => (typeof i === 'string' ? { name: i, flags: [] } : i)); });
  applyCategoryEdits(plan, ['Snacks', "Kids' snacks"]);
  const kid = plan.map.flatMap(m => m.items.map(i => i.name)).filter(n => /kid/i.test(n) && /snack/i.test(n));
  assert.equal(kid.length, 1, `kid snack items: ${kid.join(', ')}`);
});
