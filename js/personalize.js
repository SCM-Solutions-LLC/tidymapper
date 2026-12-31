/* Deterministic personalization: every wizard answer must leave a visible,
   attributable trace in the plan, or the plan reads as a template.

   applyAnswers() runs on the RAW plan shape (what demo-scenarios build and
   what the AI returns: steps {task,time,why}, map rows {level,zone,items,…},
   productNeeds) BEFORE normalizeAi, and only on demo / fallback plans: the
   path that used to ignore everything except space, goal, and household.

   It does NOT run on the AI path, and nothing server-side stands in for it.
   This header used to say the model "already honors these answers under the
   server-side invariants". It does not: the edge function enforces the plan's
   shape and its safety rules and checks none of the categories, goals or
   styles the wizard sends, so an answer the model skipped was skipped with
   nobody noticing. The next PR teaches the prompt to read them. What the AI
   path gets from this file is the two passes that run on BOTH paths:
   citeGoals(), on the raw plan the model returned, and applyCategoryEdits(),
   on the normalized one.

   applyCategoryEdits() runs on the NORMALIZED plan whenever the user edits
   the category list on the review screen (both paths: those edits happen
   after analysis). User edits are authoritative: an unticked category
   disappears from every zone, every step and every product; an added one
   gets a home in exactly one zone. includeSpotted() is the way back in for
   something the edit removed, or the model saw and the user never ticked.

   Rules of the layer:
   - Additive steps always cite the user's answer verbatim in `why`.
   - Personalized and safety steps are protected; effort trimming removes
     template filler first and never below the protected set.
   - One trigger per behavior: if two answers ask for the same step (e.g.
     rental=yes and "No drilling"), it's added once, citing the first. */

import { goalIdFor, prefsForStyles, fmtIn } from './wizard-data.js';
import { mentionsMissingSurface, contentRuleFor } from './setupStructure.js';
import { resetWizardAnswers } from './state.js';
import { SPOTTED_MAX } from './plan.js';
import { hazardFlagsFor, heavyByName, isMedicine } from '../supabase/functions/_shared/hazards.js';
import { lowerRowFor } from './keepLow.js';
import { categoryHeldBy } from '../supabase/functions/_shared/scanSchema.js';

export { hazardFlagsFor };

/* The effort the wizard starts on, read from the answer defaults in
   js/state.js (ANSWER_DEFAULTS) rather than retyped here: applyEffort's
   untouched rule has to recognise the preselection, and a second copy of the
   label would drift the day the wizard's default moved. state.js imports
   nothing and runs nothing at load, so this costs no cycle and no DOM. The
   cast is only because the resetter's parameter is typed as the app state. */
const WIZARD_DEFAULT_EFFORT = resetWizardAnswers(/** @type {any} */ ({})).effort;

/* The server validates a RANGE where the client aims at a point
   (supabase/functions/_shared/planSchema.js). Kept here so sizing can tell
   "shorter than we aimed for" from "shorter than is allowed", and pinned equal
   to the server's copy by a test — two hand-maintained copies of one contract
   is the next bug. */
export const EFFORT_STEP_RANGES = {
  'Quick refresh': [3, 6],
  'Weekend reset': [7, 10],
  'Full overhaul': [9, 14],
  'Quick 30-minute reset': [3, 6],
  '1-hour cleanup': [5, 8],
  'Weekend project': [7, 10],
  'Full reorganization': [9, 14],
};

export const EFFORT_STEPS = {
  // design-contract effort labels (the wizard's three options)
  'Quick refresh': 6,
  'Weekend reset': 10,
  'Full overhaul': 13,
  // legacy labels kept so saved drafts and older plans stay personalized
  'Quick 30-minute reset': 6,
  '1-hour cleanup': 8,
  'Weekend project': 10,
  'Full reorganization': 13,
};

const SAFETY_RE = /kid|child|heavy|chemical|sharp|latch|medicine|safety/i;
const FILLER_RE = /photo|wipe|dust|label/i; // trimmed first when effort is low

/* Steps come in two shapes. applyAnswers runs on RAW plans ({task,time,why},
   what the scenarios and the AI emit); applyRevision runs on the NORMALIZED
   plan ({t,m,w}, what state.ai holds after normalizeAi — the Adjust screen
   has nothing else). Every helper reads both spellings and writes new steps
   in the plan's own shape; assuming raw here is how three Adjust options once
   appended a step card that rendered as "undefined / undefined". */
const stepTask = st => (st && (st.task ?? st.t)) || '';
const stepWhy = st => (st && (st.why ?? st.w)) || '';
const stepText = st => stepTask(st) + ' ' + stepWhy(st);
const isNormalized = plan => Array.isArray(plan.steps) && plan.steps.length
  ? ('t' in plan.steps[0]) : Array.isArray(plan.cats);

function hasStep(plan, re) {
  return plan.steps.some(st => re.test(stepText(st)));
}

function addStep(plan, step) {
  const s = { time: '5–10 min', ...step };
  plan.steps.push(isNormalized(plan)
    ? { t: s.task, m: s.time, w: s.why || '', _p: true }
    : { ...s, _p: true }); // _p = personalized, protected
}

/* The core promise: the user's answer is VISIBLE in the plan. If a matching
   step already exists in the scenario, cite the answer on it (and protect it
   from effort trimming); only add a new step when nothing covers the need. */
/* "Visible" was doing a lot of work in that sentence. The citation went into
   the step's `why`, and `why` renders inside a disclosure that starts closed
   (js/screens/results.js — the "Why?" button, aria-expanded="false"). Nearly
   every scenario already ships a label step, so the commonest answer in the
   wizard landed in a panel nobody opened: the plan changed and said so where it
   could not be read.
   `cite` carries the same sentence on the step's face. It survives normalizeAi
   (js/plan.js) so the report can render it, and the report hides it on a shared
   plan, because "you asked for this" is false told to a visitor. */
/* The citation is a whole sentence — the answer plus why it matters — and the
   reasoning belongs in the `why` where the rest of the reasoning lives. On the
   step's face it is a label, so it keeps the lead clause only: "You asked for
   labels and categories", not that sentence plus a clause about households.
   The break is the first sentence end, or a spaced dash for a cite written
   before the copy stopped using them (a saved plan can still carry one). A
   colon that opens a quotation is not a break: "You told us: “Can't find
   anything”." keeps the goal, which is the whole point of the face; it used
   to come out as a bare "You told us". */
const citeFace = (cite) => String(cite || '').split(/\s+[—–-]\s+|(?<=[.!?])\s+|(?<=:)\s+(?![“"])/)[0].trim().replace(/[.,:]$/, '');

/* Does this step INSTRUCT the thing, or merely mention it?

   Two ways a passing mention used to count as fulfilment, both of which pinned
   a style answer onto a step that does something else:

   - Matching stepText (task + why) meant a step could qualify on its rationale
     alone, so "Box seasonal items — labels help you find them later" answered
     "Labeled shelves & bins". The same read-the-why mistake as the effort
     layer's skip test.
   - A past participle before a noun describes a container being used, not an
     action being taken: "Box holiday decorations into labeled bins" was
     credited as the garage's "Big readable labels" answer, so a user who asked
     for labels findable from the doorway got a holiday-decorations step with
     their answer stapled to it and no labelling step at all.

   Only the task is read, and an adjectival participle does not count. A step
   that genuinely labels — "Label every shelf edge", "Bin the backstock and
   label the bins" — still matches, so this narrows what counts without
   inventing duplicate steps where a real one exists. */
const ADJECTIVAL = /\b\w+ed\s+(?:\w+\s+)?(?:bins?|containers?|boxes|totes?|jars?|baskets?|sections?|drawers?|shelves|shelf)\b/gi;

/* The archetype in force while applyAnswers runs. A citation is only worth
   attaching to a step that will still be there: the garage projection adds
   "Hang hand tools on the pegboard", /hang/ matched it, and then the surface
   scrub deleted it — a garage rack has no pegboard — so the answer that cited
   it disappeared silently. Module-scoped because the handler map's signature is
   (plan) and threading a second argument through fourteen call sites to say one
   thing is worse than saying it once here; applyAnswers is synchronous and
   clears it on the way out. */
let activeArchetype = null;
let activeSetup = null;

/* The card labels in force, for the same reason and by the same mechanism.
   Five spaces bridge to "Use baskets / hidden storage", but the user did not
   pick a bridge — they picked "Trays & caddies", or "Woven baskets", and being
   told to "corral things into baskets" when you asked for caddies is the plan
   answering someone else's question. Same defect the pet nouns had. */
let activeStyles = [];

/* A step that exists because something is dangerous, not because of how anyone
   likes their things kept. */
const HAZARD_STEP = /chemical|solvent|paint|medicine|bleach|hazard|sharp/i;

/** @type {[RegExp, string][]} */
const NOUN_ECHO = [
  [/trays? & caddies|caddies/i, 'trays and caddies'],
  [/woven baskets/i, 'woven baskets'],
  [/clear latching totes/i, 'latching totes'],
  [/clear acrylic/i, 'clear acrylic containers'],
];

/* Rewrites a generated step so it names the thing the user named. Only the
   container noun moves; the instruction is unchanged. */
function echoNoun(text, generic) {
  for (const [re, noun] of NOUN_ECHO) {
    if (activeStyles.some(s => re.test(s))) {
      return String(text).replace(generic, noun);
    }
  }
  return text;
}

function instructs(st, re) {
  const task = stepTask(st);
  if (!re.test(task)) return false;
  // Never cite a step the scrub is about to remove.
  if (activeArchetype && mentionsMissingSurface(task, activeArchetype, activeSetup)) return false;
  // Re-test with adjectival phrases removed: if the only match lived inside
  // one, the step was describing its props rather than instructing the work.
  return re.test(task.replace(ADJECTIVAL, ' '));
}

/* `avoid` excludes steps that exist for another reason entirely. A styling
   answer must not be pinned to a safety step: "Put all chemicals in one caddy,
   up high" contains the word the container prefs match on, and citing it told a
   user who asked for trays and caddies that their answer was served by the
   chemical-storage rule. The heavy-items handler deliberately has no `avoid` —
   that pref IS the safety instruction, so citing it is correct. */
function ensureCitedStep(plan, re, step, cite, opts = {}) {
  const ok = (st) => instructs(st, re) && !(opts.avoid && opts.avoid.test(stepTask(st)));
  const existing = plan.steps.find(ok);
  if (existing) {
    const key = 't' in existing ? 'w' : 'why';
    if (!stepWhy(existing).includes(cite)) existing[key] = (stepWhy(existing) + ' ' + cite).trim();
    existing._p = true;
    existing.cite = citeFace(cite);
    return existing;
  }
  addStep(plan, { ...step, why: ((step.why || '') + ' ' + cite).trim() });
  const added = plan.steps[plan.steps.length - 1];
  added.cite = citeFace(cite);
  return added;
}

function isProtected(st) {
  return !!st._p || SAFETY_RE.test(stepText(st));
}

/* The kid-safe zone is "low but not hazardous". Position alone (map[len-2])
   put the badge on the bathroom's latched chemicals caddy; skipping every
   flagged row entirely picked the pantry's narrow door rack. So: keep the
   original low-zone preference, then walk upward past anything already
   carrying a flag of its own.

   And past anything holding a hazard, flagged or not, which is the half that
   was missing. "Carries a flag" was standing in for "is dangerous", and it is
   not the same test: the garage's floor level holds garden tools and says
   nothing about them, so it was the lowest UNFLAGGED row and won the badge —
   "Lower zones stay kid-accessible and free of hazards", printed over the
   garden tools. The items say what is in there; read those. */
const HAZARDOUS_ITEM_FLAGS = ['chemical', 'sharp'];
const holdsHazard = (row) => (row && row.items || [])
  .some(it => it && (it.flags || []).some(f => HAZARDOUS_ITEM_FLAGS.includes(f)));

export function lowestUnflaggedZone(map) {
  const rows = Array.isArray(map) ? map : [];
  const order = [];
  if (rows.length >= 2) order.push(rows.length - 2);
  if (rows.length >= 1) order.push(rows.length - 1);
  for (let i = rows.length - 3; i >= 0; i--) order.push(i);
  for (const i of order) {
    const m = rows[i];
    if (m && (!m.safety || !m.safety.flag) && !holdsHazard(m)) return m;
  }
  return null;
}

function dropNeeds(plan, keepFn) {
  plan.productNeeds = (plan.productNeeds || []).filter(keepFn);
}

function raisePriority(plan, types) {
  (plan.productNeeds || []).forEach(p => { if (types.includes(p.type)) p.priority = 'high'; });
}

/* ---------- individual answer handlers ---------- */

function applyBudget(plan, answers) {
  const budget = answers.budget;
  const ownOnly = (answers.prefs || []).includes('Use only what I already own');
  if (budget === '$0' || ownOnly) {
    plan.productNeeds = [];
    plan.cost = '$0';
    const cite = ownOnly ? 'You told us to use only what you already own.' : 'You set a $0 budget.';
    plan.dontBuy = ((plan.dontBuy || '') + ' ' + cite + ' Every step below works with what is already in the space.').trim();
    if (!hasStep(plan, /shop your (own )?home|repurpose/i)) {
      addStep(plan, {
        task: 'Shop your own home for containers: shoe boxes, jars, trays, and baskets you already have',
        why: cite + ' Repurposed containers do the same job as bought ones.',
      });
    }
    return;
  }
  if (budget === 'Under $50') {
    dropNeeds(plan, p => p.priority === 'high');
    plan.productNeeds = plan.productNeeds.slice(0, 3);
  } else if (budget === 'Under $100') {
    plan.productNeeds = (plan.productNeeds || []).slice(0, 6);
  }
}

// Each pref maps to a concrete, cited change. Order matters only for text.
/* Exported so a control that claims to set a preference can be checked against
   the list of preferences that actually do something. "No drilling or permanent
   installation" was handled here for as long as the handler has existed, with
   nothing in the wizard able to reach it. */
export const PREF_HANDLER_KEYS = [];

const PREF_HANDLERS = {
  'Keep frequent items easy to reach': (plan) => {
    const eye = plan.map.find(m => m.eye);
    if (eye) eye.why += ' You asked to keep frequent items easy to reach. This zone is at eye level for exactly that.';
    ensureCitedStep(plan, /eye level|easy to reach/i,
      { task: 'Move your most-used items to the eye-level zone' },
      'You asked to keep frequent items easy to reach.');
  },
  'Hide visual clutter': (plan) => {
    raisePriority(plan, ['basket']);
    ensureCitedStep(plan, /opaque|hidden|out of sight/i,
      { task: 'Move visual clutter into opaque bins or baskets so shelf lines stay calm' },
      'You asked to hide visual clutter.');
  },
  'Kid-friendly access': (plan) => {
    // Cite the zone that IS kid-safe; otherwise promote a low zone that
    // carries no flag of its own. Never touch a keep-high / lock-or-latch
    // row: welding "you asked for kid-friendly access" onto the latched
    // chemicals zone inverts the one warning that matters.
    const existing = plan.map.find(m => m.safety && m.safety.flag === 'kid-safe');
    if (existing) {
      if (!(existing.safety.why || '').includes('kid-friendly access')) {
        existing.safety.why = ((existing.safety.why || '') + ' You asked for kid-friendly access.').trim();
      }
      return;
    }
    const low = lowestUnflaggedZone(plan.map);
    if (low) low.safety = { flag: 'kid-safe', why: 'You asked for kid-friendly access. This lower zone stays reachable and hazard-free.' };
  },
  'No drilling or permanent installation': (plan) => {
    /* The filter used to look for the word "drill". It missed every phrasing a
       plan actually uses: "Hang hand tools on the pegboard", "Hang hooks on the
       wall beside it", and a don't-buy note recommending wall-mounted hooks as
       safer. Someone whose lease forbids holes was handed a whole zone they
       cannot build, so the pattern covers the act rather than the verb. */
    /* Anchored on making a hole, not on nouns. "screw" alone deleted "Sort
       screws and fasteners into compartments" — the user's screws are a thing
       to organize, not an installation. A pegboard the bench already came with
       is likewise fine to use; what this rules out is putting a new one up. */
    const FIXED = /\bdrill|\bmount(?:ed|ing)?\b|screwed (?:in|into|to)|install(?:ing)? (?:hardware|a pegboard|a rack|a rail)|\bhang(?:ing)? (?:hooks?|rails?|racks?|a rack|shelves)\b|wall[- ]mounted|\banchors?\b|adhesive strip|command strip|\bbrackets?\b/i;
    plan.steps = plan.steps.filter(st => !FIXED.test(stepTask(st)));
    dropNeeds(plan, p => !['door-rack', 'hook-rack'].includes(p.type));
    plan.opportunities = (plan.opportunities || []).filter(o => !FIXED.test(String(o || '')));
    if (FIXED.test(String(plan.dontBuy || ''))) plan.dontBuy = '';
    plan.opportunities.push('Everything in this plan is freestanding. You asked for no drilling or permanent installation.');
  },
  'Minimal look': (plan) => {
    plan.map.forEach(m => {
      if (m.items && m.items.length > 2) m.items = m.items.slice(0, 2);
    });
    // Style + Adjust can both route here; the sentence must not stack.
    const cite = ' You asked for a minimal look, so each zone keeps fewer visible categories.';
    if (!plan.summary.includes(cite)) plan.summary += cite;
  },
  'Labels and categories': (plan) => {
    raisePriority(plan, ['label-set']);
    ensureCitedStep(plan, /label/i,
      { task: 'Label every zone and container' },
      'You asked for labels and categories. Labels are what make the system stick for the whole household.');
  },
  'Wall-mounted storage': (plan) => {
    raisePriority(plan, ['hook-rack', 'door-rack']);
    ensureCitedStep(plan, /hook|wall|rack|hang/i,
      { task: 'Hang what you can on hooks and wall racks, so the floor stays a walkway' },
      'You asked to get everything on the wall.');
  },
  'Maximize vertical space': (plan) => {
    raisePriority(plan, ['shelf-riser', 'can-riser']);
    ensureCitedStep(plan, /riser|vertical|stack/i,
      { task: 'Add risers or stacking to reclaim the empty air above each shelf' },
      'You asked to maximize vertical space.');
  },
  'Make heavy items safer': (plan) => {
    ensureCitedStep(plan, /heavy/i,
      { task: 'Move heavy items to the lowest shelf' },
      'You asked to make heavy items safer. Low placement means nothing heavy can fall from height.');
  },
  'Use clear containers': (plan) => {
    raisePriority(plan, ['clear-bin', 'airtight-container']);
    ensureCitedStep(plan, /\bclear (?:bins?|containers?)\b|\bdecant\b|\btotes?\b/i,
      { task: echoNoun('Decant loose items into clear containers so contents are visible at a glance', /clear containers/) },
      'You asked for clear containers.', { avoid: HAZARD_STEP });
  },
  'Use baskets / hidden storage': (plan) => {
    raisePriority(plan, ['basket']);
    /* Word-bounded: /tray/ matched "strays" and pinned this answer to a
       lid-matching step, and an unbounded /caddy/ took over the bathroom's
       "Put all chemicals in one caddy, up high" — a safety step, co-opted to
       answer a styling question. */
    ensureCitedStep(plan, /\b(?:baskets?|trays?|caddy|caddies)\b/i,
      /* "one category each" rather than "one category per basket": the noun is
         substituted, and repeating it produced "one category per trays and
         caddies". Saying it once keeps the sentence grammatical whatever the
         user called their container. */
      { task: echoNoun('Corral small loose items into baskets, one category each', /baskets/) },
      'You asked for baskets and hidden storage.', { avoid: HAZARD_STEP });
  },
  'Easy to maintain': (plan) => {
    // deliberately narrow: a "group by weekly use" step is NOT a maintenance step
    ensureCitedStep(plan, /weekly reset|maintain|5-minute/i,
      { task: 'Set a 5-minute weekly reset: return strays to their zones', time: '5 min / week' },
      'You asked for a system that is easy to maintain. A tiny weekly reset keeps the plan alive.');
  },
  /* The five below back the style cards that used to resolve to nothing. Each
     follows the rule of the layer: if the space's own checklist already does
     this, cite the answer on that step rather than adding a second one. */
  'Use dividers': (plan) => {
    raisePriority(plan, ['drawer-organizer']);
    ensureCitedStep(plan, /divider|one type per compartment|its own slot/i,
      { task: 'Add dividers so each category keeps its own slot and stacks stay upright' },
      'You asked for dividers. A divided space holds its shape without anyone maintaining it.');
  },
  'Matching hangers': (plan) => {
    ensureCitedStep(plan, /hanger/i,
      { task: 'Switch the whole rail to one hanger style, and recycle the rest' },
      'You asked for matching hangers. One hanger depth is what makes a rail read as a single line.');
  },
  'File-fold clothes': (plan) => {
    ensureCitedStep(plan, /file[- ]?fold/i,
      { task: 'File-fold so every item stands upright and shows its edge' },
      'You asked for file-folded drawers. Filed upright, nothing gets pulled from under a stack.');
  },
  'Outline tools on a pegboard': (plan) => {
    raisePriority(plan, ['hook-rack']);
    /* Worded for the idea rather than the fixture. "Outline each tool on the
       pegboard" was true on a workbench and false on a rolling tool chest,
       which has no wall behind it — and the surface scrub then deleted the
       step, so choosing this style did nothing at all on that setup. A marked
       spot per tool is what a shadow board actually is, and it is as real in a
       drawer with cut foam as it is on a wall. */
    ensureCitedStep(plan, /pegboard|shadow.?board|marked spot/i,
      { task: 'Give every tool one marked spot, so an empty outline shows what has not come back' },
      'You asked for a shadow board. The marked spot is what makes a missing tool obvious.');
  },
  'One category per drawer': (plan) => {
    ensureCitedStep(plan, /one (?:category|type) per drawer|a drawer per/i,
      { task: 'Give each category its own drawer, and name the front so none of them get shared' },
      'You asked for one category per drawer.');
  },
  'Open to buying storage': (plan) => {
    plan.opportunities = plan.opportunities || [];
    plan.opportunities.push('You are open to buying storage. The shopping list below is sized to your space’s measurements.');
  },
  // 'Use only what I already own' is handled in applyBudget (it zeroes purchases)
  'Use only what I already own': () => {},
};
PREF_HANDLER_KEYS.push(...Object.keys(PREF_HANDLERS));

/* The "Adjust this plan" options on the results screen. Five of them —
   minimal, kid, capacity, hide, labels — used to fall through applyCustomize
   to a re-render of the identical step list while still announcing "Plan
   revised" and a specific change, so the checklist came back byte-for-byte
   the same. Each one already had a preference handler above doing exactly
   what its copy promises, so they route there instead of describing work
   nobody did.

   Applying twice is recorded and refused: ensureCitedStep is idempotent, but
   'Minimal look' appends to the summary, so a second pass would just repeat
   itself. */
export const REVISIONS = {
  minimal:  'Minimal look',
  kid:      'Kid-friendly access',
  capacity: 'Maximize vertical space',
  hide:     'Hide visual clutter',
  labels:   'Labels and categories',
};

/* A revision the user clicked must be visible ON THE REPORT, not only in the
   "Plan revised" banner. Some handlers' whole effect otherwise lands behind
   a collapsed "Why?" disclosure or on the hidden upgrades list (citing an
   existing label step, raising a product's priority) — an invisible change
   under a "Plan revised" toast reads as the button doing nothing. */
const REVISION_NOTES = {
  minimal:  'Each zone keeps fewer visible categories. You asked for a more minimal look.',
  kid:      'A kid-reachable, hazard-free zone is called out on the shelf map. You asked for a more kid-friendly setup.',
  capacity: 'Risers and stacking reclaim the vertical space. You asked to maximize capacity.',
  hide:     'Loose items move into opaque bins and baskets. You asked to hide more clutter.',
  labels:   'Every zone and container gets a label. You asked for more labels.',
};

export function applyRevision(plan, id) {
  const pref = REVISIONS[id];
  const handler = pref && PREF_HANDLERS[pref];
  if (!plan || !handler) return false;
  plan.revisions = Array.isArray(plan.revisions) ? plan.revisions : [];
  if (plan.revisions.includes(id)) return false;
  handler(plan);
  plan.opportunities = plan.opportunities || [];
  if (!plan.opportunities.includes(REVISION_NOTES[id])) plan.opportunities.push(REVISION_NOTES[id]);
  plan.revisions.push(id);
  return true;
}

/* ---------- goals ----------
   The wizard asks "What bugs you most?" and takes as many answers as the
   user wants. Only the FIRST was ever read, and it was read through
   goalIdFor(), which collapses 30 of the 57 options to 'unsure' — a branch
   that does nothing. So a third of a whole step, including every answer for
   the bathroom but one, changed the plan in no way at all.

   These match the answer's own words rather than an id, so a new option in
   SPACE_CFG is covered by whichever rule fits it, and every selected goal
   gets its own cited step instead of only the first.

   Each rule carries three things beyond its advice:
   - `dedupe`, a regex describing the BEHAVIOR, so an existing scenario step
     that already does this is found and cited instead of a near-duplicate
     being appended. Matching the advice's own first words instead — which is
     what this did — never found the scenario's phrasing of the same idea, so
     a dresser plan carried both "File-fold tops so they stand upright" and
     "File-fold so every item stands upright and shows its edge".
   - `noBuy`, the version that works with what is already in the space. A $0
     plan promises "every step below works with what is already in the
     space", so any advice naming a bin, a band or a label needs one.
   - `noOpaque`, for the one piece of advice that contradicts a style the
     wizard also offers: "Use clear containers" and "put it behind an opaque
     front" cannot both be followed. */
const GOAL_ADVICE = [
  { match: /expired|hides in back/i, dedupe: /pull everything forward|oldest at the front/i,
    task: 'Pull everything forward and put the oldest at the front, newest behind',
    why: 'Date-order beats depth-order: what is oldest is what you reach first, so nothing expires unseen.' },
  /* The fridge's three. Each dedupes against the fridge plan's own step for
     the same fix, so the answer is cited there rather than said twice. */
  { match: /leftovers get forgotten/i, dedupe: /eat (?:me )?first/i,
    task: 'Give leftovers one “eat first” bin at eye level, and check it before you cook',
    noBuy: 'Clear one spot at eye level for leftovers only, and check it before you cook',
    why: 'Leftovers are forgotten because they slide behind taller things. One spot in plain sight is the whole fix.' },
  { match: /produce goes bad/i, dedupe: /crisper/i,
    task: 'Set one crisper to high humidity for greens and the other to low for fruit',
    why: 'Greens wilt in dry air and fruit rots in damp air. The two settings roughly double how long both last.' },
  { match: /mystery pile/i, dedupe: /freezer bags upright/i,
    task: 'File freezer bags upright like folders and write the date on each one before it goes in',
    why: 'A flat stack hides everything under the top bag. Filed upright and dated, the oldest is the one you see first.' },
  { match: /restock/i, dedupe: /restock/i,
    task: 'Write the restock level on the shelf edge: the count that means "buy more"',
    why: 'A number on the shelf turns restocking into a glance instead of a memory test.' },
  { match: /hard to keep tidy/i, dedupe: /weekly reset|five-minute/i,
    task: 'Set a five-minute weekly reset and put it in the calendar',
    why: 'Every system drifts. A short scheduled reset is what separates the ones that last from the ones that do not.' },
  { match: /counter|bench is buried|pile up on a chair|floor is a pile/i, dedupe: /named home|landing spot/i,
    task: 'Give the overflow a named home, and clear it as the last step every day',
    why: 'Things pile up in the open because they have nowhere assigned. A named landing spot is what stops the pile re-forming.' },
  { match: /lids|sets get separated/i, dedupe: /as one unit|lid on its base|inside their own pillowcase/i,
    task: 'Store each set as one unit: lid on its base, sheets inside their own pillowcase',
    why: 'A set stored as one piece cannot come apart, which is what makes the hunt disappear.' },
  { match: /junk drawer/i, dedupe: /catch-all/i,
    task: 'Empty the catch-all completely and give each thing in it a real home elsewhere',
    why: 'A catch-all stays a catch-all while it exists. The fix is to stop it being the default destination.' },
  { match: /jam|overflow/i, dedupe: /take out enough|closes with a finger/i,
    task: 'Take out enough that the drawer closes with a finger of space to spare',
    why: 'Jamming is a volume problem, not a layout one. Nothing organizes its way out of being too full.' },
  { match: /outfits take forever/i, dedupe: /group by when you wear|by occasion/i,
    task: 'Group by when you wear it (work, weekend, formal), not by garment type',
    why: 'You choose clothes by occasion, so grouping by occasion means the decision is made by walking to one section.' },
  { match: /folding never lasts/i, dedupe: /file[- ]?fold/i,
    task: 'File-fold so every item stands upright and shows its edge',
    why: 'A stack hides everything below the top. Filed upright, nothing gets pulled out of the middle.' },
  { match: /multiplying/i, dedupe: /duplicate/i,
    task: 'Gather every duplicate into one place and keep only the open one plus a single backup',
    why: 'Duplicates multiply because backstock is invisible. Once it is in one place, the count is obvious.' },
  { match: /under-sink is a jumble/i, dedupe: /around the plumbing|either side of the trap/i,
    task: 'Work around the plumbing: two shallow zones either side of the trap, nothing behind it',
    why: 'The pipe is the constraint. Zoning around it beats stacking against it.' },
  { match: /avalanche/i, dedupe: /shelf divider|front-to-back/i,
    task: 'Add shelf dividers so each stack is held upright and can be pulled without the rest following',
    noBuy: 'Split each stack in two and turn the halves front-to-back, so pulling one does not topple the rest',
    why: 'An avalanche means the stacks are leaning on each other. Dividers make each one independent.' },
  // the garage already boxes its holiday decorations; that is this behavior
  { match: /seasonal stuff gets buried/i, dedupe: /each season in its own|holiday decorations into|seasonal items and lift/i,
    task: 'Put each season in its own labeled bin and rotate the current one to the front',
    noBuy: 'Put each season in its own box or bag you already have, and rotate the current one to the front',
    why: 'Seasonal storage only works if swapping takes one motion twice a year.' },
  { match: /small parts/i, dedupe: /small parts into/i,
    task: 'Sort small parts into a compartment box, one type per compartment, and label the lid',
    noBuy: 'Sort small parts into jars or cut-down boxes, one type each, and mark the lids',
    why: 'Loose small parts cost more time to search than they cost to replace. Compartments end that.' },
  { match: /cords tangle/i, dedupe: /coil (?:each cable|cords)/i,
    task: 'Coil each cable, band it, and label what it belongs to',
    noBuy: 'Coil each cable, tie it with its own plug lead, and write what it belongs to on a tape flag',
    why: 'A coiled, labeled cable takes a quarter of the space and never needs identifying twice.' },
  /* The four goals that DO map to an id already move the summary, the
     opportunities and the product priorities — but through applyGoal, which
     never quotes the user. These give them the verbatim citation every other
     answer in this layer carries. */
  /* Any labelling step counts: nearly every space's own checklist already
     labels something ("Label each drawer by category", "Label every shelf
     edge"), and a second, more general label step next to it was the most
     common duplicate this layer produced. */
  { match: /can't find|cannot find/i, dedupe: /\blabell?(?:s|ed|ing)?\b/i,
    task: 'Label the front edge of every zone so the whole household can find things without asking',
    noBuy: 'Write each zone on a strip of tape along the front edge, so the whole household can find things without asking',
    why: 'Searching is what a labeled zone removes; the label is read from the doorway, not the shelf.' },
  { match: /running out of room|no room for the car/i, dedupe: /\briser\b/i,
    task: 'Measure the empty air above each level and add a riser or a stacking bin to claim it',
    noBuy: 'Measure the empty air above each level and reuse a sturdy box as a riser to claim it',
    why: 'Most spaces are short on usable levels, not on volume. The gap above each shelf is the room you already own.' },
  { match: /kids can't reach/i, dedupe: /reach standing flat|zone they can reach/i,
    task: 'Move the things they get for themselves down to the zone they can reach standing flat',
    why: 'Independence is a height question: what a child can reach unaided is what they will put back.' },
  { match: /looks cluttered/i, dedupe: /opaque front|onto one level and keep/i,
    task: 'Put the visually noisy things behind one opaque front, and keep the open levels sparse',
    noBuy: 'Group the visually noisy things onto one level and keep the others sparse',
    noOpaque: 'Group the visually noisy things onto one level and keep the others sparse',
    why: 'A calm space is mostly about how many different things are visible at once, not how much is stored.' },
];

function applyGoals(plan, answers) {
  const goals = (answers.goals || []).filter(g => typeof g === 'string' && g.trim());
  if (!goals.length) return;
  /* Goal steps are personalized, so effort trimming protects them — which
     means an unbounded number of them evicts the whole space-specific
     checklist. A closet with all seven goals on "Quick refresh" came out as
     seven pieces of generic advice and nothing about closets. So they are
     capped at a third of the plan.

     The cap only counts answers that produce a NEW step. Attaching a
     citation to a step the plan already has costs the checklist nothing, and
     counting those spent the whole budget on one step: a garage plan given
     "Always running out of room" and "No room for the car" — one rule, one
     step, two citations — had no room left for a third answer. */
  const cap = Math.max(1, Math.floor((EFFORT_STEPS[answers.effort] || 10) / 3));
  const ownOnly = answers.budget === '$0' || (answers.prefs || []).includes('Use only what I already own');
  const clearWanted = (answers.prefs || []).includes('Use clear containers');
  /* When the cap does bite it should fall on the answer that has another way
     into the plan. Exactly one answer has one: the wizard sends goals[0]
     through goalIdFor to state.goal, and applyGoal moves the summary, the
     opportunities and the product priorities from it. Every other answer has
     its step and nothing else — so goals[0] goes last when it maps to an id
     applyGoal understands. Click order alone dropped the answers with no
     other route, which is the opposite of what the cap is for. */
  const queue = goals
    .map((goal, i) => ({ goal, i, spare: i === 0 && goalIdFor(goal) !== 'unsure' }))
    .sort((a, b) => (a.spare - b.spare) || (a.i - b.i));
  let added = 0;
  const unplanned = [];
  for (const { goal } of queue) {
    const rule = GOAL_ADVICE.find(r => r.match.test(goal));
    if (!rule) continue;
    const task = (ownOnly && rule.noBuy) || (clearWanted && rule.noOpaque) || rule.task;
    const fresh = !plan.steps.some(st => rule.dedupe.test(stepText(st)));
    if (fresh && added >= cap) { unplanned.push(goal); continue; }
    // The user's own words, verbatim — the rule of this layer.
    ensureCitedStep(plan, rule.dedupe, { task, why: rule.why }, `You told us: “${goal}”.`);
    if (fresh) added++;
  }
  /* Saying nothing was the real bug: a pantry on "Quick refresh" quietly
     dropped five of seven answers, and the plan read as though it had acted
     on all of them. Name what was left out, and what would take it in. */
  if (unplanned.length) {
    const quoted = unplanned.map(g => `“${g}”`);
    const list = quoted.length > 1
      ? quoted.slice(0, -1).join(', ') + ' and ' + quoted[quoted.length - 1]
      : quoted[0];
    plan.opportunities = plan.opportunities || [];
    plan.opportunities.push(
      `${list} ${unplanned.length > 1 ? 'are' : 'is'} not in this checklist: a `
      + `${String(answers.effort || 'short session').toLowerCase()} only fits so many changes. Choose a longer session to plan `
      + `${unplanned.length > 1 ? 'them' : 'it'} in.`);
  }
}

/* The free-text note is the one place someone can tell us something no
   question asked about, and offline it goes nowhere. Parsing a sentence into
   plan changes without a model works in a demo and fails on a real answer, so
   this does NOT pretend to have read it — claiming "we applied your note" when
   nothing did would be worse than silence. It says the true thing instead, in
   the same voice and the same place as the goals that did not fit and the
   styles that were already how the plan works. A fallback plan is exactly when
   this matters: the model never saw the note, and without this line the user
   has no way to know their sentence went nowhere. */
function applyNote(plan, answers) {
  const note = String((answers.household && answers.household.notes) || '').trim();
  if (!note) return;
  /* No guard for the AI path: applyAnswers is reached only through
     getDemoScenario, so everything here is already a demo or fallback plan. A
     check against `observed` would read like the AI path passes through this
     function, and it does not. */
  const short = note.length > 90 ? `${note.slice(0, 87)}…` : note;
  plan.opportunities = plan.opportunities || [];
  if (plan.opportunities.some(o => o.includes(short))) return;
  plan.opportunities.push(
    `You told us: “${short}”. This plan was built offline from your other answers, `
    + `so nothing here accounts for it yet. Worth a second look once you start.`);
}

/* A $0 plan promises "every step below works with what is already in the
   space", and then the space's own checklist said "Bin the backstock and
   label the bins", "Put all chemicals in one caddy" and "Stand baking sheets
   upright using vertical dividers" — 27 of the 33 setups named a container to
   buy while the plan said not to buy one. Swapping the goal advice was not
   enough; the scenario content needed the same treatment.

   Every replacement is a phrase that cannot match again after it is made, so
   the rules cannot cascade into each other whatever order they run in. */
/** @type {[RegExp, string][]} */
const OWN_ONLY_WORDS = [
  [/\bBin (?=[a-z])/g, 'Box up '],
  [/\bin a bin\b/gi, 'in a box you already have'],
  [/\bto bins\b/gi, 'to boxes you already have'],
  [/\bvertical dividers\b/gi, 'a box on its side as a divider'],
  [/\bshelf dividers\b/gi, 'a box turned on its side'],
  [/\bcadd(?:y|ies)\b/gi, 'tray or box'],
  [/\bbins\b/gi, 'boxes'],
  [/\bbin\b/gi, 'box'],
];

/* A line whose whole point is a product cannot be reworded into one that works
   with what is already there. "A can riser would make every can visible" is
   advice to buy a can riser; there is no $0 version of it, and the plan two
   inches above says every step works with what the space already has. */
const BUY_ONLY_LINE = /\b(?:riser|turntable|lazy susan|pull-out (?:tray|basket)|drawer organizer|door rack|stacking bins?|airtight containers?|label(?:-| )?(?:set|maker))\b/i;

function ownOnlyVocabulary(plan) {
  /* Zone names are places, not purchases, and the checklist references them
     by name — rewriting "Set up the Beach towels bin zone" would point the
     step at a zone the map does not have. */
  const zones = (plan.map || []).map(m => m.zone).filter(z => typeof z === 'string' && z.trim());
  const fix = (text) => {
    const t = String(text || '');
    if (!t || zones.some(z => t.includes(z))) return text;
    return OWN_ONLY_WORDS.reduce((acc, [re, to]) => acc.replace(re, to), t);
  };
  plan.steps = (plan.steps || []).map(s => ('t' in s ? { ...s, t: fix(s.t) } : { ...s, task: fix(s.task) }));
  /* The steps were the half anyone checked. The opportunities went on selling:
     a $0 pantry promised "every step below works with what is already in the
     space" and then recommended a can riser, a shelf riser and a turntable, in
     the section directly above the promise. Reword what can be reworded, and
     drop what is only an advertisement. */
  plan.opportunities = (plan.opportunities || [])
    .filter(o => !BUY_ONLY_LINE.test(String(o || '')))
    .map(fix);
}

/* Everything on the report a reader sees without opening anything: the summary,
   the two lists in the open Summary chapter, the step TASKS (not their whys),
   the shelf map, and the product tags. Deliberately excludes `why` — that is
   the whole point of the measurement. */
function visibleShape(plan) {
  return JSON.stringify([
    plan.summary,
    plan.opportunities || [],
    plan.problems || [],
    (plan.steps || []).map(stepTask),
    (plan.map || []).map(m => [m.zone, m.why, m.safety && m.safety.flag,
      m.safety && m.safety.why, (m.items || []).map(i => i.name)]),
    (plan.productNeeds || []).map(p => [p.type, p.priority]),
  ]);
}

/* The style step offers 36 cards and 26 of them funnel into 5 preferences, most
   of which a scenario already satisfies — so `ensureCitedStep` finds a matching
   step and does nothing but annotate it. The answer is honoured and invisible,
   which reads exactly like the answer being ignored.

   So measure it rather than guess: run each handler and see whether anything a
   reader can see actually moved. What did not gets one line, in the user's own
   words, in the same place and the same voice as the goals that did not fit
   (applyGoals below). One line for all of them, not one each — trading an
   invisible answer for a wall of text is not an improvement. */
function applyPrefs(plan, answers) {
  const silent = new Set();
  for (const pref of answers.prefs || []) {
    const h = PREF_HANDLERS[pref];
    if (!h) continue;
    const before = visibleShape(plan);
    h(plan);
    if (visibleShape(plan) === before) silent.add(pref);
  }
  if (!silent.size) return;

  /* Name the CARD they picked, not the preference it was bridged to: "Labeled
     everything" is what they clicked, and `Labels and categories` is our word
     for it. A style whose effect did show is left out of the sentence. */
  const styles = (answers.styles || []).filter(s => typeof s === 'string' && s.trim());
  const quiet = styles.filter(s => [...prefsForStyles([s])].some(p => silent.has(p)));
  if (!quiet.length) return;
  const quoted = quiet.map(s => `“${s}”`);
  const list = quoted.length > 1
    ? quoted.slice(0, -1).join(', ') + ' and ' + quoted[quoted.length - 1]
    : quoted[0];
  plan.opportunities = plan.opportunities || [];
  plan.opportunities.push(
    `${list} ${quiet.length > 1 ? 'are' : 'is'} already how this plan works: `
    + `the steps marked below are the ones that answer ${quiet.length > 1 ? 'them' : 'it'}.`);
}

function applyToggles(plan, answers) {
  const t = answers.toggles || {};
  const prefs = new Set(answers.prefs || []);
  // Each toggle reuses the matching pref behavior unless that pref already ran.
  if ((t.rental === 'yes' || t.drill === 'no') && !prefs.has('No drilling or permanent installation')) {
    PREF_HANDLERS['No drilling or permanent installation'](plan);
    plan.opportunities[plan.opportunities.length - 1] =
      t.rental === 'yes'
        ? 'Everything in this plan is freestanding. You said this is a rental, so nothing needs drilling.'
        : 'Everything in this plan is freestanding. You said drilling isn’t an option.';
  }
  if (t.heavy === 'yes' && !prefs.has('Make heavy items safer')) {
    ensureCitedStep(plan, /heavy/i,
      { task: 'Move heavy items to the lowest shelf' },
      'You said this space holds heavy items. Low placement keeps them safe to lift and impossible to drop from height.');
  }
  if (t.hidden === 'yes' && !prefs.has('Hide visual clutter')) {
    ensureCitedStep(plan, /opaque|hidden/i,
      { task: 'Give must-stay-hidden items a dedicated opaque bin' },
      'You said some items must stay hidden.');
  }
  if (t.daily === 'yes' && !prefs.has('Keep frequent items easy to reach')) {
    ensureCitedStep(plan, /eye level|easy to reach|daily/i,
      { task: 'Park daily-use items in the easiest-to-reach zone' },
      'You said some items are used daily. They earn the prime real estate.');
  }
  if (t.rarely === 'yes') {
    ensureCitedStep(plan, /rarely|top shelf.*(bulk|backup)|seasonal/i,
      { task: 'Move rarely used items to the highest or deepest zone' },
      'You said some items are rarely used. They shouldn’t occupy prime space.');
  }
  if (t.kids === 'yes' && !prefs.has('Kid-friendly access')) {
    PREF_HANDLERS['Kid-friendly access'](plan);
    // Re-word whichever zone the handler actually settled on, rather than
    // assuming it landed at a fixed index.
    const low = (plan.map || []).find(m => m.safety && m.safety.flag === 'kid-safe');
    if (low) {
      low.safety.why = 'You said kids will access this space. This lower zone stays reachable and hazard-free.';
    }
  }
}

/* What the levels of THIS plan actually are. The depth advice below used to
   say "your shelves" whatever the plan was built on, so a drawer tower and a
   hanging closet were both told how deep their shelves were. The number was
   right and the noun was invented, which is the harder kind of wrong to spot.
   Read from the map the plan actually has rather than from the setup id, so it
   stays true through every re-projection. */
const LEVEL_NOUNS = { drawer: ['drawer', 'drawers'], rod: ['rail', 'rails'], worktop: ['surface', 'surfaces'], floor: ['level', 'levels'], shelf: ['shelf', 'shelves'] };

function dominantSurface(plan) {
  const counts = new Map();
  for (const row of plan.map || []) {
    if (!row.surface) continue;
    counts.set(row.surface, (counts.get(row.surface) || 0) + 1);
  }
  let best = 'shelf', top = 0;
  for (const [surface, n] of counts) if (n > top) { top = n; best = surface; }
  return best;
}

function levelNoun(plan, plural) {
  const pair = LEVEL_NOUNS[dominantSurface(plan)] || LEVEL_NOUNS.shelf;
  return plural ? pair[1] : pair[0];
}

function applyDims(plan, answers) {
  const d = answers.dims;
  if (!d) return;
  /* Generated prose is written once and stored with the plan, so it is fixed in
     whichever system the author was reading — unlike the product cards and the
     3D panel, which format at render time and follow whoever opens the link.
     That seam is unavoidable for a sentence; what matters is that the person
     who generated the plan sees one system throughout their own plan. */
  const measure = (inches) => fmtIn(inches, answers.metric);
  plan.opportunities = plan.opportunities || [];
  /* Depth is only a reach problem where things sit BEHIND other things. On a
     hanging rail nothing is at the back, and "your rails are 18″ deep — a
     turntable stops things vanishing at the back" was advice for furniture the
     plan does not describe. */
  const deepMatters = ['shelf', 'drawer', 'floor'].includes(dominantSurface(plan));
  if (d.d_in && d.d_in >= 16 && deepMatters) {
    // If the scenario already recommends a turntable, cite the measurement on
    // it; otherwise surface the depth advice as an opportunity.
    const tt = (plan.productNeeds || []).find(p => p.type === 'turntable');
    // A purpose is a fragment with no full stop, so the citation needs one
    // ahead of it: "instead of digging Your shelves measure 18″ deep".
    if (tt) tt.purpose = `${tt.purpose.replace(/(?<![.!?])$/, '.')} Your ${levelNoun(plan, true)} measure ${measure(d.d_in)} deep, so items at the back are otherwise out of reach.`;
    else plan.opportunities.push(`Your ${levelNoun(plan, true)} are ${measure(d.d_in)} deep. A turntable or pull-out tray stops things from vanishing at the back.`);
  }
  if (d.w_in && d.w_in <= 24) {
    plan.opportunities.push(`At ${measure(d.w_in)} wide, this space works best with one category per ${levelNoun(plan, false)} instead of side-by-side zones.`);
  }
}

/* ---------- growth: where a deeper plan honestly comes from ----------

   The old growth branch appended `Set up the {zoneWord} zone ({level})`, one per
   zone, and skipped any zone whose first zone-word appeared anywhere in any
   step's task OR why. Two problems, and the second one is the reason it read as
   filler.

   The ceiling: `base + uncoveredZones`. A garage rack's own checklist already
   says "Separate chemicals…", "Box holiday decorations…", "Move heavy power
   tools…", which disqualified three of its five zones — so Full overhaul (13)
   and Weekend reset (10) both collapsed to 9, and the biggest commitment bought
   nothing. A two-deck overhead rack was capped at 6 whatever the user chose.

   The filler: the step restated the map row above it. "Set up the Frequently
   used tools zone (Eye level)" tells a reader nothing the shelf map did not.

   So: stop restating the map and start acting on it. Every row carries a
   category list, named items, and a rationale — the growth passes below use all
   three, and a rule may only fire when it can prove its sentence true of that
   row. A step that is true of any garage is not a plan. */

/* Does a step already DO this, judged on what it tells the user to do? Reading
   the `why` too — as `hasStep` does — meant a zone was disqualified by a
   passing mention in a sentence about something else, including by the
   citations this layer adds. */
function taskCovers(plan, re) {
  return (plan.steps || []).some(st => re.test(stepTask(st)));
}

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const zoneParts = (m) => String(m.zone || '').split(/\s*·\s*|,/).map(s => s.trim()).filter(Boolean);
const itemNames = (m) => (m.items || []).map(i => i && i.name).filter(Boolean);
const levelOf = (m) => String(m.level ?? m.lv ?? '').trim();

/* A comma list that reads like a sentence rather than a CSV. */
function listOf(names) {
  const lower = names.map(n => n.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase()));
  if (lower.length === 1) return lower[0];
  return lower.slice(0, -1).join(', ') + ' and ' + lower[lower.length - 1];
}

/* Level names are written as labels for the shelf map — "Rack deck: front
   half", "Long run: upper shelf" — and a label dropped into a sentence brings
   its colon and its capital with it. This is the same name said out loud, with
   the article English wants: "the top shelf", but "eye level", never "the eye
   level". */
function levelPhrase(m) {
  const raw = levelOf(m).replace(/:\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!raw) return '';
  const said = raw.charAt(0).toLowerCase() + raw.slice(1);
  return /\blevel$/i.test(said) ? said : `the ${said}`;
}

/* Pass A — placement, one per zone no step has placed yet. Names the row's own
   items and reuses the row's own rationale, so the step says something the map
   did not. "Group" keeps it matched by ART_RULES (js/stepMedia.js), or the card
   renders visibly blanker than its neighbours. */
function placementStep(plan, m, cite) {
  const names = itemNames(m).slice(0, 3);
  const level = levelOf(m);
  if (!names.length || !level) return null;
  /* Matched on the phrase the task actually uses, not the map label it came
     from. "Rack deck: front half" never matched "the rack deck front half", so
     a level could be placed twice — invisible while growth walked the rows
     once, and immediately visible the moment sizing ran again. */
  const said = levelPhrase(m).replace(/^the /, '');
  if (taskCovers(plan, new RegExp(esc(said), 'i'))) return null;
  const firstCat = zoneParts(m)[0];
  if (firstCat && taskCovers(plan, new RegExp(`${esc(firstCat)}[^.]*\\b(on|onto|to|into)\\b`, 'i'))) return null;
  return {
    task: `Group ${listOf(names)} together on ${levelPhrase(m)}`,
    why: `${m.why || ''} ${cite}`.trim(),
    time: '10–15 min',
  };
}

/* Pass B — one depth rule per row, each gated on a fact of that row. `applies`
   has to prove the sentence before the sentence may be written. */
const aOrAn = (word) => `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word.toLowerCase()}`;
const DEPTH_RULES = [
  {
    id: 'boundary',
    applies: (m) => zoneParts(m).length >= 2,
    /* Per ROW: each level draws its own line, between its own two categories.
       The regex is built from this row's categories so a second row still earns
       its step while a repeat of the same row never does. */
    dedupe: (m) => new RegExp(`into an? ${esc(zoneParts(m)[0].toLowerCase())} section`, 'i'),
    build: (m) => {
      const [a, b] = zoneParts(m);
      /* Allocation, not labelling. Wording this as "label the line between…"
         collided with the label step nearly every scenario already ships, which
         is the duplicate-behaviour failure the goal advice was designed around.
         It also avoids agreeing a verb with a category that may be plural. */
      return {
        task: `Split ${levelPhrase(m)} into ${aOrAn(a)} section and ${aOrAn(b)} section`,
        why: 'Two categories sharing one level creep into each other until each has a side of its own.',
        time: '5–10 min',
      };
    },
  },
  {
    id: 'oneDeep',
    applies: (m, plan, answers) => ['shelf', 'floor'].includes(m.surface)
      && (itemNames(m).length >= 3 || ((answers.dims && answers.dims.d_in) || 0) >= 16),
    // Per PLAN: "nothing hidden behind anything" is one habit, not one per shelf.
    dedupe: () => /one row deep|nothing behind anything|facing out/i,
    build: (m) => ({
      task: `Set ${levelPhrase(m)} one row deep, everything facing out`,
      why: 'Anything behind something else is a thing you will buy again.',
      time: '10 min',
    }),
  },
];

function applyEffort(plan, answers, archetype, setupId) {
  const target = EFFORT_STEPS[answers.effort];
  if (!target) return;
  /* The effort card arrives preselected on "Weekend reset", and the value
     alone cannot say whether anyone chose it (the same reason the setup and
     shopping answers carry a touched flag). Growing an untouched plan to the
     card's full target wrote four extra steps and cited "You chose Weekend
     reset" on each of them, when nobody had. So an untouched effort grows
     the plan only to the floor of its range: enough to be a legal plan under
     the server contract, and nothing claimed past that. Trimming keeps the
     card's ceiling either way, since a plan over it is too long whoever set
     the dial. Strictly `=== false`: a saved plan or an older answer set has
     no flag at all, and those keep today's target.
     The flag alone is not enough either. A row saved before the flag existed,
     or a guest draft from then, restores effortTouched as false with whatever
     effort the person chose at the time, so a "Full overhaul" came back sized
     to the floor under a sentence saying the wizard starts there. The wizard
     only ever starts on one effort; untouched means the flag says so AND the
     effort is still that preselection. */
  const untouched = answers.effortTouched === false && answers.effort === WIZARD_DEFAULT_EFFORT;
  const floor = (EFFORT_STEP_RANGES[answers.effort] || [])[0];
  const aim = (untouched && floor) ? floor : target;
  /* The effort answer is about scope, not time (wizard-data.js EFFORT_OPTS),
     and the rest of the product calls an untouched card "our default", so
     the cite says that and claims no more than the flag backs. */
  const cite = untouched
    ? `Effort was left on our default, ${answers.effort}, so this plan keeps to the shorter end of it.`
    : `You chose “${answers.effort}”.`;
  /* Sizing runs after the surface scrub, so its own candidates have to be
     vetted here — a step added behind the scrub would be exactly the leak the
     ordering was changed to close. Rejecting the candidate rather than scrubbing
     afterwards also means a rejected one does not consume the growth budget:
     scrubbing after the fact cannot give the budget back. */
  const usable = (task) => !archetype || !mentionsMissingSurface(task, archetype, setupId);

  if (plan.steps.length > target) {
    // Trim template filler first, from the end; personalized/safety survive.
    const removable = plan.steps
      .map((st, i) => ({ st, i }))
      .filter(x => !isProtected(x.st));
    const fillerFirst = [
      ...removable.filter(x => FILLER_RE.test(stepTask(x.st))),
      ...removable.filter(x => !FILLER_RE.test(stepTask(x.st))).reverse(),
    ];
    const toDrop = new Set();
    for (const x of fillerFirst) {
      if (plan.steps.length - toDrop.size <= target) break;
      toDrop.add(x.i);
    }
    plan.steps = plan.steps.filter((_, i) => !toDrop.has(i));
  } else if (plan.steps.length < aim) {
    /* Coverage before depth: every zone gets placed once before any zone gets
       a second step, so a plan that hits its target mid-growth is not three
       steps deep on one shelf and silent about the rest. */
    const rows = plan.map || [];
    for (const m of rows) {
      if (plan.steps.length >= aim) break;
      const step = placementStep(plan, m, cite);
      if (step && usable(step.task)) addStep(plan, step);
    }
    for (const m of rows) {
      if (plan.steps.length >= aim) break;
      for (const rule of DEPTH_RULES) {
        if (plan.steps.length >= aim) break;
        if (!rule.applies(m, plan, answers)) continue;
        if (taskCovers(plan, rule.dedupe(m))) continue;
        const built = rule.build(m);
        if (!built.task || !usable(built.task)) continue;
        addStep(plan, { ...built, why: `${built.why} ${cite}`.trim() });
      }
    }
  }

  /* The ladder can run out. An overhead rack is two decks and six items; there
     is no honest thirteen-step plan for it, and inventing one is worse than a
     short plan. The server contract already allows a range where the client
     insisted on a point (EFFORT_STEP_RANGES), so a short plan is legal — what
     is not acceptable is a silent one. Same mechanism and same voice as the
     goals that did not fit, for the same reason: saying nothing was the bug. */
  /* Below what the contract allows, or materially short of what was asked for.
     The second half is the one that matters: a two-deck rack reaches nine steps
     for both "Weekend reset" and "Full overhaul", which is honest — there is no
     third deck — but identical plans under two different answers, with nothing
     said, is exactly the complaint. One or two steps short of the aim is inside
     the noise of how plans vary and is not worth a paragraph.
     Measured against what sizing actually aimed at. An untouched effort aims
     at the floor, and a plan that reached it has nothing to explain; measured
     against the card's full target it would print "comes to 9 steps, not 13"
     over a plan nobody asked to be 13. */
  const short = aim - plan.steps.length;
  if ((floor && plan.steps.length < floor) || short >= 3) {
    plan.opportunities = plan.opportunities || [];
    // Nobody chose a session when the card was left alone, and the floor is
    // a number shown nowhere, so the note names neither in that case.
    const head = untouched
      ? `This space comes to ${plan.steps.length} steps: `
      : `A ${String(answers.effort).toLowerCase()} of this space comes to ${plan.steps.length} steps, not ${aim}: `;
    const note = head
      + `there ${rowCount(plan) === 1 ? 'is one level' : `are ${rowCount(plan)} levels`} here and no more to plan. `
      + 'A longer session will not add to it.';
    if (!plan.opportunities.some(o => /comes to \d+ steps/.test(o))) plan.opportunities.push(note);
  }

  const times = {
    'Quick refresh': '~30 min', 'Weekend reset': '2–3 hours', 'Full overhaul': '4–8 hours',
    'Quick 30-minute reset': '~30 min', '1-hour cleanup': '~1 hour', 'Weekend project': '2–4 hours', 'Full reorganization': '4–8 hours',
  };
  if (times[answers.effort]) plan.time = capTimeToPlan(times[answers.effort], plan.steps);
}

const rowCount = (plan) => (plan.map || []).length;

/* Sizing, split out so it can run LAST. It used to sit inside applyAnswers,
   which runs before scrubSurfaceProse — and the scrub filters steps, so the
   garage rack was sized to six and then had its pegboard step removed for
   naming a surface a garage rack does not have. Five steps against a floor of
   six, and a headline time computed over a list one step longer than the user
   sees. Sizing has to see the final list. */
export function sizeToEffort(plan, answers, opts = {}) {
  if (!plan || !answers) return plan;
  plan.steps = plan.steps || [];
  plan.map = plan.map || [];
  applyEffort(plan, answers, opts.archetype, opts.setup);
  /* The $0 vocabulary pass runs inside applyAnswers, so growth that happens
     after it would sail straight past — and it does name containers, because it
     names the row's own items: a walk-in closet's "Seasonal bins" became "group
     the seasonal bins…" in a plan promising no purchases. Re-run it over the
     finished list; it is idempotent, since every replacement it makes stops
     matching its own rule. */
  if (answers.budget === '$0' || (answers.prefs || []).includes('Use only what I already own')) {
    ownOnlyVocabulary(plan);
  }
  return plan;
}

/* The effort label alone used to set the headline time, and it was wrong in
   both directions: a two-level overhead rack with six steps announced
   "Full overhaul · 4–8 hours" over about an hour of work, while every
   "Quick refresh" promised "~30 min" over a checklist that adds up to an
   hour or more.

   The effort answer chooses the SCOPE of the plan (how many steps it runs
   to — see EFFORT_STEPS). The time is then a fact about the steps that
   ended up on the page, not a restatement of the label, so the number the
   user reads always matches the checklist under it. */
/* Each step's own low and high, added up. planMinutes averages them, which is
   the right number for "how long is this plan" and the wrong one for the label
   printed over it. */
export function planMinuteRange(steps) {
  return (steps || []).reduce((acc, st) => {
    const raw = String((st && (st.time ?? st.m)) || '');
    const m = raw.match(/(\d+)(?:\s*[–-]\s*(\d+))?/);
    if (!m) return acc;
    // "5 min / week" is a maintenance cadence, not part of the one-off job.
    if (/\/\s*week/i.test(raw)) return acc;
    return { lo: acc.lo + Number(m[1]), hi: acc.hi + Number(m[2] || m[1]) };
  }, { lo: 0, hi: 0 });
}

export function planMinutes(steps) {
  const { lo, hi } = planMinuteRange(steps);
  return (lo + hi) / 2;
}

const round5 = (n) => Math.max(5, Math.round(n / 5) * 5);
const halfHours = (n) => {
  const h = Math.round(n / 30) / 2;
  return Number.isInteger(h) ? String(h) : String(h);
};

/* The label is now built from the steps rather than chosen from a table of
   bands. The bands were the bug: one of them covered up to 100 minutes under
   the label "45–90 min", so a checklist whose own printed times added to 92–97
   was announced as 45–90 in the tile directly above it. Every boundary in a
   fixed table has that failure somewhere in it; a derived range does not. */
export function planTimeLabel(steps) {
  const { lo, hi } = planMinuteRange(steps);
  if (!hi) return null;
  const low = round5(lo), high = round5(hi);
  /* Minutes up to three hours. Rounding to half hours at 105–125 min printed
     "2 hours", which is outside the range it was summarising — the coarse unit
     was reintroducing the very bug the bands were removed for. */
  if (high <= 180) return low === high ? `${high} min` : `${low}–${high} min`;
  const a = halfHours(low), b = halfHours(high);
  return a === b ? `${b} hours` : `${a}–${b} hours`;
}

export function capTimeToPlan(label, steps) {
  /* Always derived from the steps, never from the effort label. Gating this on
     a band-name match made the correction depend on whether an effort's canned
     string happened to collide with a band name, so a saved plan could announce
     "2–4 hours" over 42 minutes of steps. The only case for keeping the label
     is a plan whose steps carry no times at all, where there is nothing to
     derive from. */
  return planTimeLabel(steps) || label;
}

/* Apply the full wizard answer set to a raw plan. Mutates and returns it. */
export function applyAnswers(plan, answers, opts = {}) {
  if (!plan || !answers) return plan;
  plan.steps = plan.steps || [];
  plan.map = plan.map || [];
  activeArchetype = opts.archetype || null;
  activeSetup = opts.setup || null;
  activeStyles = (answers.styles || []).filter(x => typeof x === 'string');
  try {
  applyBudget(plan, answers);
  applyGoals(plan, answers);   // before prefs, so a pref can cite a goal's step
  applyPrefs(plan, answers);
  applyToggles(plan, answers);
  applyDims(plan, answers);
  applyNote(plan, answers);
  // after every layer that can add a step, so none of them slips a purchase past it
  if (answers.budget === '$0' || (answers.prefs || []).includes('Use only what I already own')) ownOnlyVocabulary(plan);
  /* Sizing is last here, but "last in applyAnswers" was not last in the build:
     getDemoScenario runs the surface scrub afterwards, and the scrub removes
     steps. Callers that finish the plan themselves pass deferSizing and call
     sizeToEffort once nothing else can add or remove a step. Default keeps the
     old behaviour, so a caller that does not know about ordering is unchanged. */
  if (!opts.deferSizing) applyEffort(plan, answers, opts.archetype, opts.setup);
  return plan;
  } finally { activeArchetype = null; activeSetup = null; activeStyles = []; }
}

/* ---------- review-screen category edits (normalized plan, both paths) ----------
   The user's category list is authoritative. Remove unticked categories from
   every zone; give added ones a home in exactly one zone (best keyword fit,
   else the eye-level zone). */

/* Category names compare by stem so "Snack" and "Snacks" are one chip. */
/* Possessives fold to the bare word, so the chip "Kids' snacks" is the
   scenario's "Kid snacks" and not a second item on the same shelf (QA pass
   2026-12-11, SC-PAN-B1 listed both). */
const catStem = (s2) => String(s2 || '').toLowerCase().trim()
  .replace(/s['’](?=\s|$)/g, '').replace(/['’]s\b/g, '').replace(/s$/, '');

/* A category as a plural-tolerant, word-bounded phrase regex, so multi-word
   categories ("Paper goods") match zone labels, item names and step text as
   a phrase, and "Snacks" catches "Snack packets". */
const catPhraseRe = (c) => new RegExp(
  '\\b' + String(c || '').toLowerCase().trim().split(/[^a-z0-9’']+/).filter(Boolean)
    .map(w => w.replace(/s$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 's?')
    .join('[^a-z0-9]+') + '\\b', 'i');

/* A chip's own parts. The wizard joins two things in one chip ("Dry goods &
   grains", "Spices & oils") and the model writes about one of them at a time:
   "Decant the dry goods into bins", never "the dry goods and grains". Matched
   whole, the ticked chip went unseen in that step, so a passing mention of an
   unticked one-word chip scoped the step out, and a map item named "Dry goods"
   left its row with "Dry goods & grains" ticked. A WANTED chip therefore also
   matches by each part. The REMOVED side keeps matching the whole phrase:
   removal is the destructive half, and "oils" alone is thin evidence that a
   step is about "Spices & oils". A chip with no joiner ("Kids' snacks") is one
   part. */
const catParts = (c) => {
  const parts = String(c || '').split(/\s*(?:&|,|\band\b)\s*/i).map(x => x.trim()).filter(Boolean);
  return parts.length ? parts : [String(c || '')];
};

/* A chip names a kind of thing and the plan names the things. "Dishes &
   glasses" ticked used to keep the glasses and lose the plates, the bowls and
   the mugs, because none of them says "dishes". What each chip covers counts
   as ticked with it. */
const CHIP_COVERS = [
  [/\bdishes\b/i, /\b(?:plates?|bowls?|mugs?|cups?|platters?|serving dish(?:es)?)\b/i],
  [/\bpots\b.*\bpans\b/i, /\bcookware\b/i],
  [/\bbaking (?:gear|supplies)\b/i, /\bbaking sheets?\b/i],
  [/\bfood storage containers\b/i, /\b(?:lids?|food containers?)\b/i],
];
const coveredBy = (chip) => CHIP_COVERS.filter(([re]) => re.test(chip)).map(([, covers]) => covers);

/* Words too general to say a chip is on the map: "Cooking tools" is not where
   the "Batteries & tools" went, and they were left out of the plan. */
const VAGUE_PART = /^(?:tools|supplies|gear|things|accessories|bits|refills|extras)$/i;
/* A chip the plan already answers in other words: sprays and refills beside a
   second bottle marked "Cleaning supplies" read as a mistake. */
const SAME_THING = [
  [/^cleaning supplies$/i, /^cleaning (?:spray|product)/i],
  [/^food storage containers$/i, /^food storage$/i],
  [/^baking gear$/i, /^baking (?:sheet|tray)/i],
];
const DRY_COFFEE_TEA = /^\s*(?:coffee|tea)(?:\s*(?:&|and)\s*(?:coffee|tea))?\s*$/i;

/* The step includeSpotted writes, by name. applyCategoryEdits keeps it for an
   included entry and includeSpotted refuses to write it twice, so both have to
   spell it the same way. */
// Item names arrive sentence-cased ("Small appliances"); mid-sentence the
// capital goes, the way listOf does it for the engine's own steps.
const spotStepTitle = (name) => `Find a spot for ${String(name).replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())}`;

/* Words a category goes by on a shelf map when its own name is not there.
   A fridge's "Fresh produce" lives in rows the model calls vegetables, fruit
   and greens, and with no word in common the chip went to the eye-level
   leftovers shelf. */
/* "Canned goods" on a pantry whose shelves the model called beans, lentils
   and soups had no word in common with any of them, so the cans went to the
   eye-level snacks shelf (a real run at a friend's house, 12-12). */
const CATEGORY_HINTS = [
  [/\bproduce\b/i, /\b(?:vegetables?|veg|veggies|fruits?|greens|salad|crispers?)\b/i],
  [/\bcann(?:ed)?\b|\bcans?\b/i, /\b(?:cans?|canned|tins?|soups?|beans?|legumes?|lentils?|tomato(?:es)?)\b/i],
  [/\bbreakfast\b/i, /\b(?:cereals?|oats?|oatmeal|granola)\b/i],
  [/\bdrinks?\b/i, /\b(?:beverages?|juices?|sodas?|water|coffee|tea)\b/i],
];
const hintsFor = (name) => CATEGORY_HINTS.filter(([re]) => re.test(String(name || ''))).map(([, hint]) => hint);
const rowText = (m) => `${m.zone || ''} ${m.lv || ''} ${itemNames(m).join(' ')}`;

/* Where a thing with this name belongs: the row that names the most of its
   words, as whole words; a row naming the whole phrase beats any other. Only
   when no row names any of them do its hints decide. The first word used to
   be matched anywhere inside other words and the first hit taken, so "Raw
   meat & fish" found the "raw" in "drawer" and went into the first crisper,
   past the deli drawer whose zone said raw meat and fish. Shared by the
   category edit and the "Also in your photo" button so both put "Jars" on
   the same shelf. */
const FIT_STOP = new Set(['and', 'the', 'for', 'with', 'goods', 'items', 'other', 'things']);
function keywordFit(rows, name) {
  const text = String(name || '').trim();
  if (!text) return null;
  const whole = catPhraseRe(text);
  const words = [...new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !FIT_STOP.has(w)))].map(catPhraseRe);
  let best = null, bestScore = 0;
  for (const m of rows) {
    const t = rowText(m);
    const score = (whole.test(t) ? 100 : 0) + words.filter(re => re.test(t)).length;
    if (score > bestScore) { best = m; bestScore = score; }
  }
  if (best) return best;
  for (const hint of hintsFor(text)) {
    const hit = rows.find(m => hint.test(rowText(m)));
    if (hit) return hit;
  }
  return null;
}

const FROZEN_NOTE = 'Keep frozen food in the freezer. This plan covers the fridge shelves, drawers and doors.';
/* A fridge plan's freezer row, by its own name or its section's. */
function freezerRow(plan) {
  const filed = new Set(((plan.layout && plan.layout.sections) || [])
    .filter(sec => /\bfreez/i.test(`${sec.id || ''} ${sec.label || ''}`)).flatMap(sec => sec.rows || []));
  // Its items are not asked: "Freezer bags" on a shelf do not make it one.
  return plan.map.find(m => /\bfreez/i.test(m.lv || '') || filed.has(m.shelfIndex))
    || plan.map.find(m => /\bfreez/i.test(m.zone || '')) || null;
}

/* Whether a row may carry a safety badge: the validator rejects one in a
   household with no kids and no pets, and the plan records that through
   the badges it already has. A plan with no badge anywhere is left without
   one; the note in the item's own place is enough there. */
function householdNeedsBadge(normalized) {
  return (normalized.map || []).some(m => m && m.safety && m.safety.flag);
}

/* The row's place in the plan: its shelfIndex when normalized, its position
   when a fixture never had one (normalizeAi makes the same choice). */
const rowIndex = (rows, m) => (m && Number.isInteger(m.shelfIndex)) ? m.shelfIndex : rows.indexOf(m);

/* The report offers back at most this many things the plan left out. */

/* `offered` is the chip list the wizard showed for this space and household
   (SPACE_CFG[space].categories through optionsForHousehold). Without it the
   edit could only remove categories the PLAN had listed, and the model does
   not list everything it writes about: a pantry plan carried "Move all
   appliances to the floor zone" and a Small appliances item on the floor row,
   with Appliances in neither its own category list nor the user's, because the
   user had never ticked the chip. An unticked chip is an answer ("not in
   here"), so the removed set is every offered chip the user did not tick, plus
   whatever the plan listed that they did not tick, and the removal reaches the
   steps, the products and the two summary lists, not only the shelf map.

   "About a removed category" means it names one and names no wanted one. A
   step that works on the snacks and the appliances is still about the snacks,
   and "Kids' snacks" ticked with "Snacks" unticked must not lose the kids'
   snacks to the word they share.

   Nothing removed from a row is thrown away: it goes into `spotted`, the list
   the report offers back as "Also in your photo", so one tap (includeSpotted)
   can bring it into the plan after all. */
/**
 * @param {any} normalized  the plan in state.ai (normalizeAi's shape)
 * @param {string[]} cats   the user's ticked chips
 * @param {{ offered?: string[], archetype?: string }} [opts]  archetype: the shape drawn, whose content rule (setupStructure) a ticked category must obey
 */
export function applyCategoryEdits(normalized, cats, { offered, archetype } = {}) {
  if (!normalized || !Array.isArray(normalized.map) || !Array.isArray(cats)) return normalized;
  const want = cats.map(c => c.trim()).filter(Boolean);
  const wantStems = new Set(want.map(catStem));
  const removed = [];
  const seen = new Set();
  for (const c of [...(normalized.cats || []), ...(Array.isArray(offered) ? offered : [])]) {
    const s2 = catStem(c);
    if (!s2 || wantStems.has(s2) || seen.has(s2)) continue;
    seen.add(s2);
    removed.push(c);
  }
  const removedRes = removed.map(catPhraseRe);
  const wantRes = want.flatMap(c => [...catParts(c).map(catPhraseRe), ...coveredBy(c)]);

  const spotted = Array.isArray(normalized.spotted) ? normalized.spotted : [];
  const spotIndex = (name) => spotted.findIndex(sp => sp && catStem(sp.name) === catStem(name));
  /* An entry the user tapped Add on is a wanted thing, whatever the chips say.
     includeSpotted puts a matching chip into the plan's list, but the wanted
     set here comes from the wizard's own list (state.cats), which that push
     never reaches, and the plan's list only widens what is removed. So the
     next edit found "Appliances" unticked and took the item, its step and its
     included flag away again, with nobody having asked. The included flag is
     what survives normalizeAi (the _p mark on the step does not), so the flag
     is what the protection reads: the name stays on its row, a step naming it
     mentions a wanted thing, and the step this layer wrote for it is kept. */
  const includedNames = spotted
    .filter(sp => sp && sp.included === true && typeof sp.name === 'string' && sp.name.trim())
    .map(sp => sp.name.trim());
  const includedStems = new Set(includedNames.map(catStem));
  const includedRes = includedNames.map(n => new RegExp('\\b' + esc(n) + '\\b', 'i'));
  const isSpotStep = (st) => includedNames.some(n => stepTask(st) === spotStepTitle(n));

  const mentionsRemoved = (text) => removedRes.some(re => re.test(String(text || '')));
  const mentionsWanted = (text) => wantRes.some(re => re.test(String(text || '')))
    || includedRes.some(re => re.test(String(text || '')));
  const scopedOut = (...texts) => { const t = texts.join(' '); return mentionsRemoved(t) && !mentionsWanted(t); };

  const allZoneNames = new Set();
  normalized.map.forEach(m => {
    // Drop items that belong to a removed category (stem match catches
    // "Snack packets" when "Snacks" was removed), and remember each one. An
    // item the user added back by name stays whatever its category says.
    const gone = (m.items || []).filter(it => it && !includedStems.has(catStem(it.name)) && scopedOut(it.name));
    m.items = (m.items || []).filter(it => !gone.includes(it));
    m.items.forEach(it => allZoneNames.add(catStem(it.name)));
    for (const it of gone) {
      if (!it.name) continue;
      /* Already offered back and still not taken: one entry, left alone. An
         entry the user did take never gets here, since its item is kept above.
         Otherwise one new entry, up to the cap; what was there stays. */
      if (spotIndex(it.name) >= 0) continue;
      if (spotted.length >= SPOTTED_MAX) continue;
      spotted.push({ name: it.name, row: rowIndex(normalized.map, m), source: 'scope', included: false });
    }
    // Zone labels are category joins ("Snacks · Cereal"): rewrite them too,
    // or the removed word survives on the shelf map.
    const parts = String(m.zone || '').split(/\s*·\s*/).filter(p => !scopedOut(p));
    m.zone = parts.length ? parts.join(' · ')
      : (m.items.length ? m.items.map(i => i.name).slice(0, 3).join(' · ') : 'Flexible space');
    // Placement rationales reference categories by name too; drop only the
    // sentences that mention a removed category, keep the rest intact.
    if (mentionsRemoved(m.why)) {
      const kept = String(m.why || '').split(/(?<=\.)\s+/).filter(s2 => !scopedOut(s2));
      m.why = kept.join(' ').trim() || 'Placement updated to match your category list.';
    }
  });
  /* normalizeAi leaves `spotted` absent rather than empty, and a plan that is
     edited and saved must not come back carrying an empty list the model never
     wrote. Assigned only once there is something in it; when the plan already
     had the list, this is the same array. */
  if (spotted.length) normalized.spotted = spotted;

  /* Steps about only a removed category go with it. Never below half the
     checklist, all or nothing, the same guard as enforceArchetypeHonesty: a
     plan whose steps were mostly about one thing is a plan with the wrong
     scope, and two steps left of six is not a better answer than six. */
  if (Array.isArray(normalized.steps) && normalized.steps.length) {
    const before = normalized.steps.length;
    const kept = normalized.steps.filter(st => isSpotStep(st) || !scopedOut(stepTask(st), stepWhy(st)));
    if (kept.length >= Math.ceil(before / 2)) normalized.steps = kept;
  }
  // A product bought for a category that is not here has nothing to hold.
  if (Array.isArray(normalized.productNeeds)) {
    normalized.productNeeds = normalized.productNeeds.filter(p => p && !scopedOut(p.purpose, p.targetZone));
  }
  // The summary lists are read before the map is; a removed word there is the
  // first place the reader would catch the plan not listening.
  for (const key of ['problems', 'opportunities']) {
    if (Array.isArray(normalized[key])) normalized[key] = normalized[key].filter(o => !scopedOut(o));
  }

  // Place added categories: best keyword fit against zone/level text, else eye
  // level. A chip the map already holds by one of its parts ("Dry goods" for
  // "Dry goods & grains") is present, not missing, so it gets no second item.
  const present = (cat) => allZoneNames.has(catStem(cat))
    || SAME_THING.some(([chip, thing]) => chip.test(cat) && [...allZoneNames].some(n => thing.test(n)))
    /* La Croix and beer are the drinks: no "Drinks" beside them. Coffee and
       tea in a pantry are the dry kind, and counted as the drinks they left a
       ticked "Drinks" with no place at all. */
    || categoryHeldBy(normalized.map.flatMap(m => (m.items || []).map(it => it && it.name))
      .filter(n => !DRY_COFFEE_TEA.test(String(n || ''))), cat)
    || catParts(cat).some((part, _i, parts) => [...allZoneNames].some(n => parts.length > 1 && VAGUE_PART.test(part) ? n === catStem(part) : catPhraseRe(part).test(n)));
  /* A shape that cannot safely hold a category (solvents on a ceiling rack)
     gets no item for it. The plan says where it goes instead, with the same
     note the projection writes when it removes one, so the tick is answered
     rather than ignored. */
  const rule = contentRuleFor(archetype);
  const fridge = archetype === 'fridge' || (normalized.layout && normalized.layout.type === 'fridge');
  for (const cat of want) {
    if (present(cat)) continue;
    /* Frozen food goes in the freezer or nowhere. A plan with no freezer row
       had both frozen chips put on the eye-level fridge shelf (12-24). */
    const frozen = fridge && /\bfrozen\b/i.test(cat);
    const freezer = frozen ? freezerRow(normalized) : null;
    if (frozen && !freezer) {
      normalized.safetyNotes = Array.isArray(normalized.safetyNotes) ? normalized.safetyNotes : [];
      if (!normalized.safetyNotes.includes(FROZEN_NOTE)) normalized.safetyNotes.unshift(FROZEN_NOTE);
      continue;
    }
    if (rule && rule.excludes(cat)) {
      normalized.safetyNotes = Array.isArray(normalized.safetyNotes) ? normalized.safetyNotes : [];
      if (!normalized.safetyNotes.includes(rule.note)) normalized.safetyNotes.unshift(rule.note);
      continue;
    }
    /* A ticked chip is placed by what it is, not only by the words it
       shares with a zone. "Cleaning supplies" used to land on whichever row
       said "cleaning", unflagged, which could be the kids' shelf; and a
       heavy chip ("Canned goods") could go back onto the top shelf the
       validator had just taken the cans off. A hazard goes where the plan
       keeps such things (safeRowFor) and carries its flag; a heavy or
       breakable chip never goes above the eye-level row. */
    const flags = hazardFlagsFor(cat);
    const medicine = isMedicine(cat);
    let fit = flags.length ? hazardRowFor(normalized.map, cat) : null;
    if (fit && isCleaner(cat)) dropStaleSteps(normalized, fit, clearFoodThings(normalized.map, fit));
    if (!fit) {
      fit = freezer || clothesRowFor(normalized.map, cat) || keywordFit(normalized.map, cat)
        || (isHeavyChip(cat) ? lowestRow(normalized.map) : null)
        || normalized.map.find(m => m.eye) || normalized.map[0];
    }
    if (fit && !flags.length) fit = lowerRowFor({ name: cat }, normalized.map, fit, normalized.geometry) || fit;
    if (fit) {
      fit.items = fit.items || [];
      fit.items.push({ name: cat, size: 'm', flags });
      if (flags.length && !(fit.safety && fit.safety.flag) && householdNeedsBadge(normalized)) {
        fit.safety = medicine
          ? { flag: 'lock-or-latch', why: 'Medicines stay in their own latched box, apart from the cleaners.' }
          : { flag: 'keep-high', why: 'Cleaners and sharp things stay up here, out of reach.' };
      }
      if (medicine) addMedicineStep(normalized, fit);
      if (flags.length) correctSoftTopNote(normalized, fit);
      allZoneNames.add(catStem(cat));
      /* The title says what the shelf holds, so it says this too. A chip for
         "Canned goods" under "Granola bars · Crackers" read as a mistake,
         and the title is what the reader scans. */
      if (!catPhraseRe(cat).test(String(fit.zone || ''))) {
        const zone = String(fit.zone || '').trim();
        fit.zone = zone && zone !== 'Flexible space' ? `${zone} · ${cat}` : cat;
      }
    }
  }

  settleCounter(normalized.map);

  normalized.cats = want;
  return normalized;
}

/* A thing's hazard flags read off its name, for something that arrives with
   no flags of its own (a spotted entry is a name and a row). The vocabulary
   is shared with the validator (supabase/functions/_shared/hazards.js), so a
   name is a hazard on both sides of the wire or on neither. */

/* Where a hazard goes: the highest row the plan keeps high, else the highest
   latched row that is not the floor, else the top row that is not the floor
   or a door. Rows are compared by shelfIndex, 0 being the top. `ok` narrows
   the choice to rows that may hold this particular thing. */
function safeRowFor(rows, ok = (_m) => true) {
  const top = (list) => list.filter(ok).sort((a, b) => rowIndex(rows, a) - rowIndex(rows, b))[0] || null;
  const low = (m) => m.surface === 'floor' || m.surface === 'door';
  const flag = (m) => m && m.safety && m.safety.flag;
  return top(rows.filter(m => flag(m) === 'keep-high'))
    || top(rows.filter(m => flag(m) === 'lock-or-latch' && !low(m)))
    || top(rows.filter(m => !low(m) && flag(m) !== 'kid-safe'))
    || null;
}

/* Three kinds of thing that must not share a shelf: cleaners, medicine, and
   what people eat and eat from. The report used to put a ticked "Medicines"
   in the caddy with the sprays, and "Cleaning supplies" beside the food
   containers (Saawan's phone review, 12-24). Batteries carry the chemical flag
   for the sake of small children, but nobody mistakes one for a tablet. */
const isCleaner = (name) => hazardFlagsFor(name).includes('chemical') && !isMedicine(name) && !/\bbatter(?:y|ies)\b/i.test(name);
const FOOD_THING = /\b(?:dishes|plates?|bowls?|glasses|mugs?|cups?|picnic|food|snacks?|containers?|lids?|platters?|cookware|pots?|pans?|utensils?|cutlery|baking|spices?|cereals?|pasta|grains?|canned|drinks?|produce|leftovers?)\b/i;
const holds = (m, test) => itemNames(m).some(test);
const isFoodThing = (n) => FOOD_THING.test(n) && !hazardFlagsFor(n).length;

function hazardRowFor(rows, name) {
  if (isMedicine(name)) {
    /* Up, latched and away from the cleaners; with the first aid when no row
       is high or latched already. Never the lowest row, which is the one a
       small child reaches. */
    const lowest = lowestRow(rows);
    const apart = (m) => !holds(m, isCleaner);
    const flagged = (m) => apart(m) && m.safety && /^(?:keep-high|lock-or-latch)$/.test(m.safety.flag || '');
    return safeRowFor(rows, flagged)
      || safeRowFor(rows, (m) => apart(m) && m !== lowest && holds(m, (n) => /\bfirst[- ]aid\b/i.test(n)))
      || safeRowFor(rows, (m) => apart(m) && m !== lowest)
      || safeRowFor(rows);
  }
  if (isCleaner(name)) {
    const kept = (m) => m.safety && /^(?:keep-high|lock-or-latch)$/.test(m.safety.flag || '');
    return safeRowFor(rows, (m) => kept(m) && !holds(m, isMedicine) && !holds(m, isFoodThing))
      || safeRowFor(rows, (m) => !holds(m, isMedicine))
      || safeRowFor(rows);
  }
  return safeRowFor(rows);
}

/* The lowest place that takes a heavy thing: a shelf, a cabinet or the floor,
   not a door, a drawer or a worktop, and not the row kept for the kids. */
function lowestRow(rows) {
  const low = rows.filter(m => !['door', 'drawer', 'worktop', 'rod', 'pegboard'].includes(m.surface))
    .sort((a, b) => rowIndex(rows, b) - rowIndex(rows, a));
  return low.find(m => !(m.safety && m.safety.flag === 'kid-safe')) || low[0] || null;
}
const isHeavyChip = (name) => heavyByName(name) || /\b(?:pots?|pans?|skillets?|cookware)\b/i.test(name);

/* A kitchen cabinet has no shelf without dishes on it, so the cleaners get the
   high one to themselves: what was there goes to the shelf that already holds
   its kind, else to another high shelf, else one shelf down. */
function clearFoodThings(rows, row) {
  if (!holds(row, isFoodThing)) return [];
  const others = rows.filter(m => m !== row && !['door', 'floor', 'worktop'].includes(m.surface));
  const below = others.filter(m => rowIndex(rows, m) > rowIndex(rows, row));
  const next = others.find(m => /\b(?:top|upper)\b/i.test(m.lv || m.level || '') && !m.eye && m.surface === row.surface
    && !/\b(?:eye|lower)\b/i.test(m.lv || m.level || '')) || below[0];
  if (!next) return [];
  const staying = [], moved = [];
  for (const it of row.items || []) {
    if (!it || hazardFlagsFor(it.name).length || (it.flags || []).some(f => f === 'chemical' || f === 'sharp')) { staying.push(it); continue; }
    const to = keywordFit(below, it.name) || next;
    to.items = to.items || [];
    to.items.push(it);
    moved.push(it.name);
    if (!catPhraseRe(it.name).test(String(to.zone || ''))) to.zone = [to.zone, it.name].filter(Boolean).join(' · ');
  }
  row.items = staying;
  row.zone = staying.map(it => it.name).join(' · ');
  row.why = 'Cleaners get this shelf to themselves, in a lidded bin, so nothing you eat from sits beside them.';
  if (row.safety && row.safety.flag) row.safety = { ...row.safety, why: 'Cleaners stay up here, out of reach.' };
  return moved;
}

/* Clothes go by how they are kept, not by the words they share with a row:
   "Hanging clothes" went to a top shelf titled "Out-of-rotation clothes" and
   the spare bedding onto the rod. */
function clothesRowFor(rows, name) {
  const lowest = [...rows].reverse().find(m => m.surface === 'drawer');
  if (/\boff[- ]season\b|\boverflow\b/i.test(name)) return rows.some(m => m.surface === 'worktop') && lowest || null;
  if (!rows.some(m => m.surface === 'rod')) return null;
  if (/\bhanging\b/i.test(name)) return rows.find(m => m.surface === 'rod' && /casual|weekend|long/i.test(rowText(m))) || rows.find(m => m.surface === 'rod');
  const shelves = rows.filter(m => m.surface === 'shelf');
  const high = (m) => (m.safety && m.safety.flag === 'keep-high') || /\b(?:top|high)\b/i.test(m.lv || '');
  if (/\bfolded\b/i.test(name)) return shelves.find(m => !high(m) && (m.eye || /open|lower/i.test(m.lv || ''))) || shelves.find(high) || null;
  if (/\b(?:bedding|blankets?|linens?)\b/i.test(name)) return shelves.find(high) || shelves[0] || null;
  return null;
}

/* The counter is where an appliance stands, and the glasses that were filed
   there for want of a better row go up beside the plates. */
function settleCounter(rows) {
  const counter = rows.find(m => m.surface === 'worktop' && holds(m, (n) => /\bglasses\b/i.test(n)));
  const eye = rows.find(m => m.eye && m !== counter);
  const from = rows.find(m => m !== counter && holds(m, (n) => /\bappliances?\b/i.test(n)));
  if (!counter || !eye || !from) return;
  const isGlass = (it) => /\bglasses\b/i.test(it.name), isAppliance = (it) => /\bappliances?\b/i.test(it.name);
  const glasses = counter.items.filter(isGlass), appliances = from.items.filter(isAppliance);
  counter.items = [...counter.items.filter(it => !isGlass(it)), ...appliances];
  from.items = from.items.filter(it => !isAppliance(it));
  eye.items.push(...glasses);
  const drop = (zone, re) => String(zone || '').split(/\s*·\s*/).filter(p => p && !re.test(p));
  counter.zone = [...drop(counter.zone, /\bglasses\b/i), ...appliances.map(it => it.name)].join(' · ');
  counter.why = 'The appliances you use most weeks stay out, so nobody lifts them from a low shelf. Keep the rest of the counter clear.';
  from.zone = drop(from.zone, /\bappliances?\b/i).join(' · ');
  if (!/\bglasses\b/i.test(eye.zone)) eye.zone = [eye.zone, ...glasses.map(it => it.name)].filter(Boolean).join(' · ');
}

/* A step that sends something to the shelf the cleaners have just been given
   is answered by the map, and would now be wrong. */
function dropStaleSteps(normalized, row, moved) {
  const at = String(row.lv || row.level || '').replace(/:\s*/g, ' ').toLowerCase();
  if (!at || !moved.length || !Array.isArray(normalized.steps)) return;
  normalized.steps = normalized.steps.filter(st => {
    const t = stepTask(st).toLowerCase();
    return !(t.includes(at) && (/^split\b/.test(t) || moved.some(n => catPhraseRe(n).test(t))));
  });
}

const MEDICINE_STEP = 'Put medicines in their own latched box, away from the cleaners';
function addMedicineStep(normalized, row) {
  if (!Array.isArray(normalized.steps) || normalized.steps.some(st => stepTask(st) === MEDICINE_STEP)) return;
  const last = normalized.steps.findIndex(st => /\bfinal photo\b/i.test(stepTask(st)));
  const at = rowIndex(normalized.map, row);
  normalized.steps.splice(last < 0 ? normalized.steps.length : last, 0, {
    t: MEDICINE_STEP, m: '5 min', w: 'A bottle picked up by mistake is the risk. Heat and damp spoil medicine too, so a cool, dry cabinet up high is better still.',
    ...(at >= 0 ? { rows: [at] } : {}), _p: true,
  });
}

/* The linen plan says only soft things are kept overhead. Once a cleaner or a
   medicine goes on that shelf, out of reach, the note is untrue, so it says
   how the two share the shelf instead. */
const SOFT_TOP_NOTE = /^only light, soft items overhead/i;
function correctSoftTopNote(normalized, row) {
  if (!row.safety || row.safety.flag !== 'keep-high' || !Array.isArray(normalized.safetyNotes)) return;
  normalized.safetyNotes = normalized.safetyNotes.map(n => SOFT_TOP_NOTE.test(n)
    ? 'Cleaners and medicine share the top shelf with the soft things. Keep them in a lidded bin at one end, so pulling a blanket down never brings a bottle with it.' : n);
}

/* The Add button on "Also in your photo". spotted[index] is something the
   model saw that the user's chips left out, or something applyCategoryEdits
   removed; this brings it into the plan with a visible trace, the rule of
   the layer: on the shelf map (its own row when one was recorded, else the
   keyword fit, else the eye row), in the plan's category list when a wizard
   chip matches it, and as one protected step pointing at that row.

   The chip push is a convenience for the report's chip list and nothing more.
   It used to claim it kept the item through a later category edit, and it
   cannot: applyCategoryEdits takes its wanted set from the wizard's own list
   (state.cats) and reads the plan's list only to widen what it removes. What
   keeps the item is the entry's `included` flag, which that edit honours. A
   caller that wants the chip ticked in the wizard adds it to state.cats
   itself.

   Pure in the sense that matters for a button: idempotent. A second tap
   finds the item on its row, the chip in the list and a step naming it, and
   changes nothing. `offered` is the same chip list applyCategoryEdits takes;
   without it no chip is invented, and the item still lands on the map. */
/**
 * @param {any} normalized
 * @param {number} index
 * @param {string[]|null} [offered]
 * @param {{ archetype?: string }} [opts]  the shape drawn, whose content rule a hazard must obey
 */
export function includeSpotted(normalized, index, offered = null, { archetype } = {}) {
  if (!normalized || !Array.isArray(normalized.spotted)) return normalized;
  const entry = normalized.spotted[index];
  if (!entry || !entry.name) return normalized;
  const name = String(entry.name).trim();
  const rows = Array.isArray(normalized.map) ? normalized.map : [];
  entry.included = true;

  /* Cleaners, medicine and sharp things do not go where the photo saw them.
     "Cleaning and medicine bottles" seen on a kids' snack shelf were put back
     on that shelf by one tap, under its "kid safe" badge. They go to the
     shelf the plan keeps high or latched, or the top one, and carry the flag
     the rest of the safety rules read. */
  const flags = hazardFlagsFor(name);
  const rule = flags.length ? contentRuleFor(archetype) : null;
  if (rule && rule.excludesFlags(flags)) {
    normalized.safetyNotes = Array.isArray(normalized.safetyNotes) ? normalized.safetyNotes : [];
    if (!normalized.safetyNotes.includes(rule.note)) normalized.safetyNotes.unshift(rule.note);
    return normalized;
  }
  const holder = rows.find(m => itemNames(m).some(n => catStem(n) === catStem(name)));
  const recorded = Number.isInteger(entry.row)
    ? (rows.find(m => m.shelfIndex === entry.row) || rows[entry.row] || null)
    : null;
  let fit = holder
    || (flags.length ? hazardRowFor(rows, name) : null)
    || recorded || keywordFit(rows, name) || rows.find(m => m.eye) || rows[0] || null;
  /* Heavy or breakable things the user adds back never go overhead. The
     validator moves a slow cooker or a glass jar off a high shelf
     (lowerHeavyOverhead), and one tap here used to put the same thing back
     on the top shelf where the photo saw it. */
  const low = (!holder && !flags.length && fit && lowerRowFor({ name }, rows, fit, normalized.geometry)) || fit;
  const lowered = low !== fit;
  fit = low;
  if (fit && !holder) {
    fit.items = fit.items || [];
    fit.items.push({ name, size: 'm', flags, added: true });
    if (flags.length && !(fit.safety && fit.safety.flag)) {
      fit.safety = { flag: 'keep-high', why: 'Cleaners, medicine and sharp things stay up here, out of reach.' };
    }
    if (flags.length) correctSoftTopNote(normalized, fit);
  }

  /* The chip that IS this thing, before the chip whose word it contains. The
     first phrase match in list order put "Kids' snacks" into the list as
     "Snacks", because "Snacks" comes first and its one word is in the name. So
     the chip with the same stem wins, then the longest chip whose phrase the
     name carries, and only then the loose direction, where the name's phrase
     is found inside a chip ("Appliances" in "Small appliances"). */
  const chips = (Array.isArray(offered) ? offered : []).filter(c => typeof c === 'string' && c.trim());
  const chip = chips.find(c => catStem(c) === catStem(name))
    || chips.filter(c => catPhraseRe(c).test(name)).sort((a, b) => b.length - a.length)[0]
    || chips.find(c => catPhraseRe(name).test(c));
  if (chip) {
    normalized.cats = Array.isArray(normalized.cats) ? normalized.cats : [];
    if (!normalized.cats.some(c => catStem(c) === catStem(chip))) normalized.cats.push(chip);
  }

  normalized.steps = Array.isArray(normalized.steps) ? normalized.steps : [];
  /* A step already naming the thing is enough, and the step this very button
     wrote has to count as one: a name ending in anything but a letter, "Jars
     (misc.)", has no word boundary after it for the regex to find, so a second
     tap added a second step. The title is compared whole as well. */
  const title = spotStepTitle(name);
  const nameRe = new RegExp('\\b' + esc(name) + '\\b', 'i');
  if (!normalized.steps.some(st => stepTask(st) === title || nameRe.test(stepText(st)))) {
    const row = fit ? rowIndex(rows, fit) : -1;
    // Only a 'photo' entry is known to have come off a photo; a 'scope'
    // entry can come from a plan built with no photo at all.
    const said = entry.source === 'photo' ? 'You added it from your photo.' : 'You added it back to the plan.';
    normalized.steps.push({
      t: title, m: '5 min', w: flags.length ? `${said} It goes up high, out of reach.`
        : lowered ? `${said} It goes ${fit.eye ? 'at eye level' : 'lower down'}, not overhead.` : said,
      ...(row >= 0 ? { rows: [row] } : {}),
      _p: true,
    });
  }
  return normalized;
}

/* ---------- goal citations on the AI path ----------
   The deterministic engine quotes the user's goal on the step that answers it
   (applyGoals). The model is now asked to do the same by naming, per step, the
   goal it is answering. That claim is checked here before it is shown: a step
   is cited only when its `goal` is one of the goals the user actually gave,
   compared case-insensitively and trimmed, and the citation uses the user's
   own spelling. A goal the model invented is left as it is, uncited, because
   "You told us" over words the user never said is the lie this layer exists
   to prevent. Runs on the RAW plan, before normalizeAi, which carries `cite`
   through to the report. */
/* The note is the other thing the user said in their own words, and the one
   no chip covers. A tester wrote one, got a step that answered it, and saw
   that step credited to a goal chip instead (2026-12-30): the model had only
   `goal` to explain itself with. It can now flag a step `fromNote`, and the
   face quotes the note. The words quoted are always the user's, read from
   their own answers here; the model supplies a yes or no and nothing else, so
   it cannot put words in their mouth, and a flag on a plan whose user left
   no note cites nothing. The note wins over a goal on the same step: it is
   the more specific reason. Not through citeFace, which keeps the first
   sentence only and would cut a two-sentence note off inside its quotation
   marks. */
const NOTE_CITE_MAX = 80;
function noteFace(note) {
  const flat = String(note || '').replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '');
  if (!flat) return '';
  const short = flat.length > NOTE_CITE_MAX ? `${flat.slice(0, NOTE_CITE_MAX - 1).trimEnd()}…` : flat;
  return `You told us: “${short}”`;
}

export function citeGoals(rawPlan, goals, note) {
  if (!rawPlan || !Array.isArray(rawPlan.steps)) return rawPlan;
  const theirs = new Map((Array.isArray(goals) ? goals : [])
    .filter(g => typeof g === 'string' && g.trim())
    .map(g => [g.trim().toLowerCase(), g.trim()]));
  const noted = noteFace(note);
  if (!theirs.size && !noted) return rawPlan;
  for (const st of rawPlan.steps) {
    if (!st) continue;
    if (noted && st.fromNote === true) { st.cite = noted; continue; }
    if (typeof st.goal !== 'string') continue;
    const goal = theirs.get(st.goal.trim().toLowerCase());
    // The same face as the engine's own cites, curly quotes and all.
    if (goal) st.cite = citeFace(`You told us: “${goal}”.`);
  }
  return rawPlan;
}
