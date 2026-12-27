/* ============================================================
   The shape of the one object every screen shares.

   `state` is a plain literal that the app also EXTENDS at runtime — dimsFt,
   stepDone, beforePhotoUrl, sharedSpaceId and the detail_* toggles are all
   written by code far from here and appear in no declaration. That is how the
   expensive bugs in this file's history worked: a field written by one half
   and never read by the other looks exactly like a field that does not exist,
   and nothing anywhere could tell them apart.

   So the fields are enumerated once, here, and checked. The typedef is not
   decoration: `npm run check:types` reads it, so `state.uploadedFile` (no s)
   is now an error rather than a silent undefined that reaches a user as a
   missing photo.

   Grouped by LIFETIME, because that is the distinction the resets encode and
   the one that keeps going wrong:
     - answers      cleared by resetWizardAnswers, serialized by wizardAnswers
     - plan record  cleared by resetPlanRecord — belongs to one plan of one space
     - session      outlives both; units is a reader preference, not plan data

   Adding a field means adding it here. That is the whole point.
   ============================================================ */

/**
 * @typedef {Object} Household
 * @property {number} adults
 * @property {number} kidCount
 * @property {number} petCount
 * @property {{present: string|null, ages: string[]}} kids   'yes'/'no' — never truthiness-checked, see docs/HANDOFF.md
 * @property {{present: string|null, types: string[]}} pets
 * @property {string[]} mobility
 * @property {string} notes
 */

/**
 * @typedef {Object} Dims
 * @property {number} [w_in]
 * @property {number} [h_in]
 * @property {number} [d_in]
 * @property {number|null} [shelves]
 */

/**
 * @typedef {Object} AppState
 *
 * -- answers: what the wizard collected (resetWizardAnswers / wizardAnswers) --
 * @property {string} room
 * @property {string|null} space
 * @property {boolean} spaceTouched              true once the user picked a space card; the pantry is ours until then
 * @property {string|null} goal
 * @property {string|null} capture              'photos' | 'video' | 'demo'
 * @property {string|null} setup
 * @property {string|null} setupLabel
 * @property {boolean} setupTouched             they picked the card, not just left it
 * @property {string[]} goals
 * @property {string[]} styles
 * @property {string[]} cats
 * @property {boolean} catsTouched
 * @property {string[]} detected
 * @property {Object|null} scan                 the quick photo read (scanSchema.js normalizeScan), null until one lands
 * @property {{type:string,count:number}[]} owned  containers already in the space, pre-filled from the scan
 * @property {boolean} ownedTouched             they edited that list; a later scan no longer refills it
 * @property {boolean} dimsFromScan             the measure step's numbers are the scan's estimate
 * @property {boolean} petsFromScan             the household's pet came from the scan, not a counter
 * @property {boolean} stylesTouched            they picked a style; a later scan no longer fills the step
 * @property {string|null} budget
 * @property {string|null} effort
 * @property {boolean} effortTouched
 * @property {string} shoppingPref              'Use what I have' | 'Open to a few ideas'
 * @property {boolean} shoppingTouched
 * @property {boolean} householdTouched          a counter on the household step was moved
 * @property {boolean} householdQuick            answered by the photo step's one question, so the counts are ours
 * @property {boolean} upgrades
 * @property {string} afterMode
 * @property {Dims|null} dims                   inches — the plan and 3D contract
 * @property {{w:number,h:number,d:number}|null} [dimsFt]   feet — what the measure screen renders from
 * @property {Set<string>} prefs
 * @property {Household} household
 *
 * -- media: belongs to the answers, but never serialized (File objects) --
 * @property {File[]} uploadedFiles
 * @property {File|null} uploadedVideo
 * @property {{data:string,t:number}[]} frames
 *
 * -- plan record: one plan of one space (resetPlanRecord) --
 * @property {Object|null} ai                   the normalized plan — see normalizeAi
 * @property {string|null} [aiError]
 * @property {{code:string, retryAfterSeconds:number|null}|null} [aiFailure]  why aiError, when the backend said (see analysisFailureCopy)
 * @property {{model:string,source:string,analyzedAt:number}|null} planMeta
 * @property {string|null} activeSpaceId
 * @property {Object[]|null} shopping
 * @property {Object|null} arrangement
 * @property {boolean[]} [stepDone]
 * @property {boolean[]} [stepSkipped]
 * @property {number} [stepCount]
 * @property {string} [stepsView]
 * @property {Object|null} [upgradeChecked]
 * @property {string|null} [beforePhotoUrl]
 * @property {string|null} [afterRenderUrl]
 * @property {string|null} [afterRenderB64]
 * @property {string} [_beforeUrl]             object URL, revoked by clearGuestMedia
 * @property {boolean} fbUseful
 * @property {string|null} fbPay
 * @property {string|null} fbVs
 * @property {string|null} fbNext
 * @property {boolean} fbRated
 * @property {boolean} fbSent
 *
 * -- share view: someone else's plan, read-only --
 * @property {boolean} samplePreview            the landing sample, kept separate from personal drafts
 * @property {boolean} shareView
 * @property {string} [sharedName]
 * @property {string|null} [sharedSpaceId]      display only; `space` stays null so the wizard stays gated
 *
 * -- session --
 * @property {string} units                     reader preference, deliberately not plan data
 * @property {boolean} returnToReview
 */

/** @type {AppState} */
export const state = {
  // Three-step space selection (design contract): room → area → setup type.
  // The wizard preselects the design defaults so everything downstream (the
  // setup list, the dims, the demo scenario) always has a space to work from.
  room:'kitchen',
  space:'pantry', goal:null, capture:null,
  /* The pantry is a placeholder, not an answer, and the space step arrived
     with its card ticked and Continue enabled, so the first question the
     wizard asks could be passed without answering it. Same shape as
     setupTouched: keep the default, remember that it is ours. The card is
     rendered unselected and Continue stays off until this flips. */
  spaceTouched:false,
  setup:'cabinet', setupLabel:'Cabinet',
  // true once the user actually picks a setup card; setArea() only preselects
  // one, and a preselection must not outrank what the photos show
  setupTouched:false,
  // set when a Review "Edit" link sends you back to a step, so Continue can
  // return you to Review instead of walking the rest of the wizard again
  returnToReview:false,
  goals:[],        // per-space goal texts ("What bugs you most?")
  styles:[],       // per-space organizing styles ("How do you like things kept?")
  shoppingPref:'Use what I have',   // 'Use what I have' | 'Open to a few ideas'
  /* Two steps ship an answer already filled in: effort defaults to a weekend
     reset and products to "Use what I have". Both are reasonable defaults and
     both were indistinguishable from something the user chose — the card
     arrived pre-ticked and Review listed it under "Here's what we heard".
     The products one is the consequential half: it is the answer that empties
     productNeeds and pins the budget to $0, so a plan could end up with no
     recommendations on the strength of an answer nobody gave.
     Same shape as setupTouched/catsTouched: keep the default, remember that
     it is ours. */
  effortTouched:false, shoppingTouched:false, householdTouched:false, householdQuick:false,
  detected:[],     // item labels surfaced on the photos step
  /* The quick photo read (scan-space). The steps after the photos pre-fill
     from it, each only while the user has not answered it themselves. */
  scan:null, owned:[], ownedTouched:false, dimsFromScan:false, petsFromScan:false, stylesTouched:false,
  catsTouched:false, // user edited the contents step → their list is authoritative
  prefs:new Set(), budget:null, effort:'Weekend reset',
  /* Reader preference, not plan data — see getUnits() below. Seeded from
     localStorage at startup so it is right on the first render rather than
     after a toggle. */
  units:'imperial',
  upgrades:false,
  cats:[],
  afterMode:'Use existing containers',
  uploadedFiles:[], uploadedVideo:null, frames:[],
  dims:null,   // {w_in,h_in,d_in,shelves} from the measurements step (stored in inches)
  // Counts come from the "Who uses this space?" steppers; kids.present /
  // pets.present stay the canonical 'yes'/'no' strings derived from them
  // (never truthiness-check present — see docs/HANDOFF.md).
  household:{ adults:2, kidCount:0, petCount:0,
    kids:{present:'no', ages:[]}, pets:{present:'no', types:[]}, mobility:[], notes:'' },
  ai:null, planMeta:null,
  activeSpaceId:null,   // set when a saved space is open (signed-in)
  shopping:null,        // chosen purchase items
  arrangement:null,     // 3D arrangement state
  samplePreview:false,
  shareView:false,      // viewing someone else's plan via a read-only share link
  // Feedback answers, shared by the inline ask on the report and the dedicated
  // feedback screen. fbRated gates the telemetry event (fire once per plan),
  // fbSent gates the database row (one submission per plan).
  fbUseful:null, fbPay:null, fbVs:null, fbNext:null, fbRated:false, fbSent:false,
};

/* ---------- Plan instance ----------

   One number that answers "is this still the same plan the user is working
   on?", and the only thing any asynchronous operation is allowed to trust.

   `state` is a single mutable object shared by every screen, and almost
   everything that writes to it does so AFTER an await — a save, a load, a
   render, an analysis. Between the await and the write, the user can start a
   different plan, and each of those writers used to land on whatever plan was
   current when it finished rather than the one that asked for it:

   - saveSpace() read state.activeSpaceId back out of the global state after
     its insert returned and stamped the new row's id there. Plan A saving
     while the user started plan B gave B plan A's database row, so B's next
     save UPDATEd A's row and overwrote it. Media was worse: it was collected
     from state.uploadedFiles and state.frames after the request, so B's
     photos were uploaded into A's space.
   - The dashboard's "Open plan" awaited a fetch and then applied the row
     globally. Clicking two cards quickly meant whichever request finished
     LAST won, which is not necessarily the one clicked last.
   - The photo preview awaited the encode, then read buildGeminiBrief() and
     state.activeSpaceId — so a plan switch mid-encode sent an old photo with
     a new plan's instructions and wrote the result onto the new plan.

   Each of those could be patched with its own private token, which is how
   the analysis race was fixed first, and the next one would appear somewhere
   else. So the lifecycle is named once, here: the id moves whenever the user
   starts, opens, or switches plans (every one of those paths goes through
   resetPlanRecord below), an async operation captures it before its first
   await, and it refuses to touch current state if the id has moved on.

   The rule for callers is: capture the id AND snapshot everything you will
   need — media, space id, render instructions — before awaiting anything.
   Re-reading `state` after an await is the bug this exists to prevent. */
let planInstanceId = 1;

export function currentPlanInstance(){ return planInstanceId; }

/* Declare that the user is now on a different plan. Called by
   resetPlanRecord, and directly by anything that claims the switch BEFORE
   the state it is switching to has arrived — the dashboard claims at the
   click, so that the card clicked last wins rather than the row that loads
   first. */
export function startPlanInstance(){ return ++planInstanceId; }

export function planInstanceIsCurrent(id){ return id===planInstanceId; }

/* Everything that belongs to ONE plan of ONE space: the analysis, the saved
   row it writes to, the 3D arrangement, the shopping list, the progress ticks,
   and the rendered before/after images.

   This has to be cleared whenever the user starts on a different space, and
   the reason is not cosmetic. `activeSpaceId` is what saveSpace() branches on
   (js/db.js): still set from the previous space, it turns the save of the new
   plan into an UPDATE of the old space's row, overwriting every column — the
   first space is silently destroyed with no prompt and no toast. `arrangement`
   and `shareView` cause quieter versions of the same bleed: the old space's
   dimensions and item placements get imposed on the new plan's 3D view, and a
   visitor who arrived on a share link stays flagged read-only, so the plan
   they then build for themselves is refused by both the signed-in saver and
   the guest-draft writer and is lost on reload.

   restart(), prepareDemoPlanState(), and setArea() all need exactly this set,
   so it lives in one place — three hand-maintained copies is how the gap
   opened in the first place.

   It is also where the plan instance moves. Every way the user gets onto a
   different plan — Start over, opening a saved space, a share link, the demo
   — clears the plan record first, so the id and the state it identifies can
   never disagree. A caller that clears a scratch object rather than the live
   state (`target !== state`) is not switching the user's plan and leaves the
   id alone. */
export function resetPlanRecord(target=state){
  if(target===state){ startPlanInstance(); beforeSample=null; }
  target.samplePreview=false;
  target.ai=null;
  target.aiError=null;
  target.aiFailure=null;
  target.planMeta=null;
  target.activeSpaceId=null;
  target.shopping=null;
  target.arrangement=null;
  target.stepDone=[];
  target.stepSkipped=[];
  target.stepCount=0;
  target.upgradeChecked=null;
  target.shareView=false;
  target.afterRenderB64=null;
  target.afterRenderUrl=null;
  target.beforePhotoUrl=null;
  // Feedback is about a specific plan, so a new plan gets a fresh ask rather
  // than showing the previous space's rating back to the user.
  target.fbUseful=null;
  target.fbPay=null;
  target.fbVs=null;
  target.fbNext=null;
  target.fbRated=false;
  target.fbSent=false;
  delete target.sharedName;
  delete target.sharedSpaceId;
  delete target._beforeUrl;
  return target;
}

/* ---------- The wizard's answers, in one place ----------

   Every answer the eleven steps collect, with ONE serializer and ONE
   deserializer between them. There used to be two hand-maintained halves per
   storage backend and four halves in total — the guest draft wrote `goals`,
   `styles`, `cats`, `catsTouched` and `afterMode`; the signed-in row did not —
   so which answers survived depended on whether you were signed in. Worse,
   applyLoadedSpace() hydrated without resetting first, so a field the row did
   not carry kept whatever the PREVIOUSLY opened space had left in memory: the
   report showed one saved plan while the next analysis was quietly built from
   another one's goals and categories.

   The rule is now: reset every per-plan answer, then hydrate every one of them
   explicitly. Adding a wizard answer means adding it to ANSWER_DEFAULTS and
   nowhere else.

   Deliberately NOT here: `units` (a reader preference — see getUnits), and
   everything resetPlanRecord owns (the plan, its saved row, progress, the 3D
   arrangement). Those have different lifetimes from the answers. */
/* 2: the answers are written by every incremental save, not only by a full
   one, so a row that carries this version has answers as fresh as its plan.
   Version 1 rows do not, and applyLoadedSpace still re-derives `upgrades` for
   them rather than trusting a value that may predate the user's last change.
   Bump this whenever a reader has to be able to tell old rows from new. */
export const ANSWERS_VERSION = 2;

const freshHousehold = () => ({ adults:2, kidCount:0, petCount:0,
  kids:{present:'no', ages:[]}, pets:{present:'no', types:[]}, mobility:[], notes:'' });

// One entry per answer: the value a fresh wizard starts from.
const ANSWER_DEFAULTS = {
  room:'kitchen', space:'pantry', spaceTouched:false, goal:null, capture:null,
  setup:'cabinet', setupLabel:'Cabinet', setupTouched:false,
  goals:[], styles:[], cats:[], catsTouched:false, detected:[],
  scan:null, owned:[], ownedTouched:false, dimsFromScan:false, petsFromScan:false, stylesTouched:false,
  budget:null, effort:'Weekend reset', effortTouched:false,
  shoppingPref:'Use what I have', shoppingTouched:false,
  /* The household counters start at two adults, and kids/pets present at
     'no', so nothing in the household object itself says whether anyone has
     answered. Same shape as the other touched flags: set by the first change
     to a counter (js/screens/wizard.js), persisted with the answers. */
  householdTouched:false,
  /* The photo step's one question says who is at home, not how many. While
     this is set the counts are placeholders, and nothing may state them. */
  householdQuick:false,
  upgrades:false, afterMode:'Use existing containers',
  dims:null,
};

/* Every wizard answer back to its default. Media goes with them: photos belong
   to the space that was being answered about, not to the next one. */
export function resetWizardAnswers(target=state){
  target.returnToReview=false;
  Object.entries(ANSWER_DEFAULTS).forEach(([k,v])=>{
    target[k] = Array.isArray(v) ? v.slice() : v;
  });
  target.prefs=new Set();
  target.household=freshHousehold();
  target.dimsFt=null;
  target.uploadedFiles=[]; target.uploadedVideo=null; target.frames=[];
  Object.keys(target).filter(k=>k.startsWith('detail_')).forEach(k=>{ delete target[k]; });
  return target;
}

/* The canonical serialized form, shared by the guest draft and the signed-in
   row. `toggles` keys are stored STRIPPED of the `detail_` prefix; the two
   storage paths used to disagree about that (one stored `detail_lazySusan`,
   the other `lazySusan`), which is why the reader below accepts either. */
export function wizardAnswers(target=state){
  const toggles={};
  Object.keys(target).forEach(k=>{ if(k.startsWith('detail_')) toggles[k.slice(7)]=target[k]; });
  const out={ v:ANSWERS_VERSION };
  Object.keys(ANSWER_DEFAULTS).forEach(k=>{
    const v=target[k];
    out[k] = Array.isArray(v) ? v.slice() : v;
  });
  out.prefs=[...(target.prefs||[])];
  out.household=target.household;
  out.toggles=toggles;
  return out;
}

export function applyWizardAnswers(a, target=state){
  resetWizardAnswers(target);
  if(!a || typeof a!=='object') return target;
  Object.entries(ANSWER_DEFAULTS).forEach(([k,def])=>{
    const v=a[k];
    /* Absent and null are different answers, and conflating them lost one.
       `undefined` means the payload never carried this field — an older draft
       or row — so the default stands. `null` is a value somebody stored: the
       demo deliberately leaves effort unset, and reading that back as the
       "Weekend reset" default put a chip on the report claiming an answer the
       demo had never given. Arrays and booleans still normalize, because
       null there is how the previous readers spelled "empty" (`d.goals||[]`,
       `!!d.setupTouched`) and a null in a list field would break its readers. */
    if(v===undefined) return;
    if(Array.isArray(def)){ target[k]=Array.isArray(v)?v.slice():def.slice(); return; }
    if(typeof def==='boolean'){ target[k]=!!v; return; }
    target[k]=v;
  });
  target.prefs=new Set(Array.isArray(a.prefs)?a.prefs:[]);
  if(a.household) target.household=a.household;
  /* The measure screen renders from dimsFt, not dims. Restoring dims alone
     left dimsFt at buildAll()'s pantry-cabinet defaults, so after a reload the
     Review row showed 3′ against a 12′ plan — and focusing any measure field
     wrote the stale default back over the real measurement on blur. */
  target.dimsFt = (target.dims && target.dims.w_in)
    ? { w:target.dims.w_in/12, h:target.dims.h_in/12, d:target.dims.d_in/12 } : null;
  Object.entries(a.toggles||{}).forEach(([k,v])=>{
    target[k.startsWith('detail_')?k:'detail_'+k]=v;
  });
  return target;
}

// Demo plans must never inherit a real user's media or saved-plan state.
// Keeping this reset DOM-free makes the transition deterministic and testable.
export function prepareDemoPlanState(target=state){
  resetWizardAnswers(target);
  // The demo's own starting answers, on top of the cleared wizard.
  target.goal='find';
  target.capture='demo';
  target.upgrades=true;
  target.effort=null;
  /* No household. The sample is opened from the landing page by someone who
     has answered nothing, and the report renders whatever household it finds:
     two adults became a "2 adults" chip on the masthead, beside the reader's
     own measurements, as a plain statement of something nobody said. The share
     view zeroes it for exactly this reason a few lines down; the demo path was
     left as it was. adults:0 hides the chip. */
  target.household={ adults:0, kidCount:0, petCount:0,
    kids:{present:null, ages:[]}, pets:{present:null, types:[]}, mobility:[], notes:'' };
  resetPlanRecord(target);
  return target;
}

/* Keep the visitor's answers and plan, including in-memory File objects, out
   of the preview. Both resets replace their arrays and objects, so a shallow
   snapshot preserves the original references without copying the media. */
/** @type {AppState|null} */
let beforeSample=null;

export function beginSamplePreview(){
  const personal={ ...state };
  prepareDemoPlanState();
  beforeSample=personal;
  state.samplePreview=true;
}

export function leaveSamplePreview(){
  if(!state.samplePreview || !beforeSample) return;
  const personal=beforeSample;
  resetWizardAnswers();
  resetPlanRecord();
  Object.assign(state,personal,{ units:state.units });
}

/* The sample and a shared plan are opened with nobody at home (above), which
   hides a chip on their report. It is not an answer, so it must not outlive
   them: the next real plan started at "0 adults, our default" (Saawan's phone
   review, 12-24). Called where a real plan begins or asks its questions. */
export function dropNobodysHousehold(target=state){
  const h=target.household;
  if(h && !(h.kids && h.kids.present===null && h.pets && h.pets.present===null)) return target;
  if(householdAnswered(target)) return target;
  target.household=freshHousehold();
  if(target.effort===null && !target.effortTouched) target.effort=ANSWER_DEFAULTS.effort;
  return target;
}

/* Has anyone answered the household step? The flag is the answer for anything
   saved since it existed; the rest reads the content for rows and drafts from
   before it, and for the chip pickers, which do not go through the counters.
   `present` is no use here: the wizard default is 'no', not null, so the old
   test on it was true before the step was ever shown. */
export function householdAnswered(target=state){
  if(target.householdTouched) return true;
  const h=target.household;
  if(!h) return false;
  const named = (h.mobility||[]).length>0 || !!(h.notes||'').trim()
    || ((h.kids&&h.kids.ages)||[]).length>0 || ((h.pets&&h.pets.types)||[]).length>0;
  if(named) return true;
  /* present===null is how the demo and the share view spell "nobody answered"
     (prepareDemoPlanState, applySharedSpace), and the demo also zeroes the
     adults, so the counts below must not be read there. */
  if(h.kids.present===null && h.pets.present===null) return false;
  return h.adults!==2 || (h.kidCount||0)>0 || (h.petCount||0)>0;
}

/* ---------- Units ----------
   The app measures in feet and inches everywhere and offers no way out, which
   makes it unusable for most of the world — a metric reader has to convert
   their own tape measure before they can answer the first question.

   This is deliberately NOT part of the plan or the guest draft. A plan
   describes a space; units describe the person reading it. Storing the choice
   on the plan would mean a shared link renders in the author's units on the
   recipient's screen, which is the same bug the other way round. It lives in
   its own key so it survives clearing a draft, and so a shared plan is read in
   the units of whoever opened it. */
const UNITS_KEY = 'tidymap_units';
export const UNITS = ['imperial', 'metric'];

export function getUnits(){
  /* Same guard as the draft reader below: localStorage THROWS rather than
     returning null when site data is blocked, and units are not worth failing
     a page load over. */
  try{
    const v = localStorage.getItem(UNITS_KEY);
    return UNITS.includes(v) ? v : 'imperial';
  }catch{ return 'imperial'; }
}

export function setUnits(u){
  if(!UNITS.includes(u)) return;
  state.units = u;
  try{ localStorage.setItem(UNITS_KEY, u); }catch{ /* private mode: session-only */ }
}

export function isMetric(){ return state.units === 'metric'; }

/* ---------- Draft persistence ----------
   Every visitor keeps their last plan and answers in localStorage so a reload
   doesn't lose it (signed-in visitors too, since 2026-12; sign-out clears it). Media can't survive a reload (File objects), so only
   serializable state is stored. */
const DRAFT_KEY='tidymap_draft_v2';

export function persistGuestDraft(){
  try{
    // Never overwrite a visitor's own draft while they're just looking at
    // someone else's shared plan — the share view is read-only everywhere.
    if(state.shareView) return;
    // A sample can be checked off for practice. Only those ticks belong to
    // this history entry. Never write the preview into the personal draft.
    if(state.samplePreview){
      if(typeof history!=='undefined' && history.state?.sampleSteps){
        history.replaceState({ ...history.state, sampleSteps:state.stepDone || [] }, '');
      }
      return;
    }
    // nothing worth keeping -> drop any stale draft instead of writing an empty one
    if(!state.space && !state.ai && !(state.stepDone||[]).length){
      localStorage.removeItem(DRAFT_KEY);
      return;
    }
    localStorage.setItem(DRAFT_KEY, JSON.stringify({
      v:2, savedAt:Date.now(),
      planReady: !!state.ai || !!(state.stepDone && state.stepDone.length),
      /* Photos and video cannot be stored (File objects), so the draft records
         only that there were some: the restore toast has to say they are gone
         rather than let "your answers are still here" imply they are not. */
      hadMedia: (state.uploadedFiles||[]).length > 0 || !!state.uploadedVideo,
      answers: wizardAnswers(state),
      ai:state.ai, planMeta:state.planMeta,
      stepDone:state.stepDone||[], upgradeChecked:state.upgradeChecked||null,
      shopping:state.shopping, arrangement:state.arrangement,
      /* Signed in, the saved space this plan lives in: a reload reopens the
         row rather than this copy (js/startup.js). Sign-out drops the draft. */
      spaceId:state.activeSpaceId||null,
    }));
  }catch(_){ /* storage full/blocked — losing the draft is acceptable */ }
}

export function restoreGuestDraft(){
  try{
    const raw=localStorage.getItem(DRAFT_KEY);
    if(!raw) return false;
    const d=JSON.parse(raw);
    if(!d || d.v!==2) return false;
    /* `d.answers` is the canonical blob; a draft written before it existed is
       the same field names flattened onto the draft itself, so the older shape
       reads through the same deserializer. */
    applyWizardAnswers(d.answers || d, state);
    state.ai=d.ai||null; state.planMeta=d.planMeta||null;
    state.stepDone=d.stepDone||[]; state.upgradeChecked=d.upgradeChecked||null;
    state.shopping=d.shopping||null; state.arrangement=d.arrangement||null;
    /* Pointed at its row straight away. Left null while startup fetched the
       row, a session event in that wait saw a plan with no row and saved it
       again: a second copy in My spaces on every reload. */
    state.activeSpaceId=d.spaceId||null;
    return { restored:true, planReady: !!d.planReady, lostMedia: !!d.hadMedia, spaceId: d.spaceId||null };
  }catch(_){ return false; }
}

export function clearGuestDraft(){
  try{ localStorage.removeItem(DRAFT_KEY); }catch(_){}
}

/* ---------- Anonymous photo promise ----------
   The landing page promises that without an account, photos aren't kept
   after the analysis. Server-side that's already true (analyze-space stores
   nothing, and the guest draft above never serializes media). This drops the
   in-memory copies too, once the plan is finished, so a shared or long-lived
   browser tab isn't quietly holding someone's home photos. */
export function clearGuestMedia(target=state){
  target.uploadedFiles=[];
  target.uploadedVideo=null;
  target.frames=[];
  target.afterRenderB64=null;
  if(target._beforeUrl){ try{ URL.revokeObjectURL(target._beforeUrl); }catch(_){} }
  delete target._beforeUrl;
  target.beforePhotoUrl=null;
}

/* Apply a sanitized shared-space payload (see get-shared-space) for
   read-only viewing. Wipes any in-progress local state first so the shared
   plan can't mix with the visitor's own answers — and shareView blocks the
   draft writer above, so their own saved draft survives untouched. */
export function applySharedSpace(payload){
  prepareDemoPlanState(state);           // deterministic, media-free reset
  state.shareView=true;
  state.space=null; state.goal=payload.goal||null; state.capture=null;
  /* The setup goes with it. prepareDemoPlanState leaves the demo's own default
     behind — 'cabinet' / "Cabinet" — and the report prints that chip as the
     answer this plan was built from, so a garage shelving plan arrived at the
     visitor labelled "Cabinet · 3′ × 6′" and the 3D view announced "Shown as
     your cabinet". Nobody chose it. Cleared, the shared plan's own layout is
     what the viewer resolves from, which is the only setup information a
     sanitized payload actually carries. */
  state.setup=null; state.setupLabel=null; state.setupTouched=false;
  /* space stays null on purpose — it gates the wizard and must not read as the
     visitor's own answer. But the report still needs to know which kind of
     space this plan is for: areaFor(null) falls through to the first kitchen
     area, so every shared plan was illustrated with a pantry regardless of what
     it was actually about. Keep the type separately, for display only. */
  /* payload.spaceType, not payload.space_type. sharedSpacePayload emits
     camelCase (sharePayload.js), so this read was always undefined and the
     fallback above ran on every shared plan — the exact bug the comment says
     it fixes. Every shared plan was illustrated with a pantry, whatever it was
     about, for as long as this line has existed. */
  state.sharedSpaceId=payload.spaceType||null;
  state.upgrades=false;                  // sanitized plans carry no product needs
  state.dims=payload.dims||null;
  state.sharedName=payload.name||'A TidyMapper plan';
  /* A shared payload carries no household, and it never will — that is the
     first thing the allowlist strips. But prepareDemoPlanState leaves the
     wizard's default of two adults behind, and the report's masthead renders
     whatever household it finds: a visitor was shown "2 adults" on someone
     else's plan, which is not a leak of the owner's answer but is a plain
     statement of something nobody said. Blank means blank — the chip hides,
     and kid-only options stay filtered out because present is null, not 'no'. */
  state.household={ adults:0, kidCount:0, petCount:0,
    kids:{present:null, ages:[]}, pets:{present:null, types:[]}, mobility:[], notes:'' };
  return payload;
}
