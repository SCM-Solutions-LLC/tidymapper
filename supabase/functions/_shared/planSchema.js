// Structural + business-invariant validation for the raw plan JSON returned
// by the analyze-space model call. Shared between the Deno edge function
// (via the "zod" alias in supabase/functions/import_map.json) and the Node
// test suite (via the "zod" npm package in package.json) so the exact same
// rules run in both places.
import { z } from 'zod';
import { categoryHeldBy, DOOR_SPOTS, FROZEN_DESSERT } from './scanSchema.js';
import { hazardFlagFor, overheadKind, dogToxicFood, householdRisk, YOUNG_KID_MAX_AGE as HOUSEHOLD_YOUNG_KID_MAX_AGE } from './hazards.js';

export { hazardFlagFor, overheadKind } from './hazards.js';

export const PRODUCT_TYPES = ['clear-bin', 'basket', 'turntable', 'can-riser', 'shelf-riser', 'door-rack', 'airtight-container', 'drawer-organizer', 'hook-rack', 'label-set', 'safety-latch'];
export const SAFETY_FLAGS = ['kid-safe', 'keep-high', 'lock-or-latch'];
export const ITEM_SIZES = ['s', 'm', 'l'];
const SECTIONS_MAX = 8;
// A fridge's door layout, the fridge setup cards' ids (js/wizard-data.js).
// Every fridge is one archetype, so seenLayout cannot tell them apart.
export const FRIDGE_SETUPS = ['topfreezer','bottomfreezer','sidebyside','frenchdoor'];
export const ARCHETYPES = ['shelves','cabinet','l-run','walkin-u','closet-rod','drawer-bank','closet-system','under-bed','under-sink','counter','garage-rack','overhead-rack','workbench','fridge'];
export const SURFACES = ['shelf','rod','drawer','floor','door','pegboard','worktop'];
export const PLACES = ['left','back','right','front','upper','lower','run-a','run-b','floor','bench','wall'];
/* Which wall a map row is on, for the report's wall tabs and the viewer's
   per-wall shelving. Mirrors WALLS in js/placement.js (a test holds them
   equal). "front" is the wall the door is in; "floor" is the floor itself. */
export const WALLS = ['left','back','right','front','floor'];
/* The optional fields the model may set and the client reads (js/plan.js
   normalizeAi): wall and tier on a map row, rows (shelfIndex values) and goal
   on a step, and a top-level spotted list of things seen in the photos that
   the user's own contents list leaves out. None of them is ever a reason to
   reject a plan: a bad value is dropped in validatePlan's repair pass, and
   these two caps are applied there too. Stated to the model in the
   enforced-limits block from these same constants. */
export const SPOTTED_MAX = 8;
/* Six, so one step can cover every door bin of a two-door fridge. */
export const STEP_ROWS_MAX = 6;

// From the analyze-space prompt: "steps": 6-9 by default, scaled by effort.
export const EFFORT_STEP_RANGES = {
  // design-contract effort labels (the wizard's three options)
  'Quick refresh': [3, 6],
  'Weekend reset': [7, 10],
  'Full overhaul': [9, 14],
  // legacy labels kept for saved profiles and older clients
  'Quick 30-minute reset': [3, 6],
  '1-hour cleanup': [5, 8],
  'Weekend project': [7, 10],
  'Full reorganization': [9, 14],
};
export const DEFAULT_STEP_RANGE = [4, 10];

/* The step range a request is held to, read by the prompt and by
   checkInvariants from this one place so the two cannot drift. An effort the
   user never touched (the wizard preselects "Weekend reset") is not an ask
   for seven steps: the general range applies and the prompt tells the model
   to use the count the work needs. A client from before the flag existed
   sends no `effortTouched`, and for it the effort's own range still applies,
   exactly as before. */
export function stepRangeFor(context) {
  if (effortUntouched(context)) return DEFAULT_STEP_RANGE;
  return knownEffort(context) ? EFFORT_STEP_RANGES[context.effort] : DEFAULT_STEP_RANGE;
}
/* The effort the wizard preselects (js/state.js ANSWER_DEFAULTS; a test holds
   the two equal). An untouched flag is only a preselection when the label is
   still this one: a row saved before the flag existed restores the flag as
   false beside whatever effort the person chose then, and the client reads
   it the same way (js/personalize.js applyEffort). */
export const PRESELECTED_EFFORT = 'Weekend reset';
export function effortUntouched(context) {
  return !!context && context.effortTouched === false && context.effort === PRESELECTED_EFFORT;
}
/* Whether the request carries a contents list the user confirmed: they
   edited the step and ticked something, or they are on a client from before
   the flag existed, for which a list it sends is theirs. The prompt's two
   halves and the repair pass all read this one function. */
export function listConfirmed(context) {
  if (!context) return false;
  const n = Array.isArray(context.categories) ? context.categories.filter((x) => typeof x === 'string' && x.trim()).length : 0;
  if (context.categoriesTouched === true) return n > 0;
  return context.categoriesTouched === undefined && n > 0;
}
/* The effort label is user-supplied; looked up as an own property so a label
   like "constructor" is an unknown effort, not a prototype function. */
export function knownEffort(context) {
  const effort = context && context.effort;
  return typeof effort === 'string' && Object.hasOwn(EFFORT_STEP_RANGES, effort);
}

/* The prompt asks for a task of at most 8 words and a why of at most 12; these
   are the lengths at which the answer is REJECTED, and they sit deliberately
   above the ask.

   The report renders each step as one line beside its animation, so a runaway
   task is a real defect — "Take all of the canned goods and group them together
   by what kind they are" is seventeen words and wraps to three lines. But
   validating at the number the prompt requests would throw away an 80-second
   analysis over a ninth word, and a validator stricter than its own prompt is
   how the last three invariant bugs here were made. So the style target stays
   in the prompt and the hard limit is the point where the line stops fitting.

   The numbers are measured, not guessed. This app's own deterministic
   scenarios in js/demo-scenarios.js — the fallback a rejected plan lands on,
   and the closest thing here to house-authored reference prose — run up to 11
   words of task ("Group mugs on the lower shelf with a riser if available") and
   16 of why. A cap at the prompt's 8 would reject the answer this app ships
   when the model fails, which is the same trap that nearly put heavy bins
   overhead: enforcing the prompt as written against work that was already
   right. Re-measure before lowering either number.

   A word is a run of non-space characters, which counts "10-15 minutes" as one
   the way a reader does. */
export const STEP_TASK_MAX_WORDS = 12;
export const STEP_WHY_MAX_WORDS = 18;

export function wordCount(s) {
  return String(s == null ? '' : s).trim().split(/\s+/).filter(Boolean).length;
}

/* Every free-text field is length-capped, and the cap is an abuse bound, not a
   style rule: the prompt asks for sentences of 10 to 20 words, and the longest
   string this app's own deterministic scenarios ship is under 400 characters,
   so a compliant answer never comes near it. What it stops is a plan whose
   "summary" is a novel, stored as-is in the spaces row and re-sent to every
   share-link visitor. Icons are keywords from a list the prompt states, so
   theirs is tighter. Both are restated to the model in the enforced-limits
   block, so the validator is never stricter than its own prompt. */
export const PLAN_TEXT_MAX_CHARS = 1000;
export const PLAN_ICON_MAX_CHARS = 40;
const text = () => z.string().max(PLAN_TEXT_MAX_CHARS);
const iconKeyword = () => z.string().max(PLAN_ICON_MAX_CHARS);

const safetySchema = z.object({
  flag: z.enum(SAFETY_FLAGS).nullable(),
  why: text().nullable(),
});

/* Soft: `.catch(undefined)` turns a bad value into an absent one instead of a
   rejected plan. These fields are new, optional, and read by nothing that
   cannot do without them, so a model that gets one wrong must not cost the
   user the analysis. (The validator must never be stricter than its prompt;
   here it is deliberately looser.) */
const mapRowSchema = z.object({
  level: text(),
  icon: iconKeyword(),
  zone: text(),
  why: text(),
  eye: z.boolean().optional(),
  shelfIndex: z.number().int(),
  safety: safetySchema,
  items: z.array(z.object({
    name: text(),
    size: z.enum(ITEM_SIZES).optional(),
    flags: z.array(text()).optional(),
  })).optional(),
  surface: z.enum(SURFACES).nullable().optional(),
  wall: z.enum(WALLS).nullable().optional().catch(undefined),
  tier: z.number().int().min(0).optional().catch(undefined),
});

const geometrySchema = z.object({
  unit: text(),
  width: z.number().positive(),
  height: z.number().positive(),
  depth: z.number().positive(),
  shelfCount: z.number().int().min(1).max(12),
  shelfYFracs: z.array(z.number().min(0).max(1)),
  estimated: z.boolean(),
});

const productNeedSchema = z.object({
  type: z.enum(PRODUCT_TYPES),
  qty: z.number().int().positive(),
  purpose: text(),
  targetZone: text(),
  maxDims: z.object({
    w_in: z.number().positive(),
    h_in: z.number().positive(),
    d_in: z.number().positive(),
  }).nullable(),
  priority: z.enum(['high', 'nice']),
});

const layoutSectionSchema = z.object({
  id: text(),
  label: text().optional(),
  // A place the enum does not know used to reject the whole plan; now the
  // section keeps its rows and loses only the place.
  place: z.enum(PLACES).optional().catch(undefined),
  rows: z.array(z.number().int().min(0)).max(12),
});

const stepSchema = z.object({
  task: text(),
  time: text(),
  why: text(),
  // Any list is taken; the repair pass keeps the entries that are real
  // shelf indexes, so one bad entry does not cost the step its whole list.
  rows: z.array(z.unknown()).optional().catch(undefined),
  goal: text().nullable().optional().catch(undefined),
});

// A broken entry becomes null and is dropped in the repair pass; a broken
// list becomes no list.
const spottedSchema = z.array(z.object({
  name: text(),
  row: z.number().int().nullable().optional().catch(undefined),
}).catch(null)).optional().catch(undefined);

const layoutSchema = z.object({
  type: z.enum(ARCHETYPES),
  sections: z.array(layoutSectionSchema).max(SECTIONS_MAX).optional(),
}).nullable().optional();

export const planSchema = z.object({
  spaceType: text(),
  summary: text(),
  categories: z.array(text()).optional(),
  problems: z.array(text()).optional(),
  opportunities: z.array(text()).optional(),
  map: z.array(mapRowSchema).min(1),
  geometry: geometrySchema,
  layout: layoutSchema,
  safetyNotes: z.array(text()).optional(),
  productNeeds: z.array(productNeedSchema).optional(),
  existingLede: text().optional(),
  existing: z.array(z.object({ icon: iconKeyword(), title: text(), detail: text() })).optional(),
  dontBuy: text().optional(),
  steps: z.array(stepSchema).min(1),
  // What the photos show when it differs from the setup the user picked
  // (#3). Optional and soft: an unknown archetype is dropped, never a reason
  // to reject a plan the user waited a minute for.
  seenLayout: z.enum(ARCHETYPES).nullable().optional().catch(undefined),
  // The same question for a fridge's doors, soft for the same reason.
  seenSetup: z.enum(FRIDGE_SETUPS).nullable().optional().catch(undefined),
  spotted: spottedSchema,
  time: text().optional(),
  cost: text().optional(),
});

function issuesToStrings(zodError) {
  return zodError.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`);
}

/* The prompt's hard safety rules, in the numbers it states them in. Kept as
   named constants because the enforced-limits block in analyze-space quotes
   them back to the model from here: a rule the validator applies and the
   prompt describes differently is how three production plans were thrown away
   after the user had already waited out the analysis. */
export const KID_REACH_IN = 48;      // "must NEVER be placed below 48 inches"
export const YOUNG_KID_MAX_AGE = HOUSEHOLD_YOUNG_KID_MAX_AGE;  // "when kids ages 0-9 are present" (hazards.js)
/* The flags where "within a small child's reach" IS the danger, and so the
   only two the height rule applies to.

   The prompt used to name four — heavy, chemical, sharp, fragile — and
   enforcing that literally would have been worse than not enforcing it at all.
   A heavy bin is dangerous because a child pulls it DOWN on themselves, so it
   belongs at or below waist height; this app's own scenarios say exactly that
   ("Heavy bins go low so kids pull them out safely", "Heavy bins should always
   be on lower shelves to prevent injury"). A rule that forced heavy items
   above 48in to satisfy a child-safety check would have produced the plan that
   actually hurts somebody, on 12 of the 16 deterministic scenarios. The prompt
   now states the two rules separately, in opposite directions, and this is the
   half a validator can decide. */
export const HAZARD_ITEM_FLAGS = ['chemical', 'sharp'];

/* A row's height above the floor, using the same arithmetic the 3D viewer
   draws it with (js/three/scene.js: `y = H * (1 - frac)`). shelfYFracs
   measures DOWN from the top, which is the thing to get wrong here — reading
   it as height above the floor would put the bleach on the top shelf and
   pass. Duplicated rather than imported for the same reason as
   evenShelfFracs: this module is shared by the Deno edge function and the
   Node suite, neither of which can reach the browser bundle. */
function rowHeightIn(plan, row) {
  const fracs = plan.geometry.shelfYFracs;
  const frac = Array.isArray(fracs) ? Number(fracs[row.shelfIndex]) : NaN;
  if (!Number.isFinite(frac) || frac < 0 || frac > 1) return null;
  const height = Number(plan.geometry.height);
  if (!Number.isFinite(height) || height <= 0) return null;
  return height * (1 - frac);
}

const hazardsOn = (row) => (row.items || [])
  .filter((item) => (item.flags || []).some((f) => HAZARD_ITEM_FLAGS.includes(f)))
  .map((item) => item.name);

const kidItemsOn = (row) => (row.items || [])
  .filter((item) => (item.flags || []).includes('kid-frequent'))
  .map((item) => item.name);

/**
 * Business rules the prompt states but the model isn't guaranteed to follow:
 * the household safety contract, step count scaled to the chosen effort, no
 * two map rows claiming the same shelf, and product footprints that fit the
 * space the user actually measured.
 *
 * The safety half used to be one rule out of five — a flag set with no kids in
 * the household — while the prompt asked for four more in the imperative
 * ("must NEVER", "every safety-driven placement must"). Everything else was
 * left to model compliance, which is the one thing a validator exists not to
 * rely on, and the rules left unchecked were the ones about where the bleach
 * goes. What can be decided from the plan and the household is decided here;
 * what cannot is named in a comment rather than half-enforced.
 */
function checkInvariants(plan, context) {
  const errors = [];
  const household = context && context.household;
  const kids = (household && household.kids) || {};
  const pets = (household && household.pets) || {};
  const kidsPresent = kids.present === true;
  const petsPresent = pets.present === true;
  /* An age nobody gave is not evidence of an older child. The rule protects
     0-9s, and a household that said "kids" and skipped the ages gets it. */
  const ageYears = kids.ageYears;
  const youngKids = kidsPresent
    && (!ageYears || !Number.isFinite(Number(ageYears.min)) || Number(ageYears.min) <= YOUNG_KID_MAX_AGE);

  plan.map.forEach((row, i) => {
    const safety = row.safety || {};
    const where = `map[${i}] ("${row.level}")`;

    /* A flag is a claim about who is in the house. `lock-or-latch` is the one
       a pet household legitimately needs — the prompt tells the model a cat
       reaches ANY height, so a closed door is the only barrier that works —
       and rejecting every flag without kids made that instruction impossible
       to follow. `kid-safe` still means what it says. */
    if (safety.flag === 'kid-safe' && !kidsPresent) {
      errors.push(`${where}: safety flag "kid-safe" is set but no kids are present in the household`);
    } else if (safety.flag && !kidsPresent && !petsPresent) {
      errors.push(`${where}: safety flag "${safety.flag}" is set but this household has no kids and no pets`);
    }

    // "Every safety-driven placement must carry a plain-language safety.why."
    // A flagged row with no reason renders a badge and no explanation.
    if (safety.flag && !String(safety.why || '').trim()) {
      errors.push(`${where}: safety flag "${safety.flag}" has no safety.why; say in plain language why this placement is safer`);
    }

    /* "Heavy, chemical, sharp, or fragile items must NEVER be placed below 48
       inches when kids ages 0-9 are present, unless that zone is flagged
       lock-or-latch." The one rule in this file where being wrong is not a
       cosmetic problem, and it was not being checked at all. */
    if (youngKids && safety.flag !== 'lock-or-latch') {
      const hazards = hazardsOn(row);
      const heightIn = rowHeightIn(plan, row);
      if (hazards.length && heightIn !== null && heightIn < KID_REACH_IN) {
        errors.push(`${where}: ${hazards.map((n) => `"${n}"`).join(', ')} `
          + `${hazards.length === 1 ? 'is' : 'are'} flagged hazardous and this row sits about `
          + `${Math.round(heightIn)}in from the floor, within reach of a child aged ${YOUNG_KID_MAX_AGE} or under. `
          + `Move ${hazards.length === 1 ? 'it' : 'them'} above ${KID_REACH_IN}in, or flag this row "lock-or-latch" and say so in safety.why.`);
      }
    }

    /* "Kid-frequent items go on the lowest safe shelf so children can reach
       them without climbing." How low is a judgement, so what is checked is
       the plan contradicting itself: an item the plan says a child uses
       daily, on a row the same plan says is locked or deliberately out of
       reach. That is not a placement anyone can follow. */
    if (safety.flag === 'keep-high' || safety.flag === 'lock-or-latch') {
      const forKids = kidItemsOn(row);
      if (forKids.length) {
        errors.push(`${where}: ${forKids.map((n) => `"${n}"`).join(', ')} `
          + `${forKids.length === 1 ? 'is' : 'are'} flagged "kid-frequent" on a row flagged "${safety.flag}". `
          + `Kid-frequent items belong on the lowest safe shelf; move them, or drop the flag if this row is not restricted.`);
      }
    }
  });

  /* Deliberately NOT enforced: "with Limited reach, Avoid bending or
     Wheelchair user, daily-use items belong between 30 and 60 inches". The
     plan carries no marker for "daily-use" — `eye` is about eye level, not
     frequency — so every version of this check has to guess which items the
     rule is about, and a guess that throws away an 80-second analysis is
     worse than the rule going unchecked. It stays a prompt instruction until
     the contract carries the fact it needs. */

  const seenShelves = new Map();
  plan.map.forEach((row, i) => {
    if (row.shelfIndex < 0 || row.shelfIndex >= plan.geometry.shelfCount) {
      errors.push(`map[${i}] ("${row.level}"): shelfIndex ${row.shelfIndex} is out of range for shelfCount ${plan.geometry.shelfCount}`);
    }
    if (seenShelves.has(row.shelfIndex)) {
      errors.push(`map[${i}] ("${row.level}") duplicates shelfIndex ${row.shelfIndex} already used by map[${seenShelves.get(row.shelfIndex)}] ("${plan.map[seenShelves.get(row.shelfIndex)].level}"); merge these into one row`);
    } else {
      seenShelves.set(row.shelfIndex, i);
    }
  });

  // shelfYFracs is not checked here: it is repaired in validatePlan instead.
  // See normalizeShelfYFracs for why rejecting a plan over it was wrong.

  if (plan.layout && plan.layout.sections) {
    const sectionSeen = new Set();
    for (const sec of plan.layout.sections) {
      for (const r of sec.rows) {
        if (r >= plan.geometry.shelfCount) {
          errors.push(`layout.section "${sec.id}": row ${r} >= shelfCount ${plan.geometry.shelfCount}`);
        }
        if (sectionSeen.has(r)) {
          errors.push(`layout.section "${sec.id}": row ${r} appears in multiple sections`);
        }
        sectionSeen.add(r);
      }
    }
  }

  const [minSteps, maxSteps] = stepRangeFor(context);
  if (plan.steps.length < minSteps || plan.steps.length > maxSteps) {
    // The label is printed only when it is one of ours: this message goes
    // back to the model as a trusted correction turn.
    const forWhom = effortUntouched(context)
      ? 'an effort left on the preselection (the general range applies)'
      : `effort "${knownEffort(context) ? context.effort : 'unspecified'}"`;
    errors.push(`steps: expected ${minSteps}-${maxSteps} steps for ${forWhom}, got ${plan.steps.length}`);
  }

  /* Step COUNT was checked above and step LENGTH was not, so a model that
     ignored the 8-word ask shipped a plan that validated and then rendered
     three lines deep next to its animation. Checked per step and reported per
     step, so the retry is told which one to shorten rather than being handed
     "the steps are too long" for a list of nine. */
  plan.steps.forEach((step, i) => {
    const task = wordCount(step.task);
    if (task > STEP_TASK_MAX_WORDS) {
      errors.push(`steps[${i}].task is ${task} words ("${step.task}"); the limit is ${STEP_TASK_MAX_WORDS}. Rewrite it as an instruction that starts with a verb and stops.`);
    }
    const why = wordCount(step.why);
    if (why > STEP_WHY_MAX_WORDS) {
      errors.push(`steps[${i}].why is ${why} words ("${step.why}"); the limit is ${STEP_WHY_MAX_WORDS}. One short sentence.`);
    }
  });

  /* A plan that tells you to buy something must say WHAT to buy.

     A live plan instructed turntables, can risers and airtight containers
     across four steps and returned productNeeds: [] — so the shopping list was
     empty and the Cost tile read "$0" over a checklist that cannot be done for
     $0. The user had said they were open to buying; they were told to buy and
     handed no list. Nothing in the schema made those two halves agree.

     Deliberately narrow. This rejects a plan and costs the user a retry, so it
     only fires on nouns you cannot improvise: a turntable is a purchase, while
     a "bin", a "basket" or a label is something a household may well already
     own, and demanding a product entry for those would reject good plans. A
     step that names the thing as already present is not a purchase either. */
  const BUYABLE = [
    [/\bturntables?\b|\blazy susans?\b/i, 'turntable', ['turntable']],
    [/\bcan risers?\b|\bshelf risers?\b|\brisers?\b/i, 'can-riser or shelf-riser', ['can-riser', 'shelf-riser']],
    [/\bairtight containers?\b/i, 'airtight-container', ['airtight-container']],
    [/\bdoor racks?\b/i, 'door-rack', ['door-rack']],
    [/\bhook racks?\b/i, 'hook-rack', ['hook-rack']],
    [/\bdrawer (?:organizer|divider)s?\b/i, 'drawer-organizer', ['drawer-organizer']],
  ];
  const ALREADY_OWNED = /\bexisting\b|\balready\b|\byou (?:have|own)\b|\byour own\b/i;
  /* Mirrors analyze-space: the wizard PRESELECTS "Use what I have", so the
     answer is only a constraint once the user has touched the step. `=== false`
     rather than a falsy check, because a client built before the flag existed
     sends nothing and has to keep the meaning it was built against. Without
     this the validator enforced a rule the prompt had stopped stating — the
     two halves of one answer, disagreeing again. */
  const ctx = context || {};
  const usesWhatTheyHave = ctx.shopping === 'Use what I have' && ctx.shoppingTouched !== false;

  /* A plan that tells you to buy something must say WHAT to buy.

     This used to run only when productNeeds was ENTIRELY empty, so one entry
     bought silence for every other purchase in the plan: a list holding a
     label set, over steps instructing turntables and risers, passed — and the
     Cost tile added up the labels while the checklist could not be done
     without the rest. The check is per-noun now, against the types actually
     listed.

     Still deliberately narrow. It rejects a plan and costs the user a retry,
     so it only fires on nouns you cannot improvise: a turntable is a purchase,
     while a "bin", a "basket" or a label is something a household may well
     already own, and demanding an entry for those would reject good plans. A
     step that names the thing as already present is not a purchase either. */
  const listedTypes = new Set((plan.productNeeds || []).map((n) => n.type));
  /* An organizer the user confirmed they already own (the photo read's
     containers, kept or edited on the organizers step) is not a purchase.
     A step "Put spices on the turntable" in a home that has one used to
     fail this check unless the model wrote "existing", and the retry's
     easiest fix was to add a turntable to productNeeds: the validator
     itself was buying the user a second one. */
  const ownedTypes = new Set((Array.isArray(context && context.owned) ? context.owned : [])
    .filter((o) => o && typeof o.type === 'string' && (Number(o.count) || 1) > 0).map((o) => o.type));
  if (!usesWhatTheyHave) {
    const named = [];
    for (const step of plan.steps) {
      const text = `${step.task || ''}`;
      if (ALREADY_OWNED.test(text)) continue;
      for (const [re, label, types] of BUYABLE) {
        if (!re.test(text)) continue;
        if (types.some((t) => listedTypes.has(t) || ownedTypes.has(t))) continue;
        if (!named.some((n) => n.label === label)) named.push({ label, task: step.task });
      }
    }
    if (named.length) {
      errors.push(`${named.length === 1 ? 'a step tells' : 'steps tell'} the user to buy things that productNeeds does not list: `
        + named.map((n) => `"${n.task}" needs ${n.label}`).join('; ')
        + '. Add an entry to productNeeds for each, or rewrite the step to work with what is already in the space.');
    }
  } else if ((plan.productNeeds || []).length) {
    /* The other half of the same answer, and it was enforced nowhere: the
       prompt requires an EMPTY productNeeds from someone who chose to use
       only what they already own, and a plan that returns one anyway puts a
       shopping list under a report that promises every step works with what
       is already in the space. */
    errors.push(`productNeeds has ${plan.productNeeds.length} `
      + `${plan.productNeeds.length === 1 ? 'entry' : 'entries'} (${[...listedTypes].join(', ')}), `
      + 'but this user chose to use only what they already have. Return an empty productNeeds array '
      + 'and write every step to work with containers already in the space.');
  }

  /* The deepest surface the layout has. For every archetype but one that is
     its shelf. A rod closet's floor is the whole closet, so a bin for the
     floor may be as deep as the closet; what sits on its 14-inch shelf was
     already trimmed to it in trimClosetShelfNeeds, not rejected here. */
  const shelfDepth = usableShelfDepth(plan.layout && plan.layout.type, context && context.dims, 'floor');
  if (shelfDepth) {
    (plan.productNeeds || []).forEach((need, i) => {
      if (need.maxDims && need.maxDims.d_in > shelfDepth - 0.5 + 1e-6) {
        errors.push(`productNeeds[${i}] ("${need.type}"): maxDims.d_in ${need.maxDims.d_in} does not fit the ${shelfDepth}in usable shelf depth minus 0.5in clearance`);
      }
    });
  }

  return errors;
}

/* For most archetypes the measured depth IS the shelf depth. For a walk-in or
   an L-run it is not: the user measured a ROOM, so d_in is 72 inches of floor
   while the shelving along its walls is 8 to 18 inches deep. Checking product
   depth against the room let a 20-inch bin pass for a shelf that could never
   hold it, and the same number drove the 3D view, which rendered organizers
   straight through the shelf they sat on.

   The two formulas mirror js/three/layouts/walkin-u.js and l-run.js, which are
   what the viewer actually builds; keep them in step. Duplicated rather than
   imported for the same reason as evenShelfFracs below — this module is shared
   by the Deno edge function and the Node test suite, neither of which can
   reach the browser bundle. */
const ROOM_SHAPED_ARCHETYPES = { 'walkin-u': 0.2, 'l-run': 0.22 };

/* A closet with a hanging rod is measured door to back wall, mostly hanging
   space; the shelf over the rod is 14 inches deep, or the closet's own depth
   when that is less, and the floor under the clothes is the whole closet.
   Mirrors rodClosetDepth in js/three/roomBoards.js, which the 3D builder
   draws from and js/catalog.js judges by; a test holds them equal. The third
   argument is the surface: 'floor', or anything else for a shelf. Only this
   archetype reads it. */
export const CLOSET_SHELF_IN = 14;

export function usableShelfDepth(archetype, dims, surface) {
  const depth = Number(dims && dims.d_in) || 0;
  if (!depth) return 0;
  if (archetype === 'closet-rod') return surface === 'floor' ? depth : Math.min(depth, CLOSET_SHELF_IN);
  const factor = ROOM_SHAPED_ARCHETYPES[archetype];
  if (!factor) return depth;
  const width = Number(dims && dims.w_in) || depth;
  /* The builders' formula in full, 14-inch floor included: a 4-foot walk-in
     is drawn with 14-inch shelving, and this used to cap the model's
     maxDims at 9.6 for the same room, so the catalog pick and the viewer
     disagreed about every bin in it. js/catalog.js shelfDepthFor is the same
     expression; a test holds the two equal. */
  const smallest = Math.min(width, depth);
  return Math.max(8, Math.min(18, Math.max(14, smallest * factor), smallest * 0.5));
}

/* A "spotted" chip is something the user taps to give a place in the plan,
   so it has to say what the thing is. A live plan returned "Red item bottom
   right": a color, a word that means nothing, and a place. With those taken
   away there is no name left, and a chip nobody can act on is dropped, the
   same way a bad row index is. Deliberately narrow, so a real thing is never
   lost to it: "Orange" is a fruit and "Light" a lamp, so neither word is on
   the color list, and anything with one other word in it survives ("Black
   bag", "Floor mat", "Shoes on the floor"). */
const SPOTTED_FILLER = new Set([
  // words that stand in for a name
  'item', 'items', 'thing', 'things', 'object', 'objects', 'stuff', 'something',
  'unknown', 'unidentified', 'misc', 'miscellaneous', 'other', 'assorted', 'various',
  // colors
  'red', 'blue', 'green', 'yellow', 'black', 'white', 'pink', 'purple', 'brown',
  'grey', 'gray', 'dark', 'colored', 'coloured',
  // places
  'top', 'bottom', 'left', 'right', 'upper', 'lower', 'middle', 'center', 'centre',
  'corner', 'front', 'back', 'side', 'shelf', 'floor', 'wall', 'door',
  'near', 'behind', 'above', 'below', 'under', 'beside', 'next',
  // joining words
  'on', 'in', 'at', 'the', 'a', 'an', 'of', 'to', 'by', 'and', 'or', 'with',
]);
export function namesAThing(name) {
  return String(name == null ? '' : name).toLowerCase().split(/[^a-z0-9]+/)
    .some((word) => word && !SPOTTED_FILLER.has(word));
}

/* A rod closet's shelf is shallower than the closet (usableShelfDepth), and
   the prompt says so. A need the plan puts on a shelf row and sizes deeper
   than that shelf is trimmed to it here, not rejected: the right number is
   known, the client already searches at the tighter of the two
   (js/catalog.js fitFor), and a rejection would spend the user's analysis to
   ask the model for a number this function can write itself. Only a need
   whose targetZone names a row the plan marked "shelf" is touched. One for
   the floor, or one that names no row, keeps what the model gave it and is
   held to the closet's own depth in checkInvariants. */
const zoneText = (v) => String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function rowNamedBy(plan, target) {
  const t = zoneText(target);
  if (!t) return null;
  return plan.map.find((row) => {
    const text = zoneText(`${row.level} ${row.zone}`);
    return text && (text.includes(t) || t.includes(text));
  }) || null;
}
function trimClosetShelfNeeds(plan, context) {
  if (!plan.layout || plan.layout.type !== 'closet-rod') return;
  const dims = context && context.dims;
  const shelf = usableShelfDepth('closet-rod', dims, 'shelf');
  if (!shelf || shelf >= usableShelfDepth('closet-rod', dims, 'floor')) return;
  const cap = shelf - 0.5;
  for (const need of plan.productNeeds || []) {
    if (!need.maxDims || !(need.maxDims.d_in > cap)) continue;
    const row = rowNamedBy(plan, need.targetZone);
    if (row && row.surface === 'shelf') need.maxDims.d_in = cap;
  }
}

/* The optional fields are soft at the schema and repaired here: a row index
   the map does not have is dropped, lists are deduped and capped, and a field
   left with nothing in it is removed rather than left empty, which is the
   shape the client's normalizeAi expects (absent, not empty). */
const UNIT_LAYOUTS = new Set(['fridge', 'drawer-bank', 'under-bed']);

function repairOptionalFields(plan, context) {
  const count = plan.geometry.shelfCount;
  const validRow = (r) => Number.isInteger(r) && r >= 0 && r < count;
  for (const step of plan.steps) {
    const rows = Array.isArray(step.rows) ? [...new Set(step.rows.filter(validRow))].slice(0, STEP_ROWS_MAX) : [];
    if (rows.length) step.rows = rows; else delete step.rows;
    if (typeof step.goal === 'string' && step.goal.trim()) step.goal = step.goal.trim(); else delete step.goal;
  }
  // With no confirmed list the scope is the photos and the prompt says
  // spotted stays empty; a list sent anyway is dropped, not a rejection.
  const seenSpotted = new Set();
  const spotted = (listConfirmed(context) && Array.isArray(plan.spotted) ? plan.spotted : [])
    .filter((s) => s && typeof s.name === 'string' && s.name.trim())
    .filter((s) => namesAThing(s.name))
    .map((s) => ({ name: s.name.trim(), row: validRow(s.row) ? s.row : null }))
    .filter((s) => { const k = s.name.toLowerCase(); if (seenSpotted.has(k)) return false; seenSpotted.add(k); return true; })
    .slice(0, SPOTTED_MAX);
  if (spotted.length) plan.spotted = spotted; else delete plan.spotted;
  if (plan.seenLayout == null) delete plan.seenLayout;
  if (plan.seenSetup == null) delete plan.seenSetup;
  /* A fridge, a drawer bank and under-bed drawers are one piece of furniture.
     The first real fridge plan put wall:left and wall:right on its two door
     rows, and the report read two walls as a room. The prompt says walls are
     for multi-wall spaces; here a wall on a single unit is dropped, never a
     rejection. */
  const singleUnit = plan.layout && UNIT_LAYOUTS.has(plan.layout.type);
  for (const row of plan.map) {
    if (row.wall == null || singleUnit) delete row.wall;
    if (!Number.isInteger(row.tier) || row.tier < 0 || singleUnit) delete row.tier;
  }
  if (plan.layout && Array.isArray(plan.layout.sections)) {
    for (const sec of plan.layout.sections) if (sec.place === undefined) delete sec.place;
  }
}

/* Cleaning products, medicine and blades the model put in "spotted" instead
   of on the map. The prompt says a chemical or sharp thing it can see is
   always placed, whatever the contents list says, but a real plan for a home
   with a toddler (2026-12-12) listed "Cleaning and medicine bottles" and "Pet
   medication syringes" as seen on the kids' bottom shelf and planned neither,
   so the plan left them where a child could reach them and said nothing.

   Repaired rather than rejected: the right move is known, and a rejection
   would spend the user's analysis to ask for it. Each one goes onto the
   highest row that holds nothing a child uses daily, flagged so the safety
   rules check it. With a young child and no row above the reach line, that
   row is flagged lock-or-latch, which the household rules accept. Runs before
   repairOptionalFields, which drops "spotted" entirely when there is no
   confirmed list, so the hazard is placed either way. Narrow on purpose:
   cooking spray is food. */
export function placeSpottedHazards(plan, context = {}) {
  if (!Array.isArray(plan.spotted) || !plan.spotted.length || !plan.map.length) return;
  const household = (context && context.household) || {};
  const kids = household.kids || {};
  const kidsPresent = kids.present === true;
  const petsPresent = (household.pets || {}).present === true;
  const ageYears = kids.ageYears;
  const youngKids = kidsPresent
    && (!ageYears || !Number.isFinite(Number(ageYears.min)) || Number(ageYears.min) <= YOUNG_KID_MAX_AGE);
  const kept = [];
  for (const s of plan.spotted) {
    const flag = s && typeof s.name === 'string' ? hazardFlagFor(s.name) : null;
    if (!flag) { kept.push(s); continue; }
    const candidates = plan.map.filter((row) => !kidItemsOn(row).length
      && !(row.safety && row.safety.flag === 'kid-safe'));
    if (!candidates.length) { kept.push(s); continue; }
    const height = (row) => { const h = rowHeightIn(plan, row); return h === null ? -row.shelfIndex : h; };
    const row = candidates.reduce((best, r) => (height(r) > height(best) ? r : best), candidates[0]);
    const name = s.name.trim();
    row.items = Array.isArray(row.items) ? row.items : [];
    if (!row.items.some((it) => it && String(it.name).toLowerCase() === name.toLowerCase())) {
      row.items.push({ name, size: 's', flags: [flag] });
    }
    row.safety = row.safety || { flag: null, why: null };
    const reach = rowHeightIn(plan, row);
    if (youngKids && reach !== null && reach < KID_REACH_IN && row.safety.flag !== 'lock-or-latch') {
      row.safety.flag = 'lock-or-latch';
      row.safety.why = 'Cleaning products and medicine go here behind a latch, out of a child\'s reach.';
    } else if ((kidsPresent || petsPresent) && !row.safety.flag) {
      row.safety.flag = 'keep-high';
      row.safety.why = 'Cleaning products and medicine sit up here, out of reach.';
    }
  }
  plan.spotted = kept;
}

/* A step that takes something OFF a level, while the map still lists it on
   that level, is a plan arguing with itself: a real tidy-pantry plan said
   "Move paper towels out of eye level" over an eye-level row whose zone and
   items still read "Paper towels". The prompt already forbids it ("a row never
   lists an item a step moves off that row"); rejecting for it would cost the
   user the analysis over something we can put right, so the row loses the
   thing the step removes.

   Deliberately narrow, because a wrong repair deletes a real placement: only
   a task that starts with a verb of removal, names the thing, then "out of",
   "off" or "away from", and names no destination ("to", "onto", "into"),
   since a step with a destination may list the destination among its rows.
   Only the rows the step names are touched. A row keeps at least one item
   and one zone entry. */
const REMOVAL = /^(?:move|take|pull|clear|get)\s+(?:the\s+|all\s+|any\s+)?(.+?)\s+(?:out of|off of|off|away from)\b(.*)$/i;
const DESTINATION = /\b(?:to|onto|into)\b/i;
const thingKey = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ')
  .split(/\s+/).filter(Boolean).map((w) => (w.length > 3 ? w.replace(/s$/, '') : w)).join(' ');
const samePhrase = (a, b) => !!a && !!b && (a === b || ` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `));

export function dropItemsMovedOff(plan) {
  for (const step of plan.steps || []) {
    const m = REMOVAL.exec(String(step.task || '').trim());
    if (!m || DESTINATION.test(m[2]) || !Array.isArray(step.rows)) continue;
    const thing = thingKey(m[1]);
    if (!thing) continue;
    for (const r of step.rows) {
      const row = (plan.map || []).find((x) => x.shelfIndex === r);
      if (!row) continue;
      if (Array.isArray(row.items) && row.items.length > 1) {
        const kept = row.items.filter((it) => !samePhrase(thingKey(it && it.name), thing));
        if (kept.length) row.items = kept;
      }
      const parts = String(row.zone || '').split(' · ');
      if (parts.length > 1) {
        const kept = parts.filter((p) => !samePhrase(thingKey(p), thing));
        if (kept.length) row.zone = kept.join(' · ');
      }
    }
  }
}

/* The floor is one level. The map is a vertical list, so three floor zones
   side by side ("Floor: left", "Floor: center", "Floor: right") returned as
   three rows become three stacked levels: the benchmark's cropped pantry
   photo (C03, run 2) came back that way from the production model, with
   shelfYFracs [0.05, 0.45, 0.55, 0.55, 0.55]. Those fracs are not increasing,
   so normalizeShelfYFracs spaced the five rows evenly and the 3D view drew
   two of the floor zones as raised boards 32 and 19 inches up, under a rice
   bag and a case of glass bottles.

   Repaired rather than rejected: the right shape is known from the plan
   itself. For a single unit (no row on a wall), every row whose surface is
   "floor" becomes one row, the last one, holding all their items and zone
   parts; every row reference (steps, layout sections, spotted, a product's
   targetZone) follows the new numbering. Skipped when the floor rows carry
   different safety flags, because merging them would have to pick one, and
   when the row indexes are not a clean 0..n-1, which checkInvariants rejects
   on its own. Multi-wall spaces keep their per-wall floor rows: the 3D
   builder places those by wall. */
const FLOOR_SPOT = /^\s*floor\b\s*[:\-,]?\s*/i;
/* A zone is a title, so the merged one keeps the first few parts. Every part
   still names something on the row; the rest of the items stay listed. */
const FLOOR_ZONE_PARTS = 4;
export function mergeFloorRows(plan) {
  const map = plan.map || [];
  if (map.some((r) => r.wall != null)) return;
  const n = map.length;
  const indexes = map.map((r) => r.shelfIndex);
  if (new Set(indexes).size !== n || indexes.some((i) => !Number.isInteger(i) || i < 0 || i >= n)) return;
  const byIndex = [...map].sort((a, b) => a.shelfIndex - b.shelfIndex);
  const floors = byIndex.filter((r) => r.surface === 'floor');
  if (!floors.length) return;
  if (floors.length === 1 && floors[0].shelfIndex === n - 1) return;
  const flagOf = (r) => (r.safety && r.safety.flag) || null;
  if (floors.some((r) => flagOf(r) !== flagOf(floors[0]))) return;

  const others = byIndex.filter((r) => r.surface !== 'floor');
  const remap = new Map();
  others.forEach((r, i) => remap.set(r.shelfIndex, i));
  const floorIndex = others.length;
  floors.forEach((r) => remap.set(r.shelfIndex, floorIndex));

  const oldFracs = Array.isArray(plan.geometry.shelfYFracs) ? plan.geometry.shelfYFracs : [];
  const fracAt = (i) => Number(oldFracs[i]);
  const levels = floors.map((r) => String(r.level || '').trim());
  const oldLevels = new Set(levels.map((l) => l.toLowerCase()));
  const parts = [];
  for (const r of floors) {
    for (const p of String(r.zone || '').split(' · ').map((s) => s.trim()).filter(Boolean)) {
      if (!parts.some((q) => q.toLowerCase() === p.toLowerCase())) parts.push(p);
    }
  }
  const first = floors[0];
  const whys = floors.map((r) => r.safety && r.safety.why).filter(Boolean);
  const merged = {
    ...first,
    level: floors.length > 1 && levels.every((l) => FLOOR_SPOT.test(l)) ? 'Floor' : levels[0] || 'Floor',
    zone: parts.slice(0, FLOOR_ZONE_PARTS).join(' · ') || first.zone,
    eye: floors.some((r) => r.eye === true) || undefined,
    shelfIndex: floorIndex,
    safety: { flag: flagOf(first), why: whys.length ? [...new Set(whys)].join(' ') : (first.safety && first.safety.why) || null },
    items: floors.flatMap((r) => (Array.isArray(r.items) ? r.items : [])),
  };
  if (merged.eye === undefined) delete merged.eye;
  if (!floors.some((r) => Array.isArray(r.items))) delete merged.items;

  others.forEach((r) => { r.shelfIndex = remap.get(r.shelfIndex); });
  plan.map = [...others, merged];

  /* The model's own fracs for the rows that stay, and the floor at the
     bottom. A list that still is not increasing is spaced evenly by
     normalizeShelfYFracs, exactly as before. */
  if (oldFracs.length === n) {
    plan.geometry.shelfYFracs = [...others.map((r) => fracAt(indexes[map.indexOf(r)])), 1];
  }
  const re = (i) => (remap.has(i) ? remap.get(i) : i);
  for (const step of plan.steps || []) {
    if (Array.isArray(step.rows)) step.rows = [...new Set(step.rows.map(re))];
  }
  if (plan.layout && Array.isArray(plan.layout.sections)) {
    for (const sec of plan.layout.sections) sec.rows = [...new Set(sec.rows.map(re))];
  }
  if (Array.isArray(plan.spotted)) {
    for (const s of plan.spotted) if (s && Number.isInteger(s.row)) s.row = re(s.row);
  }
  for (const need of plan.productNeeds || []) {
    if (oldLevels.has(String(need.targetZone || '').trim().toLowerCase())) need.targetZone = merged.level;
  }
}

/* Row heights, two ways, because the plan's own number is not always the
   room's. shelfYFracs is one list for the whole plan, and for a multi-wall
   space the prompt has the model restart it on every wall, which
   normalizeShelfYFracs then replaces with even spacing across ALL rows: the
   top shelf of the third wall comes out near the floor. The 3D builder
   draws each wall's rows over the same boards, top to bottom
   (js/three/roomBoards.js roomPlanFor), so a wall-based estimate follows it.

   `low` is the smaller of the two estimates, which a rule that needs a thing
   OUT of reach reads, so it holds whichever reading is right (including the
   validator's own, so a repair never lands a hazard where checkInvariants
   would then reject it). `drawn` is the height the 3D view will show: the
   wall estimate in a multi-wall space, the plan's own number in a unit.
   Overhead and "can a child reach it" read `drawn`, since a wrong reading
   there moves a snack off the shelf a child actually uses. For a single
   unit all three are the same number. */
const FLOOR_LIKE = (r) => r.surface === 'floor' || r.wall === 'floor';
export function rowHeights(plan) {
  const low = new Map();
  const high = new Map();
  const H = Number(plan.geometry && plan.geometry.height) || 0;
  const multiWall = (plan.map || []).some((r) => r.wall != null && r.wall !== 'floor');
  const wallEst = new Map();
  if (multiWall && H > 0) {
    const groups = new Map();
    for (const r of plan.map) {
      if (FLOOR_LIKE(r)) { wallEst.set(r, 0); continue; }
      const k = r.wall == null ? '' : r.wall;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    const top = H * 0.9;
    const bottom = Math.min(6, top);
    for (const rows of groups.values()) {
      rows.sort((a, b) => a.shelfIndex - b.shelfIndex);
      const k = rows.length;
      rows.forEach((r, t) => wallEst.set(r, k === 1 ? Math.min(60, top) : bottom + (top - bottom) * (1 - t / (k - 1))));
    }
  }
  const drawn = new Map();
  for (const r of plan.map || []) {
    const byFrac = FLOOR_LIKE(r) ? 0 : rowHeightIn(plan, r);
    const byWall = wallEst.has(r) ? wallEst.get(r) : null;
    const known = [byFrac, byWall].filter((v) => v !== null && Number.isFinite(v));
    low.set(r, known.length ? Math.min(...known) : null);
    high.set(r, known.length ? Math.max(...known) : null);
    drawn.set(r, byWall !== null ? byWall : byFrac);
  }
  return { low, high, drawn };
}

/* Move one item between rows and keep the titles honest: the source row's
   zone loses a part that named only the moved thing (keeping at least one),
   the receiving row's zone gains it. Shared by every repair that relocates
   something, so a moved item cannot stay named on the shelf it left. */
const moved = new WeakMap();   // row -> { out: names, in: names }, for retitleMovedRows
function moveItem(item, from, to) {
  from.items = (from.items || []).filter((it) => it !== item);
  if (!Array.isArray(to.items)) to.items = [];
  to.items.push(item);
  for (const [row, side] of [[from, 'out'], [to, 'in']]) {
    if (!moved.has(row)) moved.set(row, { out: [], in: [] });
    moved.get(row)[side].push(item.name);
  }
  const key = thingKey(item.name);
  const parts = String(from.zone || '').split(' · ');
  const names = (p) => samePhrase(thingKey(p), key);
  const stays = parts.filter((p) => !names(p));
  if (stays.length && stays.length < parts.length) {
    const has = String(to.zone || '').split(' · ').filter(Boolean);
    for (const p of parts.filter(names)) if (!has.some((q) => q.toLowerCase() === p.toLowerCase())) has.push(p);
    to.zone = has.join(' · ');
    from.zone = stays.join(' · ');
  }
}

/* After every repair has moved what it moves: a zone title names what is on
   its row. moveItem keeps at least one part, so the LAST part naming a moved
   thing used to stay: a real L-shaped replay left "Canned goods" over a top
   shelf the cans had left, and "Cleaners" over a floor the bleach had left.
   For each row a repair touched, a part is dropped when it named something
   that moved out (or is a hazard word with no hazard left on the row) and
   names nothing still there; an emptied title is rebuilt from what the row
   holds, or "Flexible space". Rows no repair touched are left as the model
   wrote them. */
function retitleMovedRows(plan) {
  for (const row of plan.map || []) {
    const m = moved.get(row);
    if (!m) continue;
    moved.delete(row);
    const present = (row.items || []).map((it) => thingKey(it && it.name));
    const hazardLeft = (row.items || []).some((it) => it && ((it.flags || []).some((f) => HAZARD_ITEM_FLAGS.includes(f)) || hazardFlagFor(it.name)));
    const namesPresent = (p) => present.some((k) => samePhrase(thingKey(p), k) || sharesWord(thingKey(p), k));
    const namedOut = (p) => m.out.some((n) => samePhrase(thingKey(p), thingKey(n)) || sharesWord(thingKey(p), thingKey(n)))
      || (!!hazardFlagFor(p) && !hazardLeft);
    const parts = String(row.zone || '').split(' · ').map((p) => p.trim()).filter(Boolean);
    const kept = parts.filter((p) => namesPresent(p) || !namedOut(p));
    for (const n of m.in) if (!kept.some((p) => samePhrase(thingKey(p), thingKey(n)) || sharesWord(thingKey(p), thingKey(n)))) kept.push(n);
    const fromItems = (row.items || []).slice(0, 3).map((it) => it.name);
    row.zone = (kept.length ? kept : fromItems).join(' · ') || 'Flexible space';
    row.why = rewhy(row.why, namedOut, namesPresent, fromItems);
    if (row.safety && row.safety.why) {
      // A badge's reason keeps a sentence when every one named a mover:
      // a flagged row with no why is rejected (checkInvariants).
      const next = rewhy(row.safety.why, namedOut, namesPresent, []);
      if (next) row.safety.why = next;
    }
  }
}

/* A row's reason after things moved off it. The 12-14 live pantry kept "The
   slow cooker is heavy and rarely used, so it lives up here" over a top
   shelf the slow cooker had left. Each sentence that names something that
   moved out, and nothing still on the row, is dropped; a reason left empty
   says what the row now holds, or nothing when it holds nothing. */
function rewhy(why, namedOut, namesPresent, holds) {
  const text = String(why || '').trim();
  if (!text) return why;
  const sentences = text.match(/[^.!?]+[.!?]*/g) || [text];
  const stale = (s) => {
    const words = thingKey(s).split(' ').filter((w) => w.length >= 4 && !STEP_FILLER.has(w));
    const mentions = (pred) => words.some((w) => pred(w));
    return mentions((w) => namedOut(w)) && !mentions((w) => namesPresent(w));
  };
  const kept = sentences.filter((s) => !stale(s)).map((s) => s.trim()).filter(Boolean);
  if (kept.length === sentences.length) return why;
  if (kept.length) return kept.join(' ');
  return holds.length ? `Holds ${lowerFirst(listOfNames(holds))}.` : '';
}
const sharesWord = (a, b) => {
  const words = (t) => String(t).split(' ').filter((w) => w.length >= 4 && !STEP_FILLER.has(w));
  const bw = new Set(words(b));
  return words(a).some((w) => bw.has(w));
};

/* After a move: every step that worked on the old row and names the thing
   also names the new row, and a step that sends it back to the old row by
   name is rewritten (retargetSteps). */
function followMoves(plan, notes) {
  for (const n of notes) {
    const key = thingKey(n.name);
    for (const step of plan.steps || []) {
      if (!Array.isArray(step.rows) || !step.rows.includes(n.from.shelfIndex)) continue;
      if (step.rows.includes(n.to.shelfIndex) || step.rows.length >= STEP_ROWS_MAX) continue;
      const task = thingKey(step.task);
      if (key.split(' ').some((w) => w.length >= 3 && !STEP_FILLER.has(w) && ` ${task} `.includes(` ${w} `))) step.rows.push(n.to.shelfIndex);
    }
  }
  retargetSteps(plan, notes);
}

function addSafetyNotes(plan, lines) {
  const have = Array.isArray(plan.safetyNotes) ? plan.safetyNotes : [];
  const fresh = lines.filter((l) => !have.includes(l));
  if (fresh.length) plan.safetyNotes = [...fresh, ...have];
}

const listOfNames = (names) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/* Nothing heavy or breakable sits overhead, in any household.

   The benchmark's cropped pantry photo (C03) came back from the production
   model, in two runs out of two, with "Bottles and jars" flagged fragile on
   the top shelf of a 72-inch pantry, over an eye-level row it had marked
   itself. A glass jar that slips from over your head breaks on you, whoever
   lives in the house.

   Overhead is decided two ways, so the repair does not depend on the model
   marking an eye-level row: a row above the wall's eye row, or a row whose
   height is over OVERHEAD_IN. A wall with no eye row takes the highest row
   at or under EYE_IN as its eye row; this used to skip the wall entirely, so
   a plan that forgot the marker kept its cans on the top shelf. Heavy by
   name counts as well as by flag (hazards.js heavyByName).

   Repaired rather than rejected: each such item moves down to a row at or
   below eye level on the same wall. Heavy items, and every item when young
   children live there, go to the lowest suitable row; a breakable that is
   not heavy goes to the eye-level row. A chemical or sharp thing in a home
   with a child or a pet (or a home nobody described) moves only to a row
   still well out of reach (HAZARD_MOVE_MIN_IN), and otherwise stays high:
   lowering it would trade one danger for another. Rods, doors, pegboards,
   hooks and drawers never receive a moved item. */
const RECEIVING_SURFACES = new Set(['shelf', 'floor', 'worktop']);
const WAIST_IN = 36;
export const EYE_IN = 60;
export const OVERHEAD_IN = 66;
export const HAZARD_MOVE_MIN_IN = 54;
const STEP_FILLER = new Set(['and', 'the', 'for', 'with', 'all', 'box', 'bag', 'set']);

const lowerFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
/* A level's place without what it is for: "Middle shelf: leftovers" is the
   middle shelf inside a sentence. "Left wall: middle shelf" names the place
   after the colon, so it is kept whole. */
const placeName = (level) => {
  const [head] = String(level || '').split(':');
  return /\b(?:shel(?:f|ves)|drawers?|racks?|floor|level)\b/i.test(head) ? head.trim() : String(level || '').trim();
};

/* A step that sends a moved item back where it came from. The live run on a
   real pantry (12-14) put the slow cooker on the top shelf; the overhead
   repair moved it down and said so in safetyNotes, and step 4 still read
   "Move the slow cooker and small appliances to the top shelf", so the plan
   told the user to do the one thing its own safety note had just undone.

   Per step, not per item, so one instruction naming several moved things is
   rewritten once and agrees with all of them: a task that names a moved
   item and sends it "to", "onto", "on" or "up to" the row it left, by that
   row's level name ("the top shelf" / "up high" for a wall's top row, "the
   floor" for a floor row), gets the new row's level, or "the lower shelves"
   / "the upper shelves" when the things it names went to different rows. A
   task that also names something still on the old row is right about that
   thing and is left alone; nothing else in the task changes, so it stays
   inside the word limit it already met. */
const escapeRe = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function retargetSteps(plan, notes) {
  const placesOf = (n) => {
    const wallRows = (plan.map || []).filter((r) => (r.wall == null ? '' : r.wall) === (n.from.wall == null ? '' : n.from.wall));
    const isTop = wallRows.every((r) => r.shelfIndex >= n.from.shelfIndex);
    const places = [String(n.from.level || '').trim()].filter(Boolean).map(escapeRe);
    if (isTop) places.push('top shelf', 'highest shelf');
    if (n.from.surface === 'floor') places.push('floor');
    return { places, isTop };
  };
  for (const step of plan.steps || []) {
    const task = String(step.task || '');
    const t = thingKey(task);
    const names = (w) => ` ${t} `.includes(` ${w} `);
    const hits = [];
    for (const n of notes) {
      const words = thingKey(n.name).split(' ').filter((w) => w.length >= 3 && !STEP_FILLER.has(w));
      /* "Put cleaners on the floor" is about the bleach that moved off the
         floor, though it never names it: a hazard word in the task covers
         every hazard that moved. */
      const byCategory = !!hazardFlagFor(task) && !!hazardFlagFor(n.name);
      if (!words.some(names) && !byCategory) continue;
      const { places, isTop } = placesOf(n);
      if (!places.length) continue;
      const dest = new RegExp(`\\b(to|onto|on|up to)\\s+(?:the\\s+)?(?:${places.join('|')})\\b`, 'i');
      const high = isTop ? /\b(?:up high|up top|overhead)\b/i : null;
      if (!dest.test(task) && !(high && high.test(task))) continue;
      /* A task that also sends something still on that row up there is
         right about that thing; leave it rather than move both. */
      const stays = (n.from.items || []).some((it) => thingKey(it && it.name).split(' ')
        .filter((w) => w.length >= 3 && !STEP_FILLER.has(w) && !words.includes(w)).some(names));
      if (stays) { hits.length = 0; hits.push(null); break; }
      hits.push({ n, dest, high });
    }
    if (!hits.length || hits[0] === null) continue;
    const levels = [...new Set(hits.map((h) => lowerFirst(placeName(h.n.to.level) || 'lower shelf')))];
    const up = hits.every((h) => h.n.to.shelfIndex < h.n.from.shelfIndex);
    const toLevel = levels.length === 1 ? levels[0] : (up ? 'upper shelves' : 'lower shelves');
    let next = task;
    for (const h of hits) {
      next = next.replace(h.dest, (_, prep) => `${/^up to$/i.test(prep) ? 'to' : prep} the ${toLevel}`);
      if (h.high) next = next.replace(h.high, `on the ${toLevel}`);
    }
    if (next !== task) step.task = next;
  }
}

export function lowerHeavyOverhead(plan, context) {
  const risk = householdRisk(context && context.household);
  const youngKids = risk.youngKids;
  const guardHazards = risk.youngKids || risk.dog || risk.cat || risk.kidsPresent || risk.unknown;
  const { low, drawn: high } = rowHeights(plan);
  const notes = [];

  const groups = new Map();
  for (const row of plan.map || []) {
    const key = row.wall == null ? '' : row.wall;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  for (const rows of groups.values()) {
    rows.sort((a, b) => a.shelfIndex - b.shelfIndex);
    const hi = (r) => high.get(r);
    let eye = rows.find((r) => r.eye === true);
    if (!eye) eye = rows.find((r) => hi(r) !== null && hi(r) <= EYE_IN) || null;
    if (!eye) continue;
    const isHigh = (r) => r.shelfIndex < eye.shelfIndex || (hi(r) !== null && hi(r) > OVERHEAD_IN);
    const high2 = rows.filter(isHigh);
    const receivers = rows.filter((r) => !isHigh(r) && r.shelfIndex >= eye.shelfIndex
      && (r.surface == null || RECEIVING_SURFACES.has(r.surface)));
    if (!high2.length || !receivers.length) continue;

    for (const row of high2) {
      if (!Array.isArray(row.items)) continue;
      for (const item of [...row.items]) {
        const kind = overheadKind(item);
        if (!kind) continue;
        const hazard = (item.flags || []).some((f) => HAZARD_ITEM_FLAGS.includes(f)) || !!hazardFlagFor(item.name);
        /* With a child in the house a row marked kid-safe never takes glass
           (the prompt says so), so it is passed over when there is another. */
        let allowed = youngKids
          ? (receivers.filter((r) => !(r.safety && r.safety.flag === 'kid-safe')).length
            ? receivers.filter((r) => !(r.safety && r.safety.flag === 'kid-safe'))
            : receivers)
          : receivers;
        if (hazard && guardHazards) {
          allowed = allowed.filter((r) => low.get(r) !== null && low.get(r) >= HAZARD_MOVE_MIN_IN
            && !kidItemsOn(r).length && r.surface !== 'floor');
        }
        if (!allowed.length) continue;
        let target;
        if (kind === 'heavy' || youngKids) {
          target = allowed[allowed.length - 1];
          if (youngKids && !hazard) {
            const atWaist = allowed.filter((r) => {
              const h = high.get(r);
              return h !== null && h <= WAIST_IN;
            });
            if (atWaist.length) target = atWaist[atWaist.length - 1];
          }
        } else {
          target = allowed[0];
        }
        moveItem(item, row, target);
        notes.push({ name: item.name, from: row, to: target });
      }
    }
  }
  if (!notes.length) return;
  followMoves(plan, notes);

  const byTarget = new Map();
  for (const n of notes) {
    if (!byTarget.has(n.to)) byTarget.set(n.to, []);
    byTarget.get(n.to).push(n.name);
  }
  /* First, because the client shows at most six notes and this one says the
     plan was changed. */
  addSafetyNotes(plan, [...byTarget].map(([to, names]) =>
    `${listOfNames(names)} moved down to the ${lowerFirst(placeName(to.level) || 'lower shelf')}, so nothing heavy or breakable sits overhead.`));
}

/* Chemicals, medicine, sharp things and, with a dog, the foods that poison
   one: where they may sit, decided from the household and the row heights,
   not left to the prompt.

   - A young child, a dog, or a household nobody described: out of reach,
     meaning a row at least KID_REACH_IN up by the LOWER height estimate,
     with nothing a child uses daily on it. Otherwise the thing moves to the
     highest such row (a heavy one to the lowest, so it does not go
     overhead).
   - A cat, or a pet nobody named: height is no barrier, a cat reaches any
     shelf. The row is flagged lock-or-latch and its why says what to ADD,
     a latched cabinet or a locking bin, because a badge is not a door and
     the plan must not read as if one were already there.
   - Nowhere out of reach at all: the row is flagged lock-or-latch with the
     same "add a latch" wording, and a safety note says to store the thing
     somewhere that latches, here or elsewhere in the home.

   An unknown household gets the moves and the notes but no badge, since
   the validator rejects a badge in a home with no kids and no pets.
   Runs after lowerHeavyOverhead, on final positions, and before
   checkInvariants, so a plan it leaves alone is still checked. */
export const PET_TOXIC_FLAG = 'pet-toxic';
const LATCH_WHY_CAT = (names) => `Cats can climb to any shelf, so height alone will not stop them. Keep ${names} in a latched cabinet or a locking bin, and add a latch if this spot has none.`;
const LATCH_WHY_REACH = (names) => `No shelf here is out of reach, so keep ${names} in a latched cabinet or a locking bin. Add a child-safety latch if this spot has none.`;
export function secureHazards(plan, context) {
  const risk = householdRisk(context && context.household);
  const needReach = risk.youngKids || risk.dog || risk.unknown;
  if (!needReach && !risk.cat && !risk.kidsPresent) return;
  const canFlag = risk.kidsPresent || risk.petsPresent;
  const { low, high } = rowHeights(plan);
  const moves = [];
  const lines = [];
  const homeless = [];

  const isHazard = (item) => {
    const named = hazardFlagFor(item && item.name);
    const flags = Array.isArray(item.flags) ? item.flags : (item.flags = []);
    if (named && !flags.some((f) => HAZARD_ITEM_FLAGS.includes(f))) flags.push(named);
    if (risk.dog && dogToxicFood(item.name) && !flags.includes(PET_TOXIC_FLAG)) flags.push(PET_TOXIC_FLAG);
    return flags.some((f) => HAZARD_ITEM_FLAGS.includes(f)) || (risk.dog && flags.includes(PET_TOXIC_FLAG));
  };
  const reachable = (row) => { const h = low.get(row); return h === null || h < KID_REACH_IN; };
  const receives = (r) => r.surface == null || r.surface === 'shelf' || r.surface === 'worktop';
  const okFor = (row) => {
    if (risk.kidsPresent && kidItemsOn(row).length) return false;
    if (row.safety && row.safety.flag === 'kid-safe') return false;
    if (needReach && reachable(row) && !(row.safety && row.safety.flag === 'lock-or-latch' && canFlag)) return false;
    return true;
  };

  for (const row of [...(plan.map || [])]) {
    for (const item of [...(row.items || [])]) {
      if (!item || !isHazard(item) || okFor(row)) continue;
      const candidates = plan.map.filter((r) => r !== row && receives(r) && !reachable(r)
        && !kidItemsOn(r).length && !(r.safety && r.safety.flag === 'kid-safe'));
      if (candidates.length) {
        const byHeight = candidates.slice().sort((a, b) => (low.get(a) ?? 0) - (low.get(b) ?? 0));
        const heavy = overheadKind(item) === 'heavy';
        const target = heavy
          ? (byHeight.find((r) => (high.get(r) ?? 0) <= OVERHEAD_IN) || byHeight[0])
          : byHeight[byHeight.length - 1];
        moveItem(item, row, target);
        moves.push({ name: item.name, from: row, to: target });
        continue;
      }
      homeless.push(item.name);
      if (canFlag && !(row.safety && row.safety.flag === 'lock-or-latch') && !kidItemsOn(row).length) {
        row.safety = { flag: 'lock-or-latch', why: LATCH_WHY_REACH(lowerFirst(item.name)) };
      }
    }
  }

  /* Cats: every row that ends up holding a hazard needs a barrier. */
  if (risk.cat) {
    for (const row of plan.map || []) {
      const names = (row.items || []).filter((it) => it && (it.flags || []).some((f) => HAZARD_ITEM_FLAGS.includes(f))).map((it) => it.name);
      if (!names.length || kidItemsOn(row).length) continue;
      if (!(row.safety && row.safety.flag === 'lock-or-latch')) {
        row.safety = { flag: 'lock-or-latch', why: LATCH_WHY_CAT(lowerFirst(listOfNames(names))) };
      }
    }
  }

  if (moves.length) {
    followMoves(plan, moves);
    const byTarget = new Map();
    for (const n of moves) {
      if (!byTarget.has(n.to)) byTarget.set(n.to, []);
      byTarget.get(n.to).push(n.name);
    }
    for (const [to, names] of byTarget) {
      lines.push(`${listOfNames(names)} moved up to the ${lowerFirst(placeName(to.level) || 'upper shelf')}, out of reach.`);
    }
    /* Somewhere a flag says "keep-high" or nothing at all: with kids or
       pets in the house a row that now holds a hazard says why it is there. */
    for (const to of byTarget.keys()) {
      if (canFlag && !(to.safety && to.safety.flag)) {
        to.safety = { flag: 'keep-high', why: 'Cleaners, medicine and sharp things sit up here, out of reach.' };
      }
    }
  }
  if (homeless.length) {
    lines.push(`Nothing in this space is out of reach for ${lowerFirst(listOfNames([...new Set(homeless)]))}. Store ${homeless.length === 1 ? 'it' : 'them'} in a cabinet that latches, here or elsewhere in your home.`);
  }
  if (lines.length) addSafetyNotes(plan, lines);
}

/* "Kid-frequent items go on the lowest safe shelf so children can reach
   them without climbing." The validator only caught the half where the plan
   contradicted itself (a kid-frequent item on a latched row) and threw the
   analysis away for it; an after-school snack on a 70-inch shelf passed.
   Repaired: such an item moves to the highest row a child reaches
   (KID_REACH_IN by the HIGHER estimate, so it really is in reach) that
   holds no hazard and carries no keep-high or latch flag. Nowhere suitable:
   it stays, and checkInvariants still rejects the contradiction. */
export function reachKidItems(plan, context) {
  const risk = householdRisk(context && context.household);
  if (!risk.kidsPresent) return;
  const { drawn: high } = rowHeights(plan);
  const restricted = (r) => r.safety && (r.safety.flag === 'keep-high' || r.safety.flag === 'lock-or-latch');
  const fits = (r) => !restricted(r) && !hazardsOn(r).length
    && (r.surface == null || RECEIVING_SURFACES.has(r.surface))
    && high.get(r) !== null && high.get(r) <= KID_REACH_IN;
  const moves = [];
  for (const row of [...(plan.map || [])]) {
    const outOfReach = restricted(row) || (high.get(row) !== null && high.get(row) > KID_REACH_IN);
    if (!outOfReach) continue;
    for (const item of [...(row.items || [])]) {
      if (!item || !(item.flags || []).includes('kid-frequent')) continue;
      const targets = plan.map.filter((r) => r !== row && fits(r))
        .sort((a, b) => (high.get(b) ?? 0) - (high.get(a) ?? 0));
      if (!targets.length) continue;
      moveItem(item, row, targets[0]);
      moves.push({ name: item.name, from: row, to: targets[0] });
    }
  }
  if (!moves.length) return;
  followMoves(plan, moves);
  const byTarget = new Map();
  for (const n of moves) {
    if (!byTarget.has(n.to)) byTarget.set(n.to, []);
    byTarget.get(n.to).push(n.name);
  }
  addSafetyNotes(plan, [...byTarget].map(([to, names]) =>
    `${listOfNames(names)} moved to the ${lowerFirst(placeName(to.level) || 'lower shelf')}, where a child can reach without climbing.`));
}

/* One line of counts per accepted plan, for the function log: whether the
   answers reached the plan. Counts only, never a name, a goal or an item.
   Watched after deploy the way validation_failed is. */
export function planQuality(plan, context = {}) {
  const goals = new Set((Array.isArray(context.goals) ? context.goals : [])
    .filter((g) => typeof g === 'string' && g.trim()).map((g) => g.trim().toLowerCase()));
  const covered = new Set(plan.steps
    .map((s) => (typeof s.goal === 'string' ? s.goal.trim().toLowerCase() : ''))
    .filter((g) => g && goals.has(g)));
  return {
    mapRows: plan.map.length,
    rowsWithWall: plan.map.filter((r) => WALLS.includes(r.wall)).length,
    eyeRows: plan.map.filter((r) => r.eye === true).length,
    steps: plan.steps.length,
    stepsWithRows: plan.steps.filter((s) => Array.isArray(s.rows) && s.rows.length).length,
    goalsGiven: goals.size,
    goalsCovered: covered.size,
    spotted: Array.isArray(plan.spotted) ? plan.spotted.length : 0,
    categoriesEdited: context.categoriesTouched === true,
    listConfirmed: listConfirmed(context),
    effortTouched: !effortUntouched(context),
  };
}

/* Mirrors evenShelfFracs in js/three/viewerOptions.js. Duplicated rather than
   imported because this module is shared by the Deno edge function and the Node
   test suite, neither of which can reach the browser bundle.

   Exported so a test can hold the two equal. Nothing did, and this copy kept
   the spacing the client had already dropped (0.08 to 0.90, which makes the
   top compartment a sliver): a plan repaired here was drawn with 6.9 inches
   over the top shelf of an 8-foot closet, and its own recommended basket was
   flagged as not fitting. */
export function evenShelfFracs(count) {
  const n = Math.max(1, Math.min(PLAN_ROWS_MAX, Math.round(Number(count) || 1)));
  if (n === 1) return [0.5];
  return Array.from({ length: n }, (_, i) => 0.92 * (i + 1) / n);
}

/**
 * shelfYFracs positions shelves in the 3D view and nothing else reads it.
 * normalizeViewerGeometry already applies this exact test on the client and
 * silently substitutes even spacing when it fails, so rejecting the plan here
 * discarded a complete 80-second analysis over a value the renderer was going
 * to overwrite anyway. Multi-wall spaces make that routine rather than rare:
 * the prompt has the model walk a walk-in wall by wall, so heights legitimately
 * reset at every wall boundary and the list can never be globally increasing.
 * Repair it the way the client does and keep the plan.
 */
function normalizeShelfYFracs(geometry) {
  const fracs = geometry.shelfYFracs;
  const usable = Array.isArray(fracs) &&
    fracs.length === geometry.shelfCount &&
    fracs.every((v, i, all) => Number.isFinite(v) && v >= 0 && v <= 1 && (i === 0 || v > all[i - 1]));
  if (!usable) geometry.shelfYFracs = evenShelfFracs(geometry.shelfCount);
}

/**
 * @param {unknown} raw - parsed JSON from the model's response
 * @param {object} [context] - the same context object sent to the model (household, effort, dims, ...)
 * @returns {{ok: true, value: object, errors: []} | {ok: false, value: null, errors: string[]}}
 */
/* Take one item off its row without a destination, recording it the way
   moveItem does so retitleMovedRows drops the zone part that named it. */
function dropItem(item, from) {
  from.items = (from.items || []).filter((it) => it !== item);
  if (!moved.has(from)) moved.set(from, { out: [], in: [] });
  moved.get(from).out.push(item.name);
}

const FREEZER_ROW = /\bfreez|\bice bin\b/i;
const FROZEN_FOOD = /\b(?:ice[- ]?cream|gelato|sorbet|popsicles?|ice pops?|frozen)\b/i;

/* Frozen food on a fresh-food row. The live French-door run (12-16) read a
   box on the top shelf as "Vanilla ice cream or dessert box" and planned it
   for the top fridge shelf, where ice cream melts. The prompt says frozen
   food goes on a freezer row, and off the map when the plan has none; here
   the same is made true rather than rejected: it moves to the plan's first
   freezer row, or leaves the map with a note that says where it belongs. */
export function moveFrozenOutOfFridge(plan) {
  if (!plan.layout || plan.layout.type !== 'fridge') return;
  const sectionOf = new Map();
  for (const sec of plan.layout.sections || []) {
    for (const r of sec.rows || []) if (!sectionOf.has(r)) sectionOf.set(r, `${sec.id || ''} ${sec.label || ''}`);
  }
  const isFreezer = (row) => FREEZER_ROW.test(`${row.level} ${row.zone}`) || FREEZER_ROW.test(sectionOf.get(row.shelfIndex) || '');
  const freezer = plan.map.find(isFreezer) || null;
  const left = [];
  for (const row of plan.map) {
    if (isFreezer(row)) continue;
    for (const item of [...(row.items || [])]) {
      if (!item || !FROZEN_FOOD.test(String(item.name))) continue;
      if (freezer) moveItem(item, row, freezer);
      else { dropItem(item, row); left.push(item.name); }
    }
  }
  // A frozen thing in spotted is a chip that places it on its row when
  // tapped. The 12-18 re-run listed "Vanilla ice cream or frozen box" there
  // on row 0, so one tap put ice cream on the top fridge shelf. The chip now
  // points at the freezer row, or leaves the list when there is none.
  if (Array.isArray(plan.spotted)) {
    const kept = [];
    for (const s of plan.spotted) {
      if (!s || !FROZEN_FOOD.test(String(s.name))) { kept.push(s); continue; }
      if (freezer) { s.row = freezer.shelfIndex; kept.push(s); } else left.push(s.name);
    }
    if (kept.length) plan.spotted = kept; else delete plan.spotted;
  }
  if (left.length) {
    addSafetyNotes(plan, [`${listOfNames(left)} ${left.length === 1 ? 'belongs' : 'belong'} in the freezer, so this plan keeps ${left.length === 1 ? 'it' : 'them'} off the fridge shelves.`]);
  }
}

/* Ticked frozen food and no freezer row. Re-run 6 (12-24): both frozen chips
   were ticked, the photos showed only the fresh part, and the plan came back
   with "No frozen food is visible, so the freezer drawer is not planned
   here". Every fridge card has a freezer, so the food the user says they have
   gets its row there, filed in a section of its own and left in place of the
   note that denied it. Runs before moveFrozenOutOfFridge, which then has a
   row to move to. */
const FREEZER_DENIED = /\b(?:no frozen|not planned|isn['’]t planned|not (?:shown|visible|included|covered)|left out)\b/i;
function giveFrozenFoodAFreezer(plan, context = {}) {
  if (!plan.layout || plan.layout.type !== 'fridge' || !listConfirmed(context)) return;
  const chips = context.categories.filter((c) => typeof c === 'string' && /\bfrozen\b/i.test(c)).map((c) => c.trim());
  if (!chips.length || !plan.map.length || plan.map.length >= PLAN_ROWS_MAX) return;
  const sections = plan.layout.sections || [];
  if (plan.map.some((r) => FREEZER_ROW.test(`${r.level} ${r.zone}`)) || sections.some((sec) => FREEZER_ROW.test(`${sec.id || ''} ${sec.label || ''}`) && (sec.rows || []).length)) return;
  const setup = context.setup && context.setup.id;
  const drawer = setup === 'frenchdoor' || setup === 'bottomfreezer';
  const placed = new Set(plan.map.flatMap((r) => (r.items || []).map((it) => thingKey(it.name))));
  const last = plan.map.reduce((a, b) => (b.shelfIndex > a.shelfIndex ? b : a));
  const row = insertRow(plan, {
    level: drawer ? 'Freezer drawer' : 'Freezer', icon: 'drawer', surface: 'drawer', zone: chips.join(' · '),
    why: 'Frozen food stays frozen here, off the fridge shelves.',
    items: chips.filter((c) => !placed.has(thingKey(c))).map((name) => ({ name, size: 'm', flags: [] })),
  }, last);
  // insertRow files a row with its neighbour; the freezer is its own part.
  for (const sec of sections) sec.rows = (sec.rows || []).filter((r) => r !== row.shelfIndex);
  const own = sections.find((sec) => FREEZER_ROW.test(`${sec.id || ''} ${sec.label || ''}`));
  if (own) own.rows = [row.shelfIndex];
  else if (sections.length && sections.length < SECTIONS_MAX) sections.push({ id: 'freezer', label: 'Freezer', rows: [row.shelfIndex] });
  if (Array.isArray(plan.safetyNotes)) plan.safetyNotes = plan.safetyNotes.filter((n) => !(/\bfreez/i.test(n) && FREEZER_DENIED.test(n)));
}

/* Words that say what a thing is in, not what it is: "Salsa jar" and
   "Mateo's medium salsa" are one salsa. */
const PACKAGING = new Set(['jar', 'bottle', 'can', 'box', 'pack', 'container', 'tub', 'carton', 'bag', 'jug', 'or', 'of', 'the', 'a']);
const thingWords = (name) => String(name || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ')
  .split(' ').filter(Boolean).map((w) => (w.length > 3 && !w.endsWith('ss') ? w.replace(/s$/, '') : w))
  .filter((w) => !PACKAGING.has(w));

/* One thing placed on two rows under two names. The same run put "Mateo's
   medium salsa" on the left door and "Salsa jar" on the right one, and
   "Cento pepperoncini" and "Pepperoncini jar" the same way: the owner has
   one of each. The photo read is the referee, and only where it is sure
   there is one: a map item is that thing when every word of its name is in
   the read's name for it (after the packaging words), and it matches no
   other thing the read saw, however many of that there are: "Butter" x2 on
   the door is not the one "Peanut butter" on a shelf (12-24). Two or more
   map items that are the same single thing keep the one closest to the
   read's own name. */
export function dropDuplicatePlacements(plan, context = {}) {
  const seen = context && context.scan && Array.isArray(context.scan.items) ? context.scan.items : [];
  const things = seen.filter((it) => it && typeof it.name === 'string')
    .map((it) => ({ name: it.name, single: Number(it.count) === 1, words: new Set(thingWords(it.name)) }))
    .filter((it) => it.words.size);
  if (!things.some((it) => it.single)) return;
  const groups = new Map();
  for (const row of plan.map) {
    for (const item of row.items || []) {
      const words = thingWords(item && item.name);
      if (!words.length) continue;
      const hits = things.filter((sg) => words.every((w) => sg.words.has(w)));
      if (hits.length !== 1 || !hits[0].single) continue;
      const k = hits[0].name;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push({ row, item, overlap: words.length });
    }
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const keep = list.reduce((best, x) => (x.overlap > best.overlap ? x : best), list[0]);
    for (const x of list) if (x !== keep) dropItem(x.item, x.row);
  }
}

const rowWords = (row) => new Set(String(`${row.level} ${row.zone}`).toLowerCase().replace(/[^a-z0-9]+/g, ' ')
  .split(' ').filter(Boolean).map((w) => (w.length > 3 && !w.endsWith('ss') ? w.replace(/s$/, '') : w)));
const nameWords = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')
  .split(' ').filter(Boolean).map((w) => (w.length > 3 && !w.endsWith('ss') ? w.replace(/s$/, '') : w));
/* Words that join a name and say nothing about the thing: "Glass jars of dry
   goods" and "Dry goods in glass jars" are one group. */
const JOINING = new Set(['of', 'in', 'with', 'and', 'the', 'a', 'for']);
const groupKey = (name) => [...new Set(nameWords(name).filter((w) => !JOINING.has(w)))].sort().join(' ');
const wallOf = (row) => (row.wall == null ? '' : row.wall);

/* The same thing listed on two rows. In a fridge, any two rows: the 12-18
   re-run put "Beer bottles" on the bottle rack and in a door bin, and the
   prompt says a fridge keeps several of a thing together. In a room with
   several walls, two rows on different walls: the 12-14 live L-shaped
   pantry put "Glass jars of dry goods" on both the left and the back wall,
   which reads as two stashes of jars the owner does not have. Neighbouring
   rows of one wall may still share a big group (the prompt lets a group
   that does not fit one shelf run onto the next).

   The copy kept is the one on the row whose own words share most with the
   item's (the bottle rack, for bottles), then the eye-level row, else the
   first. In a room, only copies on the kept row's wall stay. */
export function dropSameNameTwice(plan) {
  const fridge = !!(plan.layout && plan.layout.type === 'fridge');
  const walls = new Set((plan.map || []).map(wallOf));
  if (!fridge && walls.size < 2) return;
  const groups = new Map();
  for (const row of plan.map) {
    for (const item of row.items || []) {
      const key = groupKey(item && item.name);
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ row, item });
    }
  }
  for (const list of groups.values()) {
    const differ = fridge ? new Set(list.map((x) => x.row)).size > 1 : new Set(list.map((x) => wallOf(x.row))).size > 1;
    if (!differ) continue;
    const words = nameWords(list[0].item.name);
    const score = (x) => { const rw = rowWords(x.row); return words.filter((w) => rw.has(w)).length * 2 + (x.row.eye === true ? 1 : 0); };
    const keep = list.reduce((best, x) => (score(x) > score(best) ? x : best), list[0]);
    for (const x of list) {
      const stays = fridge ? x.row === keep.row : wallOf(x.row) === wallOf(keep.row);
      if (!stays) dropItem(x.item, x.row);
    }
  }
}

const RAW_MEAT_NOTE = /\braw (?:meat|fish|chicken|poultry)\b|\bmeat (?:or|and) fish\b/i;
const MEAT = /\b(?:meat|fish|chicken|poultry|beef|pork|turkey|lamb|salmon|tuna steak|shrimp|seafood|steak)\b/i;

/* A raw-meat note in a fridge where nobody keeps raw meat. The prompt asked
   for the raw-meat rule in every fridge, so the 12-16 run told a household
   with no meat in its photos or its answers where to keep it. The prompt
   now asks for it only when meat is there; a note that still arrives with
   nothing in the plan, the photos or the answers to hang it on is dropped. */
export function dropUnfoundedMeatNote(plan, context = {}) {
  if (!Array.isArray(plan.safetyNotes) || !plan.safetyNotes.some((n) => RAW_MEAT_NOTE.test(n))) return;
  const words = [
    ...(plan.categories || []),
    ...((context && context.categories) || []),
    ...((context && context.scan && context.scan.items) || []).map((it) => it && it.name),
    ...(context && context.detected) || [],
    ...plan.map.flatMap((row) => [row.zone, ...(row.items || []).map((it) => it && it.name)]),
  ].filter((w) => typeof w === 'string');
  if (words.some((w) => MEAT.test(w))) return;
  plan.safetyNotes = plan.safetyNotes.filter((n) => !RAW_MEAT_NOTE.test(n));
}

/* Which part of a fridge a row is: the section that lists it, read with the
   row's own words, the way moveFrozenOutOfFridge reads the freezer. */
function fridgeSectionText(plan) {
  const sectionOf = new Map();
  for (const sec of (plan.layout && plan.layout.sections) || []) {
    for (const r of sec.rows || []) if (!sectionOf.has(r)) sectionOf.set(r, `${sec.id || ''} ${sec.label || ''}`);
  }
  return (row) => `${row.level} ${row.zone} ${row.surface || ''} ${sectionOf.get(row.shelfIndex) || ''}`;
}

/* A built-in part of the fridge offered as a thing to "give a place in the
   plan". The 12-17 re-run saw the wine rack under a shelf and listed it in
   "spotted", so the plan never used it and the reader was asked to place a
   rack that is bolted in. A wine or bottle rack is named in the row it was
   seen on instead, as the prompt asks; other built-ins are only taken off
   the list. */
const BUILT_IN_RACK = /\b(?:wine|bottle|can)\s+racks?\b/i;
const BUILT_IN_PART = /\b(?:door\s+(?:bins?|racks?|shel(?:f|ves))|crisper(?:\s+drawers?)?|deli\s+drawers?|egg\s+trays?|ice\s+(?:maker|bin))\b/i;
export function placeBuiltInRacks(plan) {
  if (!plan.layout || plan.layout.type !== 'fridge' || !Array.isArray(plan.spotted)) return;
  const kept = [];
  for (const s of plan.spotted) {
    const name = String((s && s.name) || '');
    if (BUILT_IN_RACK.test(name)) {
      const row = plan.map.find((r) => r.shelfIndex === s.row) || plan.map.find((r) => /\b(?:drinks?|wine|bottles?|beer)\b/i.test(`${r.level} ${r.zone}`));
      if (row && !BUILT_IN_RACK.test(String(row.zone))) row.zone = `${row.zone} · ${name.charAt(0).toUpperCase()}${name.slice(1)}`;
    } else if (!BUILT_IN_PART.test(name)) kept.push(s);
  }
  if (kept.length) plan.spotted = kept; else delete plan.spotted;
}

/* An organizer listed as a thing stored. The re-run put "Clear bin for
   leftovers" among the middle shelf's items, beside the leftovers it holds;
   the 12-14 pantry run did the same with a spice rack. The prompt says items
   are what is stored, never the organizers holding them, so the entry goes
   and the zone loses the part that named it. "Bins of toys" and "Rack of
   lamb" are things, and "Lidded baskets with backup packages" names what
   it holds, so a name with "of", "with", "holding" or "full" stays. */
const ORGANIZER_ITEM = /^(?:(?:clear|plastic|wire|stackable|lidded|small|large|tall|existing|labeled|labelled|turntable|spice|can)\s+)*(?:bins?|trays?|baskets?|turntables?|lazy\s+susans?|organi[sz]ers?|risers?|dividers?|caddy|caddies|racks?)\b(?!.*\b(?:of|with|holding|full)\b)/i;
export function dropOrganizerItems(plan) {
  for (const row of plan.map) {
    const items = row.items || [];
    if (items.length < 2) continue;
    for (const item of [...items]) {
      if (item && ORGANIZER_ITEM.test(String(item.name).trim()) && (row.items || []).length > 1) dropItem(item, row);
    }
  }
}

/* Eggs in a crisper, a door or the freezer. Kept in their carton on a main
   shelf, eggs hold the steadiest cold; the re-run put them in the crisper
   drawers with the potatoes. They move to a shelf: the dairy one when the
   plan has it, else the eye-level one, never the raw-meat shelf. */
const EGGS = /\beggs?\b/i;
const OFF_SHELF = /\b(?:crisper|drawers?|door|freez|deli)/i;
export function keepEggsOnAShelf(plan) {
  if (!plan.layout || plan.layout.type !== 'fridge') return;
  const textOf = fridgeSectionText(plan);
  const shelves = plan.map.filter((r) => !OFF_SHELF.test(textOf(r)) && !RAW_MEAT_NOTE.test(String(r.zone)) && !/\braw\b|\bmeat\b/i.test(`${r.level} ${r.zone}`));
  if (!shelves.length) return;
  const to = shelves.find((r) => /\bdairy\b/i.test(`${r.level} ${r.zone}`)) || shelves.find((r) => r.eye) || shelves[shelves.length - 1];
  for (const row of plan.map) {
    if (!OFF_SHELF.test(textOf(row))) continue;
    for (const item of [...(row.items || [])]) if (item && EGGS.test(String(item.name))) moveItem(item, row, to);
  }
}

/* Ice cream that is not there. A vanilla protein-shake case on the top shelf
   was read as an ice cream box on every live fridge run, and the repair for
   frozen food then sent the shakes to the freezer (12-24). Ice cream cannot
   sit on a fresh-food shelf, so a plan that finds it on one, or tells the
   owner to move it from one, misread the box, unless the photo read is sure
   of it or the owner listed it. The item goes, with the step, the chip and
   the notes about it. One planned straight into the freezer is left alone:
   that can be true. */
export function dropMisreadIceCream(plan, context = {}) {
  if (!plan.layout || plan.layout.type !== 'fridge' || !context || !context.scan || !Array.isArray(context.scan.items)) return;
  const is = (t) => FROZEN_DESSERT.test(String(t || ''));
  if (context.scan.items.some((it) => it && is(it.name) && it.uncertain !== true)) return;
  if ((Array.isArray(context.categories) ? context.categories : []).some(is)) return;
  const textOf = fridgeSectionText(plan);
  const fresh = (row) => row && !FREEZER_ROW.test(textOf(row));
  const step = (st) => is(st.task);
  const misread = plan.map.some((row) => fresh(row) && (row.items || []).some((it) => it && is(it.name)))
    || (plan.spotted || []).some((s) => s && is(s.name) && fresh(plan.map.find((r) => r.shelfIndex === s.row)))
    || plan.steps.some((st) => step(st) && /^(?:move|put|take|return)\b.*\bfreezer\b/i.test(String(st.task).trim()));
  if (!misread) return;
  for (const row of plan.map) {
    for (const item of [...(row.items || [])]) if (item && is(item.name)) dropItem(item, row);
    const parts = String(row.zone || '').split(' · ');
    const kept = parts.filter((q) => !is(q));
    if (kept.length && kept.length < parts.length) row.zone = kept.join(' · ');
  }
  if (Array.isArray(plan.spotted)) {
    plan.spotted = plan.spotted.filter((s) => !(s && is(s.name)));
    if (!plan.spotted.length) delete plan.spotted;
  }
  const [minSteps] = stepRangeFor(context);
  for (const st of plan.steps.filter(step)) {
    if (plan.steps.length > minSteps) plan.steps = plan.steps.filter((x) => x !== st);
    else Object.assign(st, { task: 'Check dates on everything you put back', why: 'Old food takes up room you could use.' });
  }
  for (const key of ['safetyNotes', 'problems', 'opportunities']) {
    if (Array.isArray(plan[key])) plan[key] = plan[key].filter((t) => !is(t));
  }
}

/* Puts a new row beside `near`, below it or above it, and moves every index
   that points past it: the rows, the steps, the chips and the sections. The
   new row joins the section `near` is in. */
function insertRow(plan, row, near, below = true) {
  const at = near.shelfIndex + (below ? 1 : 0);
  const shift = (i) => (i >= at ? i + 1 : i);
  for (const r of plan.map) r.shelfIndex = shift(r.shelfIndex);
  for (const st of plan.steps) if (Array.isArray(st.rows)) st.rows = st.rows.map(shift);
  for (const s of plan.spotted || []) if (s && Number.isInteger(s.row)) s.row = shift(s.row);
  for (const sec of plan.layout.sections || []) {
    const had = (sec.rows || []).map(shift);
    const k = had.indexOf(near.shelfIndex);
    if (k >= 0) had.splice(below ? k + 1 : k, 0, at);
    sec.rows = had;
  }
  const pos = plan.map.indexOf(near);
  plan.map.splice(below ? pos + 1 : pos, 0, { eye: false, safety: { flag: null, why: null }, ...row, shelfIndex: at });
  alignShelfCount(plan);
  normalizeShelfYFracs(plan.geometry);
  return plan.map[below ? pos + 1 : pos];
}

/* Divides a row's things between it and a new row beside it: the items, the
   title parts and the steps that worked on it. `goes` says which names
   leave; `about` matches a step that is about the new row by its words. */
function splitRow(plan, from, near, to, goes, about) {
  const leaving = from.items.filter((it) => goes(it.name));
  from.items = from.items.filter((it) => !leaving.includes(it));
  const parts = String(from.zone || '').split(' · ').map((q) => q.trim()).filter(Boolean);
  const titled = (list, items) => list.join(' · ') || items.slice(0, 4).map((it) => it.name).join(' · ');
  const out = parts.filter(goes);
  from.zone = titled(parts.filter((q) => !out.includes(q)), from.items);
  const row = insertRow(plan, { ...to, zone: titled(out, leaving), items: leaving }, near);
  const named = (task, items) => items.some((it) => sharesWord(thingKey(it.name), thingKey(task)));
  for (const st of plan.steps) {
    if (!Array.isArray(st.rows) || !st.rows.includes(from.shelfIndex)) continue;
    if (!about.test(st.task) && !named(st.task, leaving)) continue;
    if (!named(st.task, from.items)) st.rows = st.rows.filter((r) => r !== from.shelfIndex);
    if (!st.rows.includes(row.shelfIndex) && st.rows.length < STEP_ROWS_MAX) st.rows = [...st.rows, row.shelfIndex].sort((a, b) => a - b);
  }
  return row;
}

/* Raw meat in a drawer with food that is not cooked. Re-run 4 (12-24) put
   "Raw meat" in the crisper row with the potatoes, under a reason saying it
   was kept away from ready-to-eat food. A row of several drawers gives the
   meat one of its own; a single drawer or a shelf cannot be divided, so
   there a note says to keep the meat in a sealed tray of its own. */
const NOT_RAW = /\b(?:deli|lunch ?meat|cooked|leftovers?|takeout|sliced|smoked|canned|broth|stock|sauce|oil|rotisserie|jerky|frozen)\b/i;
const RAW_MEAT = (name) => MEAT.test(String(name)) && !NOT_RAW.test(String(name));
export function giveRawMeatItsOwnDrawer(plan) {
  if (!plan.layout || plan.layout.type !== 'fridge') return;
  const textOf = fridgeSectionText(plan);
  for (const row of [...plan.map]) {
    if (FREEZER_ROW.test(textOf(row))) continue;
    const meat = (row.items || []).filter((it) => it && RAW_MEAT(it.name));
    if (!meat.length || meat.length === row.items.length) continue;
    if (!/\bdrawers\b/i.test(placeName(row.level)) || plan.map.length >= PLAN_ROWS_MAX) {
      if (!(plan.safetyNotes || []).some((n) => RAW_MEAT_NOTE.test(n))) {
        addSafetyNotes(plan, [`Keep ${listOfNames(meat.map((it) => lowerFirst(it.name)))} in a sealed tray of its own, below food you eat without cooking.`]);
      }
      continue;
    }
    const drawer = placeName(row.level).replace(/\bdrawers\b/i, 'drawer');
    row.level = drawer;
    if (MEAT.test(row.why)) row.why = /\bcrisper/i.test(drawer) ? 'The crisper holds humidity, so produce keeps longer.' : `Holds ${lowerFirst(listOfNames(row.items.filter((it) => !meat.includes(it)).slice(0, 3).map((it) => it.name)))}.`;
    splitRow(plan, row, row, {
      level: `Second ${lowerFirst(drawer)}: raw meat only`, icon: row.icon, surface: 'drawer',
      why: 'Raw meat gets a drawer of its own, so nothing drips on other food.',
    }, RAW_MEAT, MEAT);
  }
}

/* A built-in bottle rack run together with a shelf. Re-run 4 had one row,
   "Lower shelf and bottle rack", with the eggs, the beer and the sparkling
   water, so the drawing laid the eggs on the wires; the photo read had the
   rack one shelf higher. The rack becomes a row of its own, under the shelf
   the read saw it on, with the bottles and cans; everything else keeps the
   flat shelf. A row that is only the rack sends what cannot lie on wires to
   the shelf above it. */
const ON_RACK = /\b(?:beers?|ales?|lagers?|wines?|champagne|prosecco|seltzers?|sodas?|colas?|water|la ?croix|bottles?|cans?|drinks?)\b/i;
const NOT_ON_RACK = /\b(?:eggs?|box(?:es)?|cartons?|cases?|packs?|containers?|leftovers|tubs?|jars?|pitchers?|jugs?|yogh?urts?|cheeses?|bread)\b/i;
const RACK_SUITS = (name) => ON_RACK.test(String(name)) && !NOT_ON_RACK.test(String(name));
const SHARED_RACK = /\s*(?:,|&|\+|\band\b)\s*(?:the\s+|a\s+)?(?:(?:built-in|wire|fold-down)\s+)*(?:wine|bottle|can)\s+racks?\b|\b(?:wine|bottle|can)\s+racks?\s*(?:,|&|\+|\band\b)\s*(?:the\s+)?/i;
export function giveBottleRackItsOwnRow(plan, context = {}) {
  if (!plan.layout || plan.layout.type !== 'fridge') return;
  const textOf = fridgeSectionText(plan);
  const shelves = () => plan.map.filter((r) => !OFF_SHELF.test(textOf(r)) && !BUILT_IN_RACK.test(r.level));
  for (const row of [...plan.map]) {
    if (!BUILT_IN_RACK.test(row.level) || OFF_SHELF.test(textOf(row))) continue;
    const shared = /\bshel(?:f|ves)\b/i.test(row.level) && SHARED_RACK.test(row.level);
    if (!shared) {
      const above = shelves().filter((r) => r.shelfIndex < row.shelfIndex).pop() || shelves()[0];
      const off = (row.items || []).filter((it) => it && NOT_ON_RACK.test(it.name));
      if (above && off.length < row.items.length) for (const it of off) moveItem(it, row, above);
      continue;
    }
    const level = row.level.replace(SHARED_RACK, '').trim();
    row.level = level.charAt(0).toUpperCase() + level.slice(1);
    const goes = (row.items || []).filter((it) => it && RACK_SUITS(it.name));
    if (!goes.length || plan.map.length >= PLAN_ROWS_MAX) continue;
    if (goes.length === row.items.length) { row.level = 'Bottle rack'; continue; }
    const seen = context && context.scan && context.scan.bottleRack ? context.scan.bottleRack.shelf : null;
    const list = shelves();
    const near = Number.isInteger(seen) && seen >= 0 ? list[Math.min(seen, list.length - 1)] : row;
    splitRow(plan, row, near, {
      level: `Bottle rack under the ${lowerFirst(placeName(near.level))}`, icon: row.icon, surface: 'shelf',
      why: 'Bottles and cans lie flat here, so they cannot roll or tip.',
    }, RACK_SUITS, BUILT_IN_RACK);
    if (ON_RACK.test(row.why)) row.why = row.items.some((it) => EGGS.test(it.name)) ? 'A main shelf keeps eggs at a steady cold.' : `Holds ${lowerFirst(listOfNames(row.items.slice(0, 3).map((it) => it.name)))}.`;
  }
}

/* Two door bins in one row, with things enough for both. The drawings put a
   row in one bin, so re-run 4's "Left door: top and middle bins" left the
   other looking empty. The prompt merges bins only to stay in its row limit;
   here each bin gets its row back. A thing goes to the bin the photo read
   saw it in, and a bin left with nothing takes one from the fullest. */
function giveEachBinItsRow(plan, context = {}) {
  if (!plan.layout || plan.layout.type !== 'fridge') return;
  const seen = (context && context.scan && Array.isArray(context.scan.items)) ? context.scan.items : [];
  for (const row of [...plan.map]) {
    if (!isDoorRow(row) || FREEZER_ROW.test(row.level)) continue;
    const side = doorSide(row);
    const bins = BIN_ORDER.filter((b) => BIN_WORDS[b].test(row.level));
    const items = row.items || [];
    if (!side || bins.length < 2 || items.length < bins.length || plan.map.length + bins.length - 1 > PLAN_ROWS_MAX) continue;
    const held = new Map(bins.map((b) => [b, []]));
    const binOf = (it) => bins.find((b) => seen.some((o) => o && o.door === `${side} ${b}` && isSeenThing(it.name, o, seen)));
    // The things with a known bin first, so the rest fill what is left.
    for (const it of items) if (binOf(it)) held.get(binOf(it)).push(it);
    for (const it of items) if (!binOf(it)) held.get(bins.reduce((best, b) => (held.get(b).length < held.get(best).length ? b : best), bins[0])).push(it);
    for (const b of bins) {
      if (held.get(b).length) continue;
      const full = bins.reduce((best, x) => (held.get(x).length > held.get(best).length ? x : best), bins[0]);
      held.get(b).push(bins.indexOf(b) < bins.indexOf(full) ? held.get(full).shift() : held.get(full).pop());
    }
    const door = side === 'left' ? 'Left' : 'Right';
    const parts = String(row.zone || '').split(' · ').map((q) => q.trim()).filter(Boolean);
    const titleFor = (list) => parts.filter((q) => list.some((it) => sharesWord(thingKey(q), thingKey(it.name)) || samePhrase(thingKey(q), thingKey(it.name)))).join(' · ')
      || list.slice(0, 4).map((it) => it.name).join(' · ');
    const old = row.level;
    row.level = `${door} door: ${bins[0]} bin`;
    row.items = held.get(bins[0]);
    row.zone = titleFor(row.items);
    for (const need of plan.productNeeds || []) if (need.targetZone === old) need.targetZone = row.level;
    let near = row;
    for (const b of bins.slice(1)) {
      near = insertRow(plan, {
        level: `${door} door: ${b} bin`, icon: row.icon, surface: 'door', why: row.why, zone: titleFor(held.get(b)), items: held.get(b),
      }, near);
      for (const st of plan.steps) {
        if (Array.isArray(st.rows) && st.rows.includes(row.shelfIndex) && st.rows.length < STEP_ROWS_MAX) st.rows = [...st.rows, near.shelfIndex].sort((a, b2) => a - b2);
      }
    }
  }
}

/* A step for the door bins that leaves one out: "Sort door bins: sauces
   left, butter and salsa right" listed four of five door rows. A step that
   already works on both doors works on all of their bins. */
function coverDoorStep(plan) {
  if (!plan.layout || plan.layout.type !== 'fridge') return;
  const doors = plan.map.filter((r) => isDoorRow(r) && !FREEZER_ROW.test(r.level));
  if (doors.length > STEP_ROWS_MAX) return;
  for (const st of plan.steps) {
    if (!Array.isArray(st.rows) || !/\b(?:doors|door (?:bins|racks|shelves))\b/i.test(st.task)) continue;
    const on = doors.filter((r) => st.rows.includes(r.shelfIndex));
    if (new Set(on.map(doorSide)).size < 2 || on.length === doors.length) continue;
    const others = st.rows.filter((i) => !doors.some((r) => r.shelfIndex === i));
    st.rows = [...others.slice(0, STEP_ROWS_MAX - doors.length), ...doors.map((r) => r.shelfIndex)].sort((a, b) => a - b);
  }
}

/* A fridge title that names something the row does not hold: "Bread spread
   jar" over the yogurt and cheese, with no such jar in the plan. The report
   makes a chip of a title part nothing under it answers to, so the jar was
   drawn. A part stays when an item shares a word with it, when it is the
   kind of thing the items are ("Dairy") or a built-in rack, or when the photo read saw it and
   the plan placed it nowhere else. */
export function dropUnheldZoneParts(plan, context = {}) {
  if (!plan.layout || plan.layout.type !== 'fridge') return;
  const seen = (context && context.scan && Array.isArray(context.scan.items)) ? context.scan.items : [];
  for (const row of plan.map) {
    const names = (row.items || []).map((it) => it && it.name);
    if (!names.length) continue;
    const placed = plan.map.filter((r) => r !== row).flatMap((r) => (r.items || []).map((it) => it && it.name));
    const holds = (q) => BUILT_IN_RACK.test(q) || names.some((n) => samePhrase(thingKey(q), thingKey(n)) || sharesWord(thingKey(q), thingKey(n))
        || nameWords(q).some((w) => w.length >= 3 && !JOINING.has(w) && nameWords(n).includes(w)))
      || categoryHeldBy(names, q)
      || (seen.some((o) => o && sameThing(o.name, q)) && !placed.some((n) => sameThing(n, q)));
    const parts = String(row.zone || '').split(' · ');
    const kept = parts.filter((q) => holds(q.trim()));
    if (kept.length && kept.length < parts.length) row.zone = kept.join(' · ');
  }
}

/* A door bin no row covers. The 12-24 plan had "Right door: top and middle
   bins" and nothing for the bin under them, the fullest one in the photos,
   so its things were filed on the other door and the 3D view drew it empty.
   Which bins there are comes from the photo read: the bins it saw things in,
   and all six when it counted six on two doors. A missing bin gets a row of
   its own, holding what the read saw there, while the row limit allows.
   With nothing to put in it, or no room for a row, the nearest row on that
   door takes the bin into its name. A fridge whose door rows do not say
   which door they are on is left as it is. */
const BIN_WORDS = { top: /\b(?:top|upper)\b/i, middle: /\bmiddle\b/i, bottom: /\b(?:bottom|lower)\b/i };
const BIN_ORDER = ['top', 'middle', 'bottom'];
/* How many rows a repair may take a plan to. The model is held to 12; a
   French door with six bins, three shelves, a bottle rack, two drawers and
   a freezer is 13 or 14, and the views draw that many (viewerOptions
   LEVELS_MAX). */
const PLAN_ROWS_MAX = 14;
const NEW_BIN_ITEMS = 6;
const DOOR_ROW = /\bdoors?\b/i;
const isDoorRow = (row) => row.surface === 'door' || DOOR_ROW.test(String(row.level));
const doorSide = (row) => (/\bleft\b/i.test(row.level) ? 'left' : /\bright\b/i.test(row.level) ? 'right' : null);
/* One name is the other with more words: "Beer" and "Beer bottles". */
const sameThing = (a, b) => {
  const x = thingWords(a), y = thingWords(b);
  return x.length > 0 && y.length > 0 && (x.every((w) => y.includes(w)) || y.every((w) => x.includes(w)));
};
/* A planned name is a thing the read saw, unless the read has another thing by
   exactly that name: planned "Peanut butter" is not the "Butter" it saw. */
const isSeenThing = (name, thing, seen) => {
  const key = (n) => [...new Set(thingWords(n))].sort().join(' ');
  return sameThing(name, thing.name)
    && (key(name) === key(thing.name) || !seen.some((o) => o && key(o.name) === key(name)));
};
export function coverDoorBins(plan, context = {}) {
  if (!plan.layout || plan.layout.type !== 'fridge') return;
  const scan = context && context.scan;
  if (!scan || !Array.isArray(scan.items)) return;
  const doorRows = () => plan.map.filter((r) => isDoorRow(r) && !FREEZER_ROW.test(String(r.level)));
  const sides = new Set(doorRows().map(doorSide));
  if (sides.size !== 2 || sides.has(null)) return;
  const binsOf = (row) => { const named = BIN_ORDER.filter((b) => BIN_WORDS[b].test(row.level)); return named.length ? named : BIN_ORDER; };
  const covering = (side, bin) => doorRows().find((r) => doorSide(r) === side && binsOf(r).includes(bin));
  const wanted = DOOR_SPOTS.filter((spot) => scan.doorBins === 6 || scan.items.some((it) => it && it.door === spot));
  for (const spot of wanted) {
    const [side, bin] = spot.split(' ');
    if (covering(side, bin)) continue;
    const siblings = doorRows().filter((r) => doorSide(r) === side).sort((a, b) => a.shelfIndex - b.shelfIndex);
    if (!siblings.length) continue;
    const seen = scan.items.filter((it) => it && it.door === spot);
    // Only a thing the read saw in this bin alone: a sauce that is also in
    // another bin already has a place that is right.
    const only = seen.filter((it) => !scan.items.some((o) => o && o !== it && o.door && o.door !== spot && sameThing(o.name, it.name)));
    const take = [];
    const add = [];
    for (const it of only) {
      const hits = plan.map.flatMap((row) => (row.items || []).filter((x) => x && isSeenThing(x.name, it, scan.items)).map((item) => ({ row, item })));
      if (!hits.length) add.push({ name: it.name, size: 's', flags: [...(it.flags || [])] });
      else for (const h of hits) if (isDoorRow(h.row) && !take.some((t) => t.item === h.item)) take.push(h);
    }
    const before = siblings.filter((r) => Math.max(...binsOf(r).map((b) => BIN_ORDER.indexOf(b))) < BIN_ORDER.indexOf(bin));
    const after = before[before.length - 1] || null;
    // A row is never emptied to fill another.
    const leaving = new Map();
    const moves = take.filter((t) => {
      const n = (leaving.get(t.row) || 0) + 1;
      if (n >= (t.row.items || []).length) return false;
      leaving.set(t.row, n);
      return true;
    });
    if (plan.map.length < PLAN_ROWS_MAX && moves.length + add.length) {
      const near = after || siblings[0];
      const row = insertRow(plan, {
        level: `${side === 'left' ? 'Left' : 'Right'} door: ${bin} bin`, icon: near.icon, zone: '', surface: 'door', items: [],
        why: 'These already live in this bin, so they stay easy to find.',
      }, near, !!after);
      for (const st of plan.steps) {
        // A step for the doors is a step for the new bin too.
        if (Array.isArray(st.rows) && st.rows.length < STEP_ROWS_MAX
          && doorRows().filter((r) => r !== row && doorSide(r) === side).every((r) => st.rows.includes(r.shelfIndex))) {
          st.rows = [...st.rows, row.shelfIndex].sort((x, y) => x - y);
        }
      }
      for (const m of moves) moveItem(m.item, m.row, row);
      row.items.push(...add.slice(0, Math.max(0, NEW_BIN_ITEMS - row.items.length)));
      row.zone = row.items.slice(0, 4).map((x) => x.name).join(' · ');
    } else {
      const near = after || siblings[0];
      const bins = BIN_ORDER.filter((b) => b === bin || binsOf(near).includes(b));
      const list = bins.length > 2 ? `${bins.slice(0, -1).join(', ')} and ${bins[bins.length - 1]}` : bins.join(' and ');
      const old = near.level;
      near.level = `${side === 'left' ? 'Left' : 'Right'} door: ${list} bins`;
      for (const need of plan.productNeeds || []) if (need.targetZone === old) need.targetZone = near.level;
    }
  }
}

/* A chip for something the map already holds. "Also in your photo" offered
   "Hard-boiled or loose eggs in tray" beside a shelf that lists Eggs (12-24).
   The same thing is the same last word once "in a tray" is set aside, with
   every word of the planned name in the chip's, on the same row: "Takeout
   sauce cups" beside "Takeout containers" is another thing and stays. */
const headPhrase = (name) => nameWords(String(name || '').replace(/\s*\(.*?\)/g, '').split(/\s+(?:in|on|with|inside)\s+/i)[0]);
export function dropSpottedAlreadyPlaced(plan) {
  if (!Array.isArray(plan.spotted)) return;
  plan.spotted = plan.spotted.filter((s) => {
    const chip = headPhrase(s && s.name);
    if (!chip.length) return true;
    return !plan.map.some((row) => (s.row == null || row.shelfIndex === s.row) && (row.items || []).some((it) => {
      const w = headPhrase(it && it.name);
      return w.length > 0 && w[w.length - 1] === chip[chip.length - 1] && w.every((x) => chip.includes(x));
    }));
  });
  if (!plan.spotted.length) delete plan.spotted;
}

/* A category listed beside the things in it: "Fresh produce" after Potatoes
   and Carrots. Only a contents chip's own name counts, and only on a row
   that names something of that kind, so "Frozen meals" with nothing more
   exact beside it stays as the answer it is. */
export function dropCategoryBesideItems(plan, context = {}) {
  const chips = new Set([...(plan.categories || []), ...((context && Array.isArray(context.categories)) ? context.categories : [])]
    .map((c) => String(c).trim().toLowerCase()));
  for (const row of plan.map) {
    for (const item of [...(row.items || [])]) {
      if (!item || !chips.has(String(item.name).trim().toLowerCase())) continue;
      if (categoryHeldBy(row.items.map((it) => it && it.name), item.name)) dropItem(item, row);
    }
  }
}

/* A zone title that names an organizer as if it were a thing kept there:
   "Takeout containers · Sauce cups · Leftover tray" over a row whose items
   are the first two (12-24). The title says what the shelf holds; the step
   that uses the tray is where the tray is named. */
const ORGANIZER_PART = /\b(?:trays?|bins?|baskets?|turntables?|organi[sz]ers?|caddy|caddies)$/i;
export function dropOrganizerZoneParts(plan) {
  if (!plan.layout || plan.layout.type !== 'fridge') return;
  for (const row of plan.map) {
    const parts = String(row.zone || '').split(' · ');
    const kept = parts.filter((q) => !ORGANIZER_PART.test(q.trim()) || / (?:in|on) /i.test(q)
      || (row.items || []).some((it) => samePhrase(thingKey(it && it.name), thingKey(q))));
    if (kept.length && kept.length < parts.length) row.zone = kept.join(' · ');
  }
}

/* "geometry.shelfCount must equal the number of map rows" is stated in the
   prompt as a hard limit and was checked nowhere: the row-index rules only
   require every shelfIndex to be inside the count, so a map of 5 rows with
   shelfCount 8 passed. That is not cosmetic. The client keeps the model's
   count (js/plan.js normalizeGeometry) and then CLAMPS every shelfIndex into
   it, so a count smaller than the map silently stacks rows onto one shelf —
   two zones drawn on top of each other in the 3D view — and a count larger
   draws shelves the plan never describes.
 *
   Repaired rather than rejected, on the same reasoning as shelfYFracs below:
   the right value is knowable with certainty from the plan itself (the map IS
   the plan), so throwing away an 80-second analysis to ask the model for a
   number we already have would be a worse trade than any it saves. The
   shelfIndex range check runs afterwards against the corrected count, so a
   plan whose rows genuinely disagree with each other still fails.

   Note this cannot fix the client's other override: a user who typed their own
   shelf count still wins over both. That is deliberate there and unchanged. */
function alignShelfCount(plan) {
  if (plan.geometry.shelfCount !== plan.map.length) {
    plan.geometry.shelfCount = plan.map.length;
  }
}

export function validatePlan(raw, context = {}) {
  const structural = planSchema.safeParse(raw);
  if (!structural.success) {
    return { ok: false, value: null, errors: issuesToStrings(structural.error) };
  }
  // Order matters: the floor rows are merged before the count is aligned to
  // the map, the fracs are regenerated to match the corrected count, the
  // optional row references are checked against that count, and items are
  // moved down only once row heights and step rows are settled.
  mergeFloorRows(structural.data);
  alignShelfCount(structural.data);
  normalizeShelfYFracs(structural.data.geometry);
  placeSpottedHazards(structural.data, context);
  repairOptionalFields(structural.data, context);
  dropItemsMovedOff(structural.data);
  dropMisreadIceCream(structural.data, context);
  giveFrozenFoodAFreezer(structural.data, context);
  moveFrozenOutOfFridge(structural.data);
  dropDuplicatePlacements(structural.data, context);
  dropSameNameTwice(structural.data);
  dropUnfoundedMeatNote(structural.data, context);
  placeBuiltInRacks(structural.data);
  dropOrganizerItems(structural.data);
  keepEggsOnAShelf(structural.data);
  giveRawMeatItsOwnDrawer(structural.data);
  giveBottleRackItsOwnRow(structural.data, context);
  giveEachBinItsRow(structural.data, context);
  coverDoorBins(structural.data, context);
  // Again: a bin nothing was seen in has just joined its neighbour's row, and
  // sharing that row out keeps either bin from being drawn empty.
  giveEachBinItsRow(structural.data, context);
  coverDoorStep(structural.data);
  dropCategoryBesideItems(structural.data, context);
  dropOrganizerZoneParts(structural.data);
  dropUnheldZoneParts(structural.data, context);
  dropSpottedAlreadyPlaced(structural.data);
  lowerHeavyOverhead(structural.data, context);
  secureHazards(structural.data, context);
  reachKidItems(structural.data, context);
  retitleMovedRows(structural.data);
  trimClosetShelfNeeds(structural.data, context);
  const errors = checkInvariants(structural.data, context);
  if (errors.length) {
    return { ok: false, value: null, errors };
  }
  return { ok: true, value: structural.data, errors: [] };
}
