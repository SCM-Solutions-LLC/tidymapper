/* ============================================================
   Setup structure — what the chosen setup actually HAS.

   The wizard's step 3 asks which of 37 setups looks like the user's space,
   and every one of them maps to an archetype in js/layout.js
   (SETUP_ARCHETYPE). The 3D viewer and the analyze-space prompt both honour
   that archetype already. The deterministic scenarios did not: they are
   written one-per-space, so the plan's own zone list came from the AREA
   (pantry, garage, workbench) and ignored the shape entirely.

   That produced plans describing furniture the user does not own — an
   18-inch ceiling rack with an "Eye level" and a "Floor level" zone, a
   rolling tool chest with a pegboard wall and a bench surface, open wall
   shelves with "Top drawer" and "Cabinet: floor", under-bed drawers with a
   "Top surface". 18 of the 33 setups were structurally wrong.

   The split this module draws:
     - the SCENARIO supplies the CONTENT  (what a pantry holds, what a
       workbench holds, why it goes there, what to buy)
     - the SETUP supplies the STRUCTURE   (which levels exist, what surface
       each one is, how many there are)

   projectOntoArchetype() re-projects one onto the other, so an L-shaped
   pantry keeps pantry content on an L-run's levels, and an L-shaped closet
   keeps closet content on the same levels. That is why this is a transform
   and not 37 hand-written scenarios: shape and contents are independent, and
   37 = 10 contents x their shapes.
   ============================================================ */

/* ---------- Level templates, in top-to-bottom (or front-to-back) order ----------
   `surface` uses the plan contract's vocabulary (see SURFACES in layout.js
   and the analyze-space schema): shelf | rod | drawer | floor | door |
   pegboard | worktop. `icon` is a raw keyword; iconFor() resolves it.
   `wall` (left | back | right | front | floor) is set only on the templates
   that model more than one run of shelving; projectOntoArchetype copies it
   onto the row and numbers the rows down each wall as `tier`. Single-unit
   templates leave it off, and their rows carry neither field. */
/* `role` is what the level is FOR. When two scenario rows merge into one
   slot their rationales cannot simply be concatenated — the sentences argue
   from the height they used to sit at, so a ceiling rack ended up explaining
   that "heavy power tools are safer on lower shelves" and "bulky gear stores
   best on the floor". The role supplies one true sentence instead. */
export const ROLE_WHY = {
  high:    'Up out of the daily path, where long-cycle and bulk storage belongs.',
  reach:   'The easiest zone to reach, so the things used most often live here.',
  mid:     'Mid-height keeps these visible and grouped together.',
  low:     'Low and stable, so weight is easy to lift and nothing can fall far.',
  floor:   'Floor level takes the bulky things you slide rather than lift.',
  door:    'Shallow door storage suits small, single-depth items you want in view.',
  surface: 'A clear working surface. Only the active job belongs on top.',
  deck:    'Overhead storage is for light, bulky things needed a few times a year.',
  bay:     'A shallow rolling bay for flat, foldable things that stay clean and out of sight.',
  rod:     'Hanging keeps these wrinkle-free and visible at a glance.',
  drawer:  'A closed drawer keeps small things sorted and out of sight.',
};

export const ARCHETYPE_LEVELS = {
  'shelves': [
    { level: 'Top shelf', icon: 'up', surface: 'shelf', role: 'high' },
    { level: 'Eye level', icon: 'eye', surface: 'shelf', eye: true, role: 'reach' },
    { level: 'Middle shelf', icon: 'middle', surface: 'shelf', role: 'mid' },
    { level: 'Lower shelf', icon: 'down', surface: 'shelf', role: 'low' },
    { level: 'Bottom shelf', icon: 'down', surface: 'shelf', role: 'low' },
  ],
  'cabinet': [
    { level: 'Top shelf', icon: 'up', surface: 'shelf', role: 'high' },
    { level: 'Eye level', icon: 'eye', surface: 'shelf', eye: true, role: 'reach' },
    { level: 'Middle shelf', icon: 'middle', surface: 'shelf', role: 'mid' },
    { level: 'Lower shelf', icon: 'down', surface: 'shelf', role: 'low' },
    { level: 'Door rack', icon: 'door', surface: 'door', role: 'door' },
  ],
  // The long run is the back wall and the short run the right; the corner
  // shelf belongs to the back wall it hangs off.
  'l-run': [
    { level: 'Long run: upper shelf', icon: 'up', surface: 'shelf', role: 'high', wall: 'back' },
    { level: 'Long run: eye level', icon: 'eye', surface: 'shelf', eye: true, role: 'reach', wall: 'back' },
    { level: 'Long run: lower shelf', icon: 'down', surface: 'shelf', role: 'low', wall: 'back' },
    { level: 'Corner: deep shelf', icon: 'middle', surface: 'shelf', role: 'mid', wall: 'back' },
    { level: 'Short run: upper shelf', icon: 'up', surface: 'shelf', role: 'high', wall: 'right' },
    { level: 'Short run: lower shelf', icon: 'down', surface: 'shelf', role: 'low', wall: 'right' },
  ],
  /* Two of these rows are called eye level, and they are both eye rows:
     each wall the user faces has one. The back wall's used to carry a
     "middle" icon and no flag, so the report drew the same height as a
     reachable shelf on one wall and a middle shelf on the next. */
  'walkin-u': [
    { level: 'Left wall: high shelf', icon: 'up', surface: 'shelf', role: 'high', wall: 'left' },
    { level: 'Left wall: eye level', icon: 'eye', surface: 'shelf', eye: true, role: 'reach', wall: 'left' },
    { level: 'Back wall: eye level', icon: 'eye', surface: 'shelf', eye: true, role: 'reach', wall: 'back' },
    { level: 'Back wall: lower shelves', icon: 'down', surface: 'shelf', role: 'low', wall: 'back' },
    { level: 'Right wall: full run', icon: 'side', surface: 'shelf', role: 'mid', wall: 'right' },
    { level: 'Floor: full run', icon: 'down', surface: 'floor', role: 'floor', wall: 'floor' },
  ],
  'closet-rod': [
    { level: 'Top shelf', icon: 'up', surface: 'shelf', role: 'high' },
    { level: 'Hanging rod: left', icon: 'rod', surface: 'rod', eye: true, role: 'rod' },
    { level: 'Hanging rod: right', icon: 'rod', surface: 'rod', role: 'rod' },
    { level: 'Floor / door', icon: 'down', surface: 'floor', role: 'floor' },
  ],
  'closet-system': [
    { level: 'Top shelf', icon: 'up', surface: 'shelf', role: 'high' },
    { level: 'Hanging rod', icon: 'rod', surface: 'rod', eye: true, role: 'rod' },
    { level: 'Open shelves', icon: 'middle', surface: 'shelf', role: 'mid' },
    { level: 'Drawer bank', icon: 'drawer', surface: 'drawer', role: 'drawer' },
    { level: 'Floor', icon: 'down', surface: 'floor', role: 'floor' },
  ],
  'drawer-bank': [
    { level: 'Top drawer', icon: 'drawer', surface: 'drawer', eye: true, role: 'reach' },
    { level: 'Second drawer', icon: 'drawer', surface: 'drawer', role: 'drawer' },
    { level: 'Third drawer', icon: 'drawer', surface: 'drawer', role: 'drawer' },
    { level: 'Deep bottom drawer', icon: 'drawer', surface: 'drawer', role: 'low' },
  ],
  'under-bed': [
    { level: 'Front bay', icon: 'drawer', surface: 'drawer', eye: true, role: 'bay' },
    { level: 'Back bay', icon: 'drawer', surface: 'drawer', role: 'bay' },
  ],
  'under-sink': [
    { level: 'Top drawer', icon: 'drawer', surface: 'drawer', eye: true, role: 'reach' },
    { level: 'Second drawer', icon: 'drawer', surface: 'drawer', role: 'drawer' },
    { level: 'Cabinet: upper zone', icon: 'middle', surface: 'shelf', role: 'mid' },
    { level: 'Cabinet: floor', icon: 'down', surface: 'floor', role: 'floor' },
  ],
  'counter': [
    { level: 'Upper cabinet: top shelf', icon: 'up', surface: 'shelf', role: 'high' },
    { level: 'Upper cabinet: eye level', icon: 'eye', surface: 'shelf', eye: true, role: 'reach' },
    { level: 'Counter surface', icon: 'middle', surface: 'worktop', role: 'surface' },
    { level: 'Drawers', icon: 'drawer', surface: 'drawer', role: 'drawer' },
    { level: 'Lower cabinet', icon: 'down', surface: 'shelf', role: 'low' },
  ],
  'garage-rack': [
    { level: 'Top shelf', icon: 'up', surface: 'shelf', role: 'high' },
    { level: 'Upper shelf', icon: 'up', surface: 'shelf', role: 'high' },
    { level: 'Eye level', icon: 'eye', surface: 'shelf', eye: true, role: 'reach' },
    { level: 'Lower shelf', icon: 'down', surface: 'shelf', role: 'low' },
    { level: 'Floor level', icon: 'down', surface: 'floor', role: 'floor' },
  ],
  /* A platform hung from the ceiling. It has no eye level, no floor, and no
     doors — the whole point is that it is overhead and out of the way, which
     is also why only long-cycle storage belongs on it. */
  'overhead-rack': [
    { level: 'Rack deck: front half', icon: 'up', surface: 'shelf', eye: true, role: 'deck' },
    { level: 'Rack deck: back half', icon: 'up', surface: 'shelf', role: 'deck' },
  ],
  'workbench': [
    { level: 'Pegboard wall', icon: 'hook', surface: 'pegboard', role: 'reach' },
    { level: 'Upper shelf', icon: 'up', surface: 'shelf', role: 'high' },
    { level: 'Bench surface', icon: 'middle', surface: 'worktop', eye: true, role: 'surface' },
    { level: 'Bench drawers', icon: 'drawer', surface: 'drawer', role: 'drawer' },
    { level: 'Below the bench', icon: 'down', surface: 'floor', role: 'floor' },
  ],
  'fridge': [
    { level: 'Top shelf', icon: 'up', surface: 'shelf', role: 'high' },
    { level: 'Eye-level shelf', icon: 'eye', surface: 'shelf', eye: true, role: 'reach' },
    { level: 'Lower shelf', icon: 'middle', surface: 'shelf', role: 'mid' },
    { level: 'Crisper drawers', icon: 'drawer', surface: 'drawer', role: 'drawer' },
    { level: 'Door shelves', icon: 'door', surface: 'door', role: 'door' },
  ],
};

/* Two archetypes serve both shelved spaces and clothes closets, and the
   right level list differs: an L-shaped pantry is six shelves, an L-shaped
   closet is two runs of hanging with a shelf over each. Keyed by the SOURCE
   scenario's archetype so the content decides, not the space id. */
export const ARCHETYPE_LEVELS_FOR_SOURCE = {
  'l-run': {
    'closet-rod': [
      { level: 'Long run: top shelf', icon: 'up', surface: 'shelf', role: 'high', wall: 'back' },
      { level: 'Long run: hanging rod', icon: 'rod', surface: 'rod', eye: true, role: 'rod', wall: 'back' },
      { level: 'Corner: deep shelf', icon: 'middle', surface: 'shelf', role: 'mid', wall: 'back' },
      { level: 'Short run: hanging rod', icon: 'rod', surface: 'rod', role: 'rod', wall: 'right' },
      { level: 'Floor / corner', icon: 'down', surface: 'floor', role: 'floor', wall: 'floor' },
    ],
  },
};

/* Some setups are a smaller instance of their archetype: a tall narrow
   drawer tower is a drawer-bank, but so is a wide dresser, and a rolling
   tool chest has more, shallower drawers than either. Capping the level
   count here keeps the plan honest about how many zones actually exist.

   Only the entries that actually bite are listed: a cap at or above its
   archetype's template length is a no-op, and leaving those in reads as a
   constraint that is doing something. */
export const SETUP_LEVEL_CAP = {
  wallcab: 3, wallcabW: 3, wallshelf: 3, sideboard: 2, openshelf: 4,
};

/* The surfaces each archetype genuinely offers. Prose that names a surface
   the setup does not have is the other half of the bug — a tool chest plan
   telling the user to "hang hand tools on the pegboard", an open-shelving
   plan opening with "Empty the cabinet completely". */
export const ARCHETYPE_SURFACES = {
  'shelves':       ['shelf'],
  'cabinet':       ['shelf', 'door'],
  'l-run':         ['shelf', 'rod', 'floor'],
  // walk-in and L-run each cover pantries AND clothes closets, and a closet
  // hangs things — the surface list gates prose scrubbing, so it has to be
  // permissive enough for every space the archetype serves. Listing only
  // 'shelf' for l-run stripped every rod from L-shaped closets while the
  // steps went on telling the user to hang their work clothes.
  'walkin-u':      ['shelf', 'rod', 'floor'],
  'closet-rod':    ['shelf', 'rod', 'floor'],
  'closet-system': ['shelf', 'rod', 'drawer', 'floor'],
  'drawer-bank':   ['drawer'],
  'under-bed':     ['drawer'],
  'under-sink':    ['drawer', 'shelf', 'floor'],
  'counter':       ['shelf', 'worktop', 'drawer'],
  'garage-rack':   ['shelf', 'floor'],
  'overhead-rack': ['shelf'],
  'workbench':     ['pegboard', 'shelf', 'worktop', 'drawer', 'floor'],
  'fridge':        ['shelf', 'drawer', 'door'],
};

/* Surfaces a setup has beyond its archetype's. `shelves` draws open shelving,
   wall shelves and the reach-in pantry and linen closet alike, and only the
   reach-ins stand behind a door; `closet-rod` draws a wardrobe and a reach-in
   closet, and the closet's door is the one an over-the-door shoe rack hangs
   on. Keyed by archetype as well, so a reach-in whose photos resolved to a
   walk-in gets the walk-in's surfaces and nothing borrowed from the card.
   Before this, a reach-in's door rack came out of the honesty pass as a
   "Front shelf", its over-the-door step and door-rack product deleted, and
   the 3D view drew it as one more board. */
export const SETUP_SURFACES = {
  'shelves': { reachin: ['door'], reachinL: ['door'] },
  'closet-rod': { reachinC: ['door'] },
};

/** The surfaces a setup really has, drawn as `archetype`.
    @param {string} archetype @param {string|null} [setupId] @returns {string[]} */
export function surfacesFor(archetype, setupId) {
  const extra = (SETUP_SURFACES[archetype] || {})[setupId || ''] || [];
  return [...(ARCHETYPE_SURFACES[archetype] || []), ...extra];
}

/* Phrases that only make sense when a surface exists, and what to say when
   it does not. A null replacement means the whole sentence goes. */
/* `{n}` / `{ns}` expand to the archetype's OWN primary surface noun. That
   matters twice over: a replacement must never name a surface the setup
   also lacks (pegboard -> "drawer" on a wall cabinet said the user had
   drawers), and because the substituted noun is always a surface the
   archetype HAS, no later rule — which only fire for surfaces it LACKS —
   can match it. That is what stopped the rules cascading into each other
   and turning "The pegboard, shelf, and drawers already cover every zone"
   into "The shelf, shelf, and drawers…". */
const PRIMARY_NOUN = {
  'shelves': 'shelf', 'cabinet': 'shelf', 'l-run': 'shelf', 'walkin-u': 'shelf',
  'closet-rod': 'shelf', 'closet-system': 'shelf', 'drawer-bank': 'drawer',
  'under-bed': 'drawer', 'under-sink': 'drawer', 'counter': 'shelf',
  'garage-rack': 'shelf', 'overhead-rack': 'rack deck', 'workbench': 'bench',
  'fridge': 'shelf',
};

const PLURAL_NOUN = { shelf: 'shelves', drawer: 'drawers', bench: 'benches', 'rack deck': 'rack decks' };

/** @type {[string, [RegExp, string | ((...args: any[]) => string)][]][]} */
const SURFACE_PHRASES = [
  ['pegboard', [
    [/\bon the pegboard\b/gi, 'on the {n}'],
    [/\bpegboard wall\b/gi, '{n}'],
    [/\bpegboard\b/gi, '{n}'],
  ]],
  ['worktop', [
    [/\bthe bench surface\b/gi, 'the {n}'],
    [/\bbench surface\b/gi, '{n}'],
    [/\bon the bench\b/gi, 'on the {n}'],
    /* Emptying things out needs somewhere to put them, and that is the room's
       surface, not the unit's: "Empty all four drawers onto the drawer". */
    [/\bonto the counter\b/gi, 'onto a clear surface'],
    [/\bon the counter\b/gi, 'on a clear surface'],
    [/\bthe counter\b/gi, 'the {n}'],
  ]],
  ['door', [
    // Compound nouns before any rule ending in "door": under the bare "the
    // door" rule, "the door-mounted spice rack" became "the front
    // edge-mounted spice rack" in four pantry samples.
    [/\bdoor rack\b/gi, 'front {n}'],
    [/\bdoor-mounted\b/gi, 'front-facing'],
    // Longest first: "the door back" must not become "the front edge back".
    [/\bthe (?:back of the door|door back)\b/gi, 'the wall beside it'],
    [/\bon the (?:back of the )?door\b/gi, 'on the wall beside it'],
    [/\bthe (?:inside of the )?door\b/gi, 'the front edge'],
  ]],
  ['floor', [
    // Qualified forms first — "the cabinet floor" never matched "the floor",
    // so a wall shelf kept advising items "sit stable on the cabinet floor".
    [/\bthe (?:cabinet|closet|pantry|unit) floor\b/gi, 'the lowest level'],
    /* Only where the floor is being used as a STORAGE level. "Sweep the
       floor before you start" and "art happens at the table, not on the
       floor" are about the room, are true whatever the setup is, and became
       "sweep the lowest level" under a blanket rule. */
    [/\b(\w+)(\s+(?:up |out )?(?:on|onto|to) the floor)\b/gi,
      (m, verb, tail) => (/^(?:sweep|sweeps|vacuum|mop|clean|cleans|happens|happen|play|plays|spill|spills|fall|falls|drop|drops)$/i.test(verb)
        ? m : `${verb}${tail.replace(/the floor$/, 'the lowest level')}`)],
    [/\bfloor level\b/gi, 'lowest level'],
  ]],
  ['rod', [
    [/\bthe hanging rods\b/gi, 'the {ns}'],
    [/\bthe (?:hanging )?rod\b/gi, 'the {n}'],
    [/\bhanging rod\b/gi, '{n}'],
  ]],
  ['drawer', [
    // Number has to survive the swap: "the drawers are jammed shut" became
    // "the shelf are jammed shut".
    [/\bthe drawers\b/gi, 'the {ns}'],
    [/\bthe drawer\b/gi, 'the {n}'],
  ]],
];

/* A step or line that is ABOUT a surface the setup lacks cannot be reworded
   into something true — it has to go. */
const SURFACE_ONLY_LINES = {
  pegboard: /pegboard/i,
  worktop: /\bbench\b|\bcountertop\b/i,
  // A door-mounted rack, the inside-door surface, a door that opens or may
  // not hold the weight: reworded, they read "the front edge may not support
  // the weight" and "slide when the front edge opens".
  door: /\bdoor (?:rack|shelf|storage)\b|over-the-door|\bdoor-mounted\b|\binside[- ]door\b|\bdoors? (?:may|might|can(?:not|'t)?|won't|will|opens?|closes?|swings?)\b/i,
  rod: /\bhanging rod\b|\bhang(?:ing)? (?:clothes|shirts|items) on\b/i,
  // "Label every drawer" on a wall cabinet, "an under-sink cabinet" on open
  // wall shelves — the sentence is about a fitting the setup does not have,
  // and no wording makes it true. "Junk drawer" is idiomatic, so the
  // patterns are anchored to determiners rather than the bare noun, plus
  // the two forms the wall-shelf sample used without one: "Shallow drawers"
  // and "the vanity and drawers".
  drawer: /\bdrawer (?:divider|organizer|liner)s?\b|\b(?:every|each) drawer\b|\bunder-sink\b|\b(?:and|or|shallow|deep) drawers\b/i,
  floor: /\bfloor (?:bin|zone|space|pile)\b/i,
  shelf: /\b(?:upper|top|lower|middle) shelf\b/i,
};

export function rewriteForSurfaces(text, archetype, setupId) {
  if (!text) return text;
  const have = new Set(surfacesFor(archetype, setupId));
  let out = String(text);
  for (const [surface, rules] of SURFACE_PHRASES) {
    if (have.has(surface)) continue;
    for (const [re, to] of rules) {
      // Every replacement is written lowercase, so a match that opened a
      // sentence used to lowercase it: "The counter is cluttered." became
      // "the counter…". Carry the matched text's own capitalization across.
      // A rule may also supply a function when it needs to inspect context.
      out = out.replace(re, (...args) => {
        const match = args[0];
        const raw = typeof to === 'function' ? to(...args) : to;
        if (raw === match) return match;
        const noun = PRIMARY_NOUN[archetype] || 'shelf';
        const plural = PLURAL_NOUN[noun] || noun + 's';
        const replacement = raw.replace(/\{ns\}/g, plural).replace(/\{n\}/g, noun);
        return /^[A-Z]/.test(match) ? replacement.charAt(0).toUpperCase() + replacement.slice(1) : replacement;
      });
    }
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

/* Every prose field on a plan, reworded or dropped so nothing describes a
   fitting this setup does not have.

   This used to live inline inside projectOntoArchetype, which meant it ran in
   the middle of building a plan — and everything added afterwards (applyGoal,
   applyHousehold, applyAnswers, applyDims, the preference handlers) sailed
   straight past it. That is how a rolling tool chest with no wall behind it
   was told to "outline each tool on the pegboard", and how drawer setups were
   told "your shelves are 18″ deep". It also never ran at all for the setups
   whose archetype already matches their scenario's, since the projection is
   skipped there entirely.

   As a named pass it can run last, over the finished plan, where nothing can
   get added behind it. Patching the four known injection sites would have held
   only until someone added a fifth. */
export function scrubSurfaceProse(plan, archetype, setupId) {
  if (!plan || !archetype) return plan;
  const fix = (t) => rewriteForSurfaces(t, archetype, setupId);
  const drop = (t) => mentionsMissingSurface(t, archetype, setupId);

  /* The summary is a paragraph, so it gets sentence-level treatment: the whole
     thing can't be dropped for one bad clause, and rewording alone was not
     enough. Its opening is already rebuilt honestly by rewriteOpening, but the
     sentences after it come from the scenario and can describe another setup
     entirely — bathroom wall shelves were introduced correctly and then
     described as "an under-sink vanity cabinet plus two shallow drawers". */
  const bySentence = (t) => String(t || '')
    .split(/(?<=[.!?])\s+/)
    .filter(sentence => !drop(sentence))
    .map(fix)
    .join(' ').replace(/\s{2,}/g, ' ').trim();
  if (plan.summary) plan.summary = bySentence(plan.summary);
  plan.problems = (plan.problems || []).filter(p => !drop(p)).map(fix);
  plan.opportunities = (plan.opportunities || []).filter(o => !drop(o)).map(fix);
  plan.safetyNotes = (plan.safetyNotes || []).filter(n => !drop(n)).map(fix);
  plan.steps = (plan.steps || []).filter(s => !drop(s.task))
    .map(s => ({ ...s, task: fix(s.task), why: fix(s.why) }));
  // Titles need the rewrite too, not just the bodies: "5 metal shelves" on a
  // two-deck rack is title text.
  plan.existing = (plan.existing || []).filter(e => !drop(e.title + ' ' + e.detail))
    .map(e => ({ ...e, title: fix(e.title), detail: fix(e.detail) }));
  /* A sentence that ENUMERATES surfaces cannot be reworded into a true one —
     "The pegboard, shelf, and drawers already cover every zone" rewrites to
     "The shelf, shelf, and drawers…" whatever the replacement noun is. Gate
     these the same way steps and safety notes already are; the report shows a
     space-neutral line when the lede is empty and hides the callout when the
     don't-buy note is. */
  plan.existingLede = drop(plan.existingLede) ? '' : fix(plan.existingLede);
  /* By sentence, like the summary: a $0 budget appends its citation here
     (personalize.js applyBudget), and dropping the whole note for the
     scenario's door-mounted rack took "You set a $0 budget" with it. */
  plan.dontBuy = bySentence(plan.dontBuy);
  // Product purposes name surfaces too ("sort screws into the drawer").
  plan.productNeeds = (plan.productNeeds || []).map(n => ({ ...n, purpose: fix(n.purpose) }));
  return plan;
}

/* The archetype's own primary surface, and a rationale that is true of it.
   Used when a line has to be replaced rather than reworded. */
const NOUN_SURFACE = { shelf: 'shelf', drawer: 'drawer', bench: 'worktop', 'rack deck': 'shelf' };
const NOUN_ROLE = { shelf: 'mid', drawer: 'drawer', bench: 'surface', 'rack deck': 'deck' };
const primaryNoun = (archetype) => PRIMARY_NOUN[archetype] || 'shelf';

/* ---------- The same honesty check, for a plan that came from photos ----------

   projectOntoArchetype is only reachable from getDemoScenario, so everything
   above protected the offline path and nothing at all in production. A model
   plan could describe a pegboard on a setup drawn without one.

   The check it needs is not the same one, though, and running the projection
   would be worse than the bug: those map rows are levels somebody photographed,
   and replacing them with a template deletes what the user can see in their own
   picture. So the structure is left exactly as the model read it, and only the
   language is brought into line.

   Into line with WHAT is the load-bearing part. The archetype passed here is
   whatever resolveLayout settled on — which is the shape the 3D view draws. If
   the photos won that decision, the model's own words already match and this is
   very nearly a no-op. If the user's setup card won, the report stops describing
   a space the picture beside it does not show. Either way the two agree, which
   is the actual guarantee; picking a winner and applying it in one place only is
   how they came apart. */
export function enforceArchetypeHonesty(plan, archetype, setupId) {
  if (!plan || !archetype || !ARCHETYPE_SURFACES[archetype]) return plan;
  const have = new Set(surfacesFor(archetype, setupId));
  const fix = (t) => rewriteForSurfaces(t, archetype, setupId);
  const noun = primaryNoun(archetype);
  const fallbackWhy = ROLE_WHY[NOUN_ROLE[noun]] || ROLE_WHY.mid;

  /* Drafted, then committed only if the result is still a plan. A wholesale
     disagreement — the model read a workbench where the card says drawer bank —
     scrubs away most of the steps, and a report with two steps left in it is a
     worse answer than one that describes the wrong furniture. When that
     happens the model's reading is kept whole and the conflict is recorded
     rather than resolved by deletion. It should be rare: the edge function is
     told to classify to the chosen setup when the user picked one. */
  const draft = structuredClone(plan);
  const commit = () => {
    const before = (plan.steps || []).length;
    const after = (draft.steps || []).length;
    if (before && after < Math.ceil(before / 2)) {
      plan.archetypeConflict = archetype;
      return plan;
    }
    Object.assign(plan, draft);
    delete plan.archetypeConflict;
    return plan;
  };

  scrubSurfaceProse(draft, archetype, setupId);

  draft.map = (draft.map || []).map((row) => ({
    ...row,
    /* Never dropped, only reworded. A level the model saw is a level that
       exists; the sentence about it can be wrong without the shelf being. */
    zone: fix(row.zone),
    why: mentionsMissingSurface(row.why, archetype, setupId) ? fallbackWhy : fix(row.why),
    level: fix(row.level),
    /* A row's surface decides how its contents are drawn, so 'rod' left on a
       drawer bank hangs shirts inside a tool chest. Point it at the shape's own
       surface rather than at nothing: null would fall through to the layout's
       guess, which is the same answer by a longer route. */
    surface: (row.surface && !have.has(row.surface))
      ? (NOUN_SURFACE[noun] || 'shelf') : row.surface,
    safety: row.safety && row.safety.why
      ? { ...row.safety, why: fix(row.safety.why) } : row.safety,
  }));

  draft.productNeeds = (draft.productNeeds || [])
    .filter((p) => !mentionsMissingSurface(p.purpose, archetype, setupId))
    .filter((p) => !(p.type === 'door-rack' && !have.has('door')))
    .filter((p) => !(p.type === 'hook-rack' && !have.has('pegboard')))
    /* A drawer organizer is a cutlery or divider tray. The first real fridge
       plan asked for one as a "Tray to contain raw meat", and the catalog's
       drawer organizers are a silverware tray and a utensil insert. Food in a
       fridge goes in a clear bin. */
    .map((p) => (archetype === 'fridge' && p.type === 'drawer-organizer' ? { ...p, type: 'clear-bin' } : p))
    .map((p) => ({ ...p, purpose: fix(p.purpose) }));

  alignTargetZones(draft);
  return commit();
}

/* True when the line is unsalvageable for this archetype. */
export function mentionsMissingSurface(text, archetype, setupId) {
  if (!text) return false;
  const have = new Set(surfacesFor(archetype, setupId));
  for (const [surface, re] of Object.entries(SURFACE_ONLY_LINES)) {
    if (!have.has(surface) && re.test(text)) return true;
  }
  return false;
}

/* ---------- Opening sentence ----------
   Every scenario opens by describing the unit, and every one of those
   descriptions is hardcoded: "A 48-inch-wide metal shelving unit with five
   shelves" led a report whose masthead chip, two lines above, read the 14′
   the user had just measured. The rest of the summary describes the mess
   (which is scenario content and stays); only the leading claim about the
   furniture is rebuilt from what the user actually told us. */

const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six',
  'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/* Local, so this module stays free of wizard imports. The metric branch is the
   same rounding choice fmtIn makes — whole centimetres, which is finer than the
   inch it replaces, rather than a converted-then-rounded imperial value. */
function ft(inches, metric) {
  if (metric) return Math.round(inches * 2.54) + ' cm';
  const total = Math.round(inches);
  const f = Math.floor(total / 12), i = total % 12;
  if (!f) return i + '″';
  return i ? `${f}′${i}″` : `${f}′`;
}

const ROOMY_ARCHETYPES = new Set(['walkin-u', 'l-run']);

/* Exported so the 3D viewer can name a level control after the thing the user
   is actually adjusting: "Shelves" on a cabinet, "Drawers" on a drawer bank,
   "Zones" in a walk-in. */
export const LEVEL_NOUN = {
  'drawer-bank': 'drawers', 'under-bed': 'bays', 'under-sink': 'zones',
  'closet-rod': 'zones', 'closet-system': 'zones', 'workbench': 'zones',
  'counter': 'zones', 'walkin-u': 'zones', 'l-run': 'zones',
  'overhead-rack': 'deck halves', 'fridge': 'zones',
};
/* "has one shelves" — a level count of 1 is reachable once the content rules
   drop an emptied level, so the noun needs a singular. */
const LEVEL_NOUN_ONE = {
  shelves: 'shelf', drawers: 'drawer', bays: 'bay', zones: 'zone',
  'deck halves': 'deck half',
};

/* The wizard's setup labels are card captions, not noun phrases — "Butler's",
   "L-shaped", "Reach-in", "Counter + uppers". Dropping one into a sentence
   needs the full noun, and whether it takes has/have is not derivable from
   the spelling ("Vanity with drawers" is singular, "Wall shelves" is not).
   37 entries, one per SETUP_TYPES id. [noun, isPlural] */
export const SETUP_NOUN = {
  cabinet: ['pantry cabinet', false], reachin: ['reach-in pantry', false],
  walkin: ['walk-in pantry', false], lshape: ['L-shaped pantry', false],
  butler: ['butler’s pantry', false],
  counterup: ['counter and upper cabinets', true], lshapeK: ['L-shaped cabinet run', false],
  tallcabK: ['tall kitchen cabinet', false], openshelf: ['open kitchen shelving', false],
  incounter: ['in-counter drawers', true], tower: ['drawer tower', false],
  sideboard: ['sideboard', false],
  topfreezer: ['top-freezer fridge', false], bottomfreezer: ['bottom-freezer fridge', false],
  sidebyside: ['side-by-side fridge', false], frenchdoor: ['French-door fridge', false],
  wardrobe: ['wardrobe', false], reachinC: ['reach-in closet', false],
  walkinC: ['walk-in closet', false], lshapeC: ['L-shaped closet', false],
  builtin: ['built-in closet', false],
  dresser: ['dresser', false], chest: ['tall chest of drawers', false],
  underbed: ['under-bed drawers', true],
  undersink: ['under-sink cabinet', false], vanitydr: ['vanity', false],
  wallshelf: ['bathroom wall shelves', true],
  cabinetL: ['linen cabinet', false], reachinL: ['reach-in linen closet', false],
  walkinL: ['walk-in linen closet', false], lshapeL: ['L-shaped linen closet', false],
  utility: ['utility shelving', false], wallcab: ['garage wall cabinets', true],
  overhead: ['overhead rack', false],
  bench: ['workbench', false], toolchest: ['rolling tool chest', false],
  wallcabW: ['workshop wall cabinets', true],
};

/* `sized` says where the numbers came from: 'measured' by the user, 'photos'
   when the photo read estimated them, 'typical' when they are the setup card's
   own defaults. "Measured at" over a default told people we had measured a
   cabinet nobody had touched. */
const SIZED_AT = {
  measured: 'measured at', photos: 'estimated from your photos at', typical: 'at a typical size of',
};
export function describeSetup({ archetype, setupId, dims, levelCount, metric, sample = false, sized = 'measured' }) {
  const entry = SETUP_NOUN[setupId];
  if (!entry) return '';
  const [name, plural] = entry;
  /* No measurements (a restored space that never had them, the landing
     sample). The hardcoded "A 48-inch-wide unit…" must still go — it is a
     claim about someone else's furniture either way — so describe the setup
     without a size rather than leaving the false sentence in place. The
     sample is nobody's, and its masthead says so: "Your pantry cabinet"
     under "Sample plan · not based on your space" contradicted it. */
  if (!dims || !dims.w_in || !dims.h_in) {
    const many = LEVEL_NOUN[archetype] || 'shelves';
    const n = levelCount === 1 ? (LEVEL_NOUN_ONE[many] || many) : many;
    return `${sample ? 'The sample' : 'Your'} ${name} ${plural ? 'have' : 'has'} ${COUNT_WORDS[levelCount] || levelCount} ${n} to work with.`;
  }
  const many = LEVEL_NOUN[archetype] || 'shelves';
  const noun = levelCount === 1 ? (LEVEL_NOUN_ONE[many] || many) : many;
  const count = COUNT_WORDS[levelCount] || String(levelCount);
  const size = ROOMY_ARCHETYPES.has(archetype) && dims.d_in
    ? `${ft(dims.w_in, metric)} × ${ft(dims.d_in, metric)} and ${ft(dims.h_in, metric)} tall`
    : `${ft(dims.w_in, metric)} wide and ${ft(dims.h_in, metric)} tall`;
  return `Your ${name}, ${SIZED_AT[sized] || SIZED_AT.measured} ${size}, ${plural ? 'have' : 'has'} ${count} ${noun} to work with.`;
}

/* Swap the scenario's leading furniture claim for the measured one, keeping
   every sentence after it. */
/* Replace the leading sentence only when it is in fact a claim about the
   furniture's size or shelf count — that is the sentence the measurements
   contradict. Anything else is diagnosis the user needs, so the measured
   sentence goes in front of it instead of over it. */
const FURNITURE_CLAIM_RE = /\b\d+[- ]?inch|\bfoot\b|\bfeet\b|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)[- ](?:shelf|shelves|drawer|drawers|level|levels|tier)\b|\b\d+\s*(?:shelves|shelf|drawers|drawer|levels)\b/i;

export function rewriteOpening(summary, opening) {
  if (!opening) return summary;
  const sentences = String(summary || '').split(/(?<=[.!?])\s+/).filter(Boolean);
  if (!sentences.length) return opening;
  const replaceable = FURNITURE_CLAIM_RE.test(sentences[0]);
  const rest = (replaceable ? sentences.slice(1) : sentences).join(' ').trim();
  return rest ? `${opening} ${rest}` : opening;
}

/* ---------- Content the shape cannot physically hold ----------
   Structure is not the only thing a setup determines. A ceiling rack is
   reached overhead, usually off a ladder, so hoisting solvents and heavy
   power tools onto it is not a worse plan — it is a dangerous one. The
   scenario cannot know: it was written for a floor-standing garage rack
   where "keep chemicals high" is exactly right.

   Excluded categories are not silently dropped. The plan says where they
   belong instead, because "we left your solvents out of this plan" is the
   part the user needs to read. */
const ARCHETYPE_CONTENT_RULES = {
  'overhead-rack': {
    excludeFlags: ['heavy', 'chemical', 'sharp'],
    excludeZone: /chemical|paint|solvent|hazard|heavy|power tool|automotive|frequently used|daily/i,
    note: 'Nothing heavy, sharp, or chemical goes on the overhead rack. It is all lifted above your head. Keep those at waist height or lower, and give the rack the light, bulky things you need a few times a year.',
  },
  'under-bed': {
    excludeFlags: ['chemical'],
    excludeZone: /chemical|cleaning suppl/i,
    note: 'Under-bed bays stay for textiles and flat goods; cleaning chemicals do not belong in a sleeping room.',
  },
};

const HAZARD_FLAGS = ['heavy', 'chemical', 'sharp'];

/* The rule for a shape, for a caller adding things to a plan after it was
   built: a category the user ticks is placed by applyCategoryEdits, which
   runs after the projection that applied the rule, so without this a ticked
   "Paint & chemicals" landed on the ceiling rack under the note saying it
   never goes there. */
export function contentRuleFor(archetype) {
  const rule = ARCHETYPE_CONTENT_RULES[archetype];
  return rule ? {
    excludes: (name) => rule.excludeZone.test(String(name || '')),
    excludesFlags: (flags) => (flags || []).some(f => (rule.excludeFlags || []).includes(f)),
    note: rule.note,
  } : null;
}

function applyContentRules(plan, archetype) {
  const rule = ARCHETYPE_CONTENT_RULES[archetype];
  if (!rule) return;
  const flags = new Set(rule.excludeFlags || []);
  let removed = false;
  plan.map.forEach(m => {
    const before = (m.items || []).length;
    const keptItems = (m.items || []).filter(it => !(it.flags || []).some(f => flags.has(f)));
    const segs = String(m.zone || '').split(' · ').filter(Boolean);
    const keptZone = segs.filter(seg => !rule.excludeZone.test(seg));
    if (keptItems.length !== before || keptZone.length !== segs.length) removed = true;
    /* Never re-admit what the rule just excluded. The old fallback restored
       the original list whenever a level came out empty, so a rack whose
       every item was hazardous got all of them back — under a note saying
       they do not belong there. An empty level is dropped instead. */
    m.items = keptItems;
    m.zone = keptZone.length ? keptZone.join(' · ')
      : keptItems.map(i => i.name).slice(0, 3).join(' · ');
    /* The flag existed because of the items that just left. Leaving it puts
       a "keep high" badge on holiday decorations. */
    if (m.safety && m.safety.flag && !keptItems.some(it => (it.flags || []).some(f => HAZARD_FLAGS.includes(f)))) {
      m.safety = { flag: null, why: null };
    }
  });
  // A level with nothing left in it is not a level.
  plan.map = plan.map.filter(m => m.zone && m.zone.trim() && (m.items || []).length);
  plan.map.forEach((m, i) => { m.shelfIndex = i; });
  // A plan needs at least one eye row. If the rule dropped the level that
  // carried it, the top surviving level takes it.
  if (!plan.map.some(m => m.eye) && plan.map.length) plan.map[0].eye = true;
  plan.geometry = { ...(plan.geometry || {}), shelfCount: plan.map.length };
  // The category chips render from plan.categories, so leaving the excluded
  // ones there put "Chemicals & paint" back on a ceiling-rack plan — and
  // applyCategoryEdits would have re-seeded them into a zone.
  plan.categories = (plan.categories || []).filter(c => !rule.excludeZone.test(c));
  if (removed) {
    plan.safetyNotes = plan.safetyNotes || [];
    if (!plan.safetyNotes.includes(rule.note)) plan.safetyNotes.unshift(rule.note);
  }
}

/* A scenario's safety notes and rationales argue from a shelf hierarchy
   ("on the top shelf", "on a lower shelf", "at waist height"). Two archetypes
   have no hierarchy to argue from — a two-bay under-bed drawer and a ceiling
   rack — so those sentences are false there rather than merely imprecise. */
const HEIGHT_ARGUMENT_RE = /\b(?:top|upper|lower|lowest|bottom|middle|eye[- ]level)\s+shelf\b|\bwaist height\b|\bon the floor\b|\bfall from (?:height|above)\b/i;
const NO_HEIGHT_HIERARCHY = new Set(['overhead-rack', 'under-bed']);

function dropHeightArguments(plan, archetype) {
  if (!NO_HEIGHT_HIERARCHY.has(archetype)) return;
  const keep = (t) => String(t || '').split(/(?<=[.!])\s+/).filter(s => !HEIGHT_ARGUMENT_RE.test(s)).join(' ').trim();
  plan.safetyNotes = (plan.safetyNotes || []).filter(n => !HEIGHT_ARGUMENT_RE.test(n));
  plan.opportunities = (plan.opportunities || []).filter(o => !HEIGHT_ARGUMENT_RE.test(o));
  plan.problems = (plan.problems || []).filter(p => !HEIGHT_ARGUMENT_RE.test(p));
  plan.steps = (plan.steps || []).filter(s => !HEIGHT_ARGUMENT_RE.test(s.task))
    .map(s => ({ ...s, why: keep(s.why) || s.why }));
  plan.map.forEach(m => {
    const w = keep(m.why);
    if (w) m.why = w;
    /* Rewrite the reason, never drop the flag. Nulling safety here threw
       away the hazard marker the bucket merge had gone out of its way to
       carry across — the sentence was stale, the hazard was not. */
    if (m.safety && m.safety.why && HEIGHT_ARGUMENT_RE.test(m.safety.why)) {
      const kept = keep(m.safety.why);
      m.safety = { ...m.safety, why: kept || 'Keep this zone out of easy reach.' };
    }
  });
}

/* ---------- The projection ---------- */

function levelsFor(archetype, setupId, sourceArchetype) {
  const bySource = ARCHETYPE_LEVELS_FOR_SOURCE[archetype];
  const template = (bySource && bySource[sourceArchetype])
    || ARCHETYPE_LEVELS[archetype] || ARCHETYPE_LEVELS.shelves;
  const cap = SETUP_LEVEL_CAP[setupId] || template.length;
  // NOT clamped by the scenario's row count. Clipping to it deleted the
  // levels that define the setup: a "Counter + uppers" run took its three
  // rows from the cabinet scenario and lost both its drawers and its lower
  // cabinet, on a card that says "Cabinets above and below a counter".
  const n = Math.max(1, Math.min(template.length, cap));
  // Take the first n slots. Templates run top-to-bottom with the incidental
  // slot last (a cabinet's door rack, a walk-in's floor), so truncating from
  // the end drops the optional level rather than a defining one — a
  // "Built-in + drawers" closet keeps its drawer bank, and a shallow wall
  // cabinet stops filing large items on a door rack it may not have.
  const slots = template.slice(0, n).map(l => ({ ...l }));
  /* A run cut short still has a bottom. The first three of the five shelves
     ended on "Middle shelf", the lowest board of a three-shelf wall unit, so a
     cut that leaves a middle level last swaps in the template's own lowest
     level of that surface ("Bottom shelf", a cabinet's "Lower shelf"). */
  const last = slots[slots.length - 1];
  if (n < template.length && last.role === 'mid') {
    const bottom = [...template].reverse().find(l => l.surface === last.surface);
    if (bottom) slots[slots.length - 1] = { ...bottom };
  }
  // The plan contract wants at least one eye-level row per plan and at most
  // one per wall (a walk-in marks one on each wall it shelves; rows with no
  // wall count as one). The templates satisfy the per-wall half themselves;
  // if truncation removed the eye row, promote the most reachable remaining
  // slot so the per-plan half holds too.
  if (!slots.some(s => s.eye)) slots[Math.min(1, slots.length - 1)].eye = true;
  return slots;
}

/* Merge the scenario's rows down to `n` buckets, preserving order and never
   leaving a slot empty: a 5-row scenario on a 4-drawer chest must fill all
   four. Every row lands somewhere, so a 5-shelf pantry projected onto a
   2-level overhead rack keeps every category rather than silently losing
   three shelves' worth of the user's things. */
/* Returns [{ slot, rows }] for the slots that ended up with content, so the
   slot a bucket belongs to can never drift from its index. */
function bucketRows(rows, slots) {
  const pair = (buckets) => buckets
    .map((b, i) => ({ slot: slots[i], rows: b }))
    .filter(x => x.rows && x.rows.length);
  /* When the source rows carry more than one kind of surface, WHICH slot a
     row lands on matters more than its position: an L-shaped closet's rod
     slots must get the rows that were hanging, or the plan files work shirts
     on a corner shelf and out-of-season coats on the rail. */
  const sourceSurfaces = new Set(rows.map(r => r.surface).filter(Boolean));
  const targetSurfaces = new Set(slots.map(s => s.surface));
  if (sourceSurfaces.size > 1 && targetSurfaces.size > 1) return pair(alignBySurface(rows, slots));
  return pair(alignByDepth(rows, slots));
}

/* How far down its unit a level sits, 0 the top and 1 the floor, read from
   what the level is for rather than where it came in the list. Position was
   the old rule, and it holds only when the scenario and the setup run top to
   bottom in the same steps: a vanity's top drawer is its most reachable level
   and a wall shelf's top board its least, so dealing rows out in order put
   the bathroom's morning routine on the top wall shelf and its chemical caddy
   at eye level. A keep-high hazard and the everyday row say where they belong
   outright; every other row goes by its level's name. */
const ROLE_DEPTH = {
  high: 0, deck: 0, reach: 0.3, rod: 0.3, pegboard: 0.3, surface: 0.45,
  mid: 0.5, door: 0.5, drawer: 0.6, bay: 0.6, low: 0.8, floor: 1,
};
function rowDepth(row) {
  if (row.safety && row.safety.flag === 'keep-high') return ROLE_DEPTH.high;
  if (row.eye) return ROLE_DEPTH.reach;
  return ROLE_DEPTH[levelRole(row.level) || ''] ?? ROLE_DEPTH.mid;
}
const slotDepth = (slot) => ROLE_DEPTH[slot.role] ?? ROLE_DEPTH.mid;

/* Rows and slots each sorted by depth, then cut into one contiguous run of
   rows per slot at the least total distance between where a row belongs and
   where it lands. Contiguous keeps the unit's order (nothing jumps over a
   shelf to land above what was above it), and every slot gets a row when
   there are enough to go round. The small size term splits ties evenly, so
   two equal bays share a dresser instead of one taking all of it, and an
   exact tie goes to the larger earlier run, the split the old positional rule
   made: a ceiling rack's two decks are the same depth, and splitting its five
   rows the other way let the merge cap drop the sports gear for hardware. */
function alignByDepth(rows, slots) {
  const n = slots.length;
  const src = rows.length < n ? splitRows(rows, n) : rows;
  const sorted = (xs, depth) => xs.map((x, i) => ({ x, i, d: depth(x) }))
    .sort((a, b) => a.d - b.d || a.i - b.i);
  const R = sorted(src, rowDepth), S = sorted(slots, slotDepth);
  const m = R.length, fill = m >= n;
  const cost = (j, a, b) => {
    let c = 1e-3 * (b - a) * (b - a);
    for (let t = a; t < b; t++) c += Math.abs(R[t].d - S[j].d);
    return c;
  };
  // best[j][k]: least cost of the first k rows on the first j slots.
  const best = Array.from({ length: n + 1 }, () => Array(m + 1).fill(Infinity));
  const cut = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
  best[0][0] = 0;
  for (let j = 0; j < n; j++) {
    for (let b = 0; b <= m; b++) {
      for (let a = 0; a <= b; a++) {
        if (fill && a === b) continue;
        const c = best[j][a] + cost(j, a, b);
        if (c <= best[j + 1][b] + 1e-9) { best[j + 1][b] = c; cut[j + 1][b] = a; }
      }
    }
  }
  const buckets = slots.map(() => []);
  for (let j = n, b = m; j > 0; j--) {
    const a = cut[j][b];
    buckets[S[j - 1].i] = R.slice(a, b).sort((x, y) => x.i - y.i).map(r => r.x);
    b = a;
  }
  return buckets;
}

/* Greedy surface-first assignment, preserving source order within a surface. */
function alignBySurface(rows, slots) {
  const pool = rows.map((r, i) => ({ r, i, used: false }));
  const buckets = slots.map(() => []);
  const takeFirst = (pred) => {
    const e = pool.find(x => !x.used && pred(x));
    if (e) { e.used = true; return e.r; }
    return null;
  };
  // 1. exact surface match, in order
  slots.forEach((slot, s) => {
    const row = takeFirst(x => x.r.surface === slot.surface);
    if (row) buckets[s].push(row);
  });
  // 2. anything still unplaced fills the still-empty slots, in order
  slots.forEach((slot, s) => {
    if (buckets[s].length) return;
    const row = takeFirst(() => true);
    if (row) buckets[s].push(row);
  });
  // 3. leftovers merge into the nearest slot that already shares their surface
  pool.filter(x => !x.used).forEach(x => {
    let target = buckets.findIndex((b, s) => b.length && slots[s].surface === x.r.surface);
    if (target < 0) target = buckets.findIndex(b => b.length);
    if (target < 0) target = 0;
    buckets[target].push(x.r);
    x.used = true;
  });
  /* 4. An empty slot borrows from whichever bucket can spare content —
     same surface first, then any splittable one. Restricting donors to a
     matching surface starved the slots that define the setup: a "Built-in +
     drawers" closet has no drawer row to inherit from, so its drawer bank
     came out empty on the one card that advertises it. */
  const splittable = (c) => c.length === 1 && (c[0].items || []).length > 1
    && String(c[0].zone || '').split(' · ').length > 1;
  buckets.forEach((b, s) => {
    if (b.length) return;
    let donor = buckets.findIndex((c, j) => splittable(c) && slots[j].surface === slots[s].surface);
    if (donor < 0) {
      // the fullest splittable bucket, so the busiest level sheds first
      donor = buckets.reduce((best, c, j) => (splittable(c)
        && (best < 0 || (c[0].items || []).length > (buckets[best][0].items || []).length)) ? j : best, -1);
    }
    if (donor < 0) return;
    const [head, tail] = splitRows(buckets[donor], 2);
    if (!head || !tail) return;
    buckets[donor] = [head];
    buckets[s] = [tail];
  });
  return buckets;
}

/* Fewer scenario rows than the setup has levels. Rather than leave the
   defining levels empty (a counter run with no drawers and no lower
   cabinet), split the fullest rows until every level has something. A row
   with one item cannot be split, so this stops when nothing is divisible —
   fewer, honest levels beat invented ones. */
function splitRows(rows, n) {
  const out = rows.map(r => ({ ...r, items: [...(r.items || [])] }));
  const segsOf = (r) => String(r.zone || '').split(' · ').filter(Boolean);
  while (out.length < n) {
    let best = -1, bestScore = 1;
    out.forEach((r, i) => {
      const score = Math.min(segsOf(r).length, (r.items || []).length);
      if (score > bestScore) { bestScore = score; best = i; }
    });
    if (best < 0) break;
    const row = out[best];
    const segs = segsOf(row), items = row.items || [];
    const sMid = Math.ceil(segs.length / 2), iMid = Math.ceil(items.length / 2);
    const head = { ...row, zone: segs.slice(0, sMid).join(' · '), items: items.slice(0, iMid) };
    const tail = { ...row, zone: segs.slice(sMid).join(' · '), items: items.slice(iMid),
      // A hazard flag belongs with the items that earned it; keep it on the
      // half that still holds a flagged item.
      safety: items.slice(iMid).some(it => (it.flags || []).some(f => ['heavy', 'chemical', 'sharp'].includes(f)))
        ? row.safety : { flag: null, why: null } };
    if (!head.zone || !tail.zone || !head.items.length || !tail.items.length) break;
    out.splice(best, 1, head, tail);
  }
  return out;
}

/* How much a single merged level may advertise. Beyond this a zone reads as
   a dumping list rather than a plan, and the shelf drawing runs out of room. */
const MERGED_MAX = 6;

function joinUnique(parts, sep) {
  return [...new Set(parts.filter(Boolean))].join(sep);
}

/* Re-project a raw scenario plan onto the structure of the chosen setup.
   Mutates and returns the plan. Safe to call with an unknown archetype. */
export function projectOntoArchetype(plan, archetype, setupId, opts = {}) {
  if (!plan || !Array.isArray(plan.map) || !ARCHETYPE_LEVELS[archetype]) return plan;
  // The rows as the scenario wrote them: alignTargetZones reads each need's
  // target against these to learn what kind of level it was asking for.
  const sourceRows = plan.map.map(r => ({ ...r }));
  const rewrite = (t) => rewriteForSurfaces(t, archetype, setupId);
  const slots = levelsFor(archetype, setupId, opts.sourceArchetype);
  const buckets = bucketRows(plan.map, slots);
  // How far down its wall each row sits, 0 being that wall's top shelf.
  // Counted over the rows that made it into the plan rather than over the
  // template, so the tiers on a wall stay contiguous when a slot came out
  // empty and was dropped, the same way shelfIndex is renumbered below.
  const tiers = new Map();
  const tierOn = (wall) => { const t = tiers.get(wall) || 0; tiers.set(wall, t + 1); return t; };

  plan.map = buckets.map(({ slot, rows }, i) => {
    const base = rows[0];
    const merged = rows.length === 1 ? base : {
      ...base,
      // Label and item list are capped together. Capping only `items` left
      // the zone advertising nine categories over six things, so the shelf
      // map and the 3D view disagreed about what is on the level.
      zone: joinUnique(rows.flatMap(r => String(r.zone || '').split(' · ')), ' · ')
        .split(' · ').slice(0, MERGED_MAX).join(' · '),
      // NOT a concatenation of the originals: each was written for the height
      // its row used to sit at, so joining them made a ceiling rack argue
      // that "heavy power tools are safer on lower shelves". One true
      // sentence for the level they have all landed on instead.
      why: ROLE_WHY[slot.role] || base.why,
      items: rows.flatMap(r => r.items || []).slice(0, MERGED_MAX),
      // A hazard flag anywhere in the bucket has to survive the merge.
      safety: rows.map(r => r.safety).find(s => s && s.flag) || base.safety,
    };
    return {
      ...merged,
      // Rows that pass through 1:1 need the surface scrub too — they were the
      // one field it never reached, so a wall shelf kept a rationale about
      // items sitting "on the cabinet floor".
      zone: rewrite(merged.zone),
      /* A rationale ABOUT a fitting the setup lacks cannot be reworded into
         a true one — "The bench is a work area, not storage" on a rolling
         tool chest. Merged rows already fall back to the level's own reason;
         unmerged ones need the same escape hatch. */
      why: mentionsMissingSurface(merged.why, archetype)
        ? (ROLE_WHY[slot.role] || rewrite(merged.why))
        : rewrite(merged.why),
      safety: merged.safety && merged.safety.why
        ? { ...merged.safety, why: rewrite(merged.safety.why) } : merged.safety,
      level: slot.level,
      icon: slot.icon,
      surface: slot.surface,
      eye: !!slot.eye,
      // The template's own word for the level, so alignTargetZones does not
      // have to guess it back from the name.
      role: slot.role,
      shelfIndex: i,
      // Which wall, and how far down it. Only the multi-wall templates say;
      // a single unit's rows carry neither field, and the report keys its
      // wall chapters on the field being present, so absent is not null.
      ...(slot.wall ? { wall: slot.wall, tier: tierOn(slot.wall) } : {}),
    };
  });

  // geometry.shelfCount is the plan contract's "how many levels are there";
  // it must equal the row count or the 3D view and the schema disagree.
  plan.geometry = { ...(plan.geometry || {}), shelfCount: plan.map.length };
  if (Array.isArray(plan.geometry.shelfYFracs) && plan.geometry.shelfYFracs.length !== plan.map.length) {
    delete plan.geometry.shelfYFracs;   // normalizeGeometry regenerates evenly
  }
  plan.layout = { type: archetype };

  // Prose and product needs that name a surface this setup does not have.
  plan.summary = rewriteForSurfaces(rewriteOpening(plan.summary, describeSetup({
    archetype, setupId, dims: opts.dims, levelCount: plan.map.length, metric: opts.metric, sample: opts.sample, sized: opts.sized,
  })), archetype, setupId);
  scrubSurfaceProse(plan, archetype, setupId);

  // Order matters: the height-argument sweep would otherwise delete the very
  // note applyContentRules adds, since that note names a height on purpose.
  dropHeightArguments(plan, archetype);
  applyContentRules(plan, archetype);

  const have = surfacesFor(archetype, setupId);
  plan.productNeeds = (plan.productNeeds || [])
    .filter(p => !mentionsMissingSurface(p.purpose, archetype, setupId))
    .filter(p => !(p.type === 'door-rack' && !have.includes('door')))
    .filter(p => !(p.type === 'hook-rack' && !have.includes('pegboard')))
    .map(p => ({ ...p, purpose: rewriteForSurfaces(p.purpose, archetype, setupId) }))
    .map(p => fitNeedToSpace(p, opts.dims));
  alignTargetZones(plan, sourceRows);

  return plan;
}

/* A need carries the size its own scenario had room for, and the scenario was
   written for one space: the bathroom's turntable is sized for the deep corner
   of an under-sink cabinet, and projected onto a 9-inch wall shelf it still
   asked for 10 inches of depth. The report already caps its search links at
   the measured depth; the 3D view drew the wish and warned that it did not
   fit. Cap the wish at what the setup can hold. Two inches off the measured
   depth is the carcass back and a drawer front, the shallowest surface a
   setup draws; 3.5 off the width is the builders' usable width, the carcass
   sides and the play inside them. Height is left alone: the level list
   decides that, and the placer says so per row. */
export function fitNeedsToSpace(plan, dims) {
  if (plan && Array.isArray(plan.productNeeds)) plan.productNeeds = plan.productNeeds.map(p => fitNeedToSpace(p, dims));
  return plan;
}

function fitNeedToSpace(need, dims) {
  if (!need || !need.maxDims || !dims) return need;
  // Racks hang on a door or a wall, outside the carcass; the catalog says the
  // same when it judges their fit.
  if (need.type === 'door-rack' || need.type === 'hook-rack') return need;
  const depth = Number(dims.d_in);
  const width = Number(dims.w_in);
  const caps = {
    d_in: depth > 0 ? Math.max(4, depth - 2) : null,
    w_in: width > 0 ? Math.max(6, width - 3.5) : null,   // the builders' usable width
  };
  let maxDims = need.maxDims;
  for (const axis of ['d_in', 'w_in']) {
    if (caps[axis] && Number(maxDims[axis]) > caps[axis]) maxDims = { ...maxDims, [axis]: caps[axis] };
  }
  return maxDims === need.maxDims ? need : { ...need, maxDims };
}

/* Every recommended product is shown under "for: <zone>". Several scenarios
   name a zone their own map never had — the kitchen cabinet's door rack was
   filed against "Inside door" on a three-shelf map — so the shopping card
   sent people to a shelf that is not in their plan. Point anything unmatched
   at the eye-level zone. "Every zone" / "Every drawer" mean all of them and
   are left alone. */
/* What kind of level a name describes. The surface families come first
   because they are the stronger claim: a "Top drawer" is a drawer before it is
   high, and a "Hanging rod: left" is a rod whatever else it says. The height
   words then place a shelf. Used on both sides of a relocation, the target a
   need asks for and the levels a plan has, so the two agree on vocabulary. */
/** @type {Array<[string, RegExp]>} */
const LEVEL_ROLE_RULES = [
  ['rod', /\brods?\b|\bhanging\b/],
  ['door', /\bdoor\b/],
  ['pegboard', /\bpegboard\b/],
  ['bay', /\bbays?\b/],
  ['drawer', /\bdrawers?\b/],
  ['deck', /\bdeck\b/],
  ['surface', /\bcounter\b|\bworktop\b|\bbench surface\b|\btop surface\b/],
  ['floor', /\bfloor\b|\bbelow the bench\b|\brafters?\b/],
  ['high', /\btop\b|\bupper\b|\bhigh\b/],
  ['reach', /\beye\b/],
  ['mid', /\bmiddle\b|\bmid\b|\bcorner\b|\bfull run\b/],
  ['low', /\blower\b|\blow\b|\bbottom\b/],
];
export function levelRole(name) {
  const text = String(name || '').toLowerCase();
  const hit = LEVEL_ROLE_RULES.find(([, re]) => re.test(text));
  return hit ? hit[0] : null;
}

/* Where a need goes when the level it wanted is not on this plan, by role.
   A surface family clamps: a drawer is a drawer, and the third of three
   drawers lands in the last of two bays. A height falls through: the garage
   rack's second high shelf has no twin in a three-shelf wall cabinet, and
   sending it to the cabinet's one top shelf would put a foot of bins in the
   sliver over the top board. */
const ROLE_LADDER = {
  high: ['high', 'reach', 'mid'],
  reach: ['reach', 'mid', 'high'],
  mid: ['mid', 'reach', 'low', 'high'],
  low: ['low', 'floor', 'mid', 'reach'],
  floor: ['floor', 'low', 'mid'],
  drawer: ['drawer', 'bay', 'reach', 'low'],
  bay: ['bay', 'drawer'],
  rod: ['rod', 'reach', 'high'],
  door: ['door'],
  pegboard: ['pegboard'],
  deck: ['deck', 'high', 'reach'],
  surface: ['surface', 'reach', 'mid'],
};
const CLAMPING_ROLES = new Set(['drawer', 'bay', 'rod', 'door', 'pegboard', 'deck']);

/* Words every level name shares. The same list the 3D matcher keeps: scoring
   "Middle shelf" one point against "Upper cabinet: top shelf" on the word
   shelf is how a 14-inch can rack was filed on a 7-inch top shelf. */
const GENERIC_LEVEL_WORDS = new Set([
  'shelf', 'shelves', 'drawer', 'drawers', 'zone', 'zones', 'level', 'levels',
  'wall', 'walls', 'cabinet', 'rack', 'deck', 'bay', 'side', 'space', 'area', 'the', 'and',
]);

export function alignTargetZones(plan, sourceRows = null) {
  if (!plan || !Array.isArray(plan.map) || !plan.map.length) return plan;
  const levels = new Set(plan.map.map(m => m.level));
  const eye = (plan.map.find(m => m.eye) || plan.map[0]).level;
  const source = Array.isArray(sourceRows) && sourceRows.length ? sourceRows : plan.map;
  const roleOf = (row) => row.role || levelRole(row.level);
  /* Keep the KIND of level first: a need written for a middle shelf goes to
     this plan's middle shelf, or the nearest thing to one, and only then does
     a shared word get a say. Word overlap used to go first and counted the
     word "shelf", so the pantry's middle-shelf can rack was sent to the
     counter's top shelf. Pointing every unmatched need at the eye zone piled
     them all onto one level, which the 3D view then renders as a single
     stack, so the eye zone is the last resort. */
  const relocate = (want) => {
    const role = levelRole(want);
    if (role) {
      // Which of the source's same-role levels this was: the garage's
      // "Upper shelf" is its second high shelf.
      const peers = source.filter(r => roleOf(r) === role).map(r => r.level);
      const ordinal = Math.max(0, peers.indexOf(want));
      for (const step of ROLE_LADDER[role] || [role]) {
        const candidates = plan.map.filter(r => roleOf(r) === step).map(r => r.level);
        if (!candidates.length) continue;
        if (ordinal < candidates.length) return candidates[ordinal];
        if (CLAMPING_ROLES.has(step)) return candidates[candidates.length - 1];
      }
    }
    const words = (String(want).toLowerCase().match(/[a-z]+/g) || [])
      .filter(w => w.length >= 3 && !GENERIC_LEVEL_WORDS.has(w));
    const scored = plan.map.map(m => {
      const have = String(m.level).toLowerCase();
      return { level: m.level, score: words.filter(w => have.includes(w)).length };
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
    return scored.length ? scored[0].level : eye;
  };
  plan.productNeeds = (plan.productNeeds || []).map(p => ({
    ...p,
    targetZone: (!p.targetZone || /^every\b/i.test(p.targetZone) || levels.has(p.targetZone))
      ? p.targetZone : relocate(p.targetZone),
  }));
  return plan;
}
