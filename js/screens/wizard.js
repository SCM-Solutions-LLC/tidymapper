/* ============================================================
   Wizard screens — the design-contract flow, eleven steps since 2026-09-03.

   space → photos → setup → measurements → household →
   contents → goals → style → effort → shopping → review

   Photos moved up to second on 2026-12-12: the quick photo read
   (js/photoScan.js) pre-fills the setup card, the size and the contents, so
   it has to happen before those questions are asked.

   The design's first two steps (room, then a spot in it) are one screen
   now: every space, grouped under its room the way the homepage
   gallery shows them. Two taps and a Continue for a nine-item choice was
   the wizard's slowest opening, and the homepage already made it in one.

   Screens whose content depends on earlier answers (setup cards,
   per-space questions, review summary) are re-rendered every time
   they're entered — the router calls renderWizardScreen(id) from go().
   All other copy is lifted verbatim from TidyMapper Wizard.dc.html.
   ============================================================ */
import {
  ROOMS, AREAS, SPACE_CFG, STYLESETS, SETUP_TYPES, SETUP_DIMS, ROOMY, INSIDE_DEPTH,
  KID_AGES, KID_AGE_YEARS, MOBILITY_NEEDS, PET_TYPES, EFFORT_OPTS, SHOPPING_OPTS,
  roomFor, areaFor, goalIdFor, mergePrefs, optionsForHousehold,
  fmtFt, measureSummary, art, HOME_CONSTRAINTS, constraintsFor, dimsMeasured,
} from '../wizard-data.js';
/* The constant moved to wizard-data.js so the pure merge can read it; the
   screen stays the import path everything else learned. */
export { HOME_CONSTRAINTS };
import { state, resetPlanRecord, clearGuestMedia, isMetric, setUnits, UNITS, householdAnswered, dropNobodysHousehold } from '../state.js';
import { escapeHtml } from '../ui.js';
import { updateGate } from '../router.js';
import { renderPhotoTiles } from './capture.js';
import { cancelPhotoScan } from '../photoScan.js';
import { planIsSample } from '../planProvenance.js';
import { containerLabel, petsFromScan, stylesFromScan } from '../../supabase/functions/_shared/scanSchema.js';

const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-11"/></svg>';

/* Step order — the single source for numbering, progress, and context. */
export const WIZARD_STEPS = ['space','capture','setup','measure','household','contents','goals','style','effort','shopping','review'];
export function stepNumFor(id){ return WIZARD_STEPS.indexOf(id) + 1; }

/* ---------- selection state transitions ---------- */

/* Changing the area resets everything downstream that depends on it:
   setup type, measurements, categories, goals, styles, and detection — and,
   just as importantly, the plan record and the photos.

   Leaving the plan record behind was a data-loss bug: `activeSpaceId` survived
   the switch, so saving the second space UPDATEd the first space's row instead
   of inserting a new one and overwrote every column of it. The photos matter
   for the same reason — shots of a pantry must not be analysed as a closet and
   then filed against the closet's record. */
export function setArea(roomId, spaceId, { chosen = true } = {}){
  cancelPhotoScan();
  retractScanAnswers();
  resetPlanRecord(state);
  clearGuestMedia(state);
  state.room = roomId;
  state.space = spaceId;
  /* Every caller but one is the user picking a space: the wizard card, the
     landing gallery, the Product Library's "Plan this space". The one is
     restart(), putting the pantry placeholder back, and it says so. */
  state.spaceTouched = chosen;
  const st = (SETUP_TYPES[spaceId] || [])[0];
  state.setup = st ? st.id : 'cabinet';
  state.setupLabel = st ? st.label : 'Cabinet';
  state.setupTouched = false;   // a preselection, until the user picks one
  state.dims = null; // the previous scan’s shelf count belongs to that space
  applySetupDims(st.id);
  state.cats = [];
  state.catsTouched = false;
  state.goals = [];
  state.goal = null;
  state.styles = [];
  state.stylesTouched = false;
  state.petsFromScan = false;
  state.detected = [];
  state.scan = null;
  state.owned = [];
  state.ownedTouched = false;
  state.dimsFromScan = false;
  dropNobodysHousehold(state);
  recomputePrefs();
}

export function setSetup(setupId){
  const st = (SETUP_TYPES[state.space] || []).find(t => t.id === setupId);
  if(!st) return;
  // Re-confirming the card that is already selected (coming Back, or Review's
  // Edit) must not reset measurements the user typed on the next step —
  // defaults only apply when the setup actually changes.
  const changed = state.setup !== st.id;
  state.setup = st.id;
  state.setupLabel = st.label;
  state.setupTouched = true;   // an actual choice, not the preselected default
  if(changed) applySetupDims(st.id);
}

/* #3's Switch, from the loading screen. Unlike picking a card, it keeps
   measurements the user typed: they measured their space, and the photos
   changing the setup does not change the space. Numbers still at the old
   card's defaults were never measured, so those follow the new card.
   Returns a function that puts the old setup back, for a rebuild that fails
   and falls back to the plan built for it; null when there is no such card. */
export function switchSetup(setupId){
  const st = (SETUP_TYPES[state.space] || []).find(t => t.id === setupId);
  if(!st) return null;
  const before = { setup: state.setup, setupLabel: state.setupLabel, setupTouched: state.setupTouched,
                   dimsFt: state.dimsFt ? { ...state.dimsFt } : state.dimsFt,
                   measured: dimsMeasured(state.dims, state.setup) };
  const dd = SETUP_DIMS[state.setup];
  const f = state.dimsFt;
  const untouched = !f || !dd || (Number(f.w) === dd.w && Number(f.h) === dd.h && Number(f.d) === dd.d);
  state.setup = st.id;
  state.setupLabel = st.label;
  state.setupTouched = true;
  if(untouched) applySetupDims(st.id);
  return () => {
    state.setup = before.setup;
    state.setupLabel = before.setupLabel;
    state.setupTouched = before.setupTouched;
    state.dimsFt = before.dimsFt;
    syncDims(before.measured);
  };
}

function applySetupDims(setupId){
  const dd = SETUP_DIMS[setupId] || { w: 3, h: 6.5, d: 1.5 };
  state.dimsFt = { w: dd.w, h: dd.h, d: dd.d };
  syncDims(false);
}

/* The quick photo read lands (js/photoScan.js). Each answer it can fill is
   filled only while the user has not given it: a setup card they picked, a
   size they typed, a contents list they edited and an organizer list they
   changed all stay theirs. The setup it picks stays a preselection
   (setupTouched false), so the analysis is not pinned to our guess. The size
   stays unmeasured, so it travels as an estimate (analysisContextForPhotos). */
const quarter = (ft) => Math.round(ft * 4) / 4;
/* Shallowest walk-in or L-shape a photo estimate is believed for, in inches. */
const ROOMY_MIN_DEPTH_IN = 30;
/* No full-size fridge stands under 4'6"; a read below that is one compartment. */
const FRIDGE_MIN_H_IN = 54;

/* What the wizard held before a read filled anything, so the read can be
   taken back when its photos go away (retractScanAnswers). Kept on the
   module, not in state: it describes this page's history, not an answer,
   and a reload starts a fresh one. */
let scanPrior = null;

export function applyScanAnswers(scan){
  if(!scan) return;
  /* A newer read replaces an older one: whatever the older one filled and
     the user has not touched goes back first, so a pet or a setup from
     photos that were removed cannot outlive them. */
  retractScanAnswers();
  const h0 = state.household;
  scanPrior = {
    setup: state.setup, setupLabel: state.setupLabel,
    cats: (state.cats || []).slice(), styles: (state.styles || []).slice(),
    petCount: h0.petCount || 0, petsPresent: h0.pets.present, petTypes: (h0.pets.types || []).slice(),
  };
  state.scan = scan;
  if(scan.seenSetup && !state.setupTouched && scan.seenSetup !== state.setup){
    const st = (SETUP_TYPES[state.space] || []).find(t => t.id === scan.seenSetup);
    if(st){
      state.setup = st.id;
      state.setupLabel = st.label;
      if(!dimsMeasured(state.dims, state.setup)) applySetupDims(st.id);
    }
  }
  if(!dimsMeasured(state.dims, state.setup)){
    if(scan.size){
      const clamp = (k, v) => { const f = MEASURE_FIELDS.find(m => m.k === k); return Math.min(f.max, Math.max(f.min, quarter(v / 12))); };
      /* A space you step into is not 15 inches deep. The live run on a real
         L-shaped pantry (12-14) read the shelf boards' depth as the room's,
         and the plan then sized a 1'3" room. Below a person's width the
         card's own depth is the better guess. */
      const roomy = ROOMY.includes(state.setup);
      const dIn = roomy && scan.size.d_in < ROOMY_MIN_DEPTH_IN
        ? (SETUP_DIMS[state.setup] || { d: 5 }).d * 12 : scan.size.d_in;
      /* A fridge's photos show the fresh-food part, not the freezer under
         or beside it, so a read below a full appliance's height measured
         the compartment. The live French-door run (12-16) said 3'3" on the
         size step while the plan, which drew the whole unit, said 5'10".
         The card's own height is the better guess there. */
      const hIn = state.space === 'fridge' && scan.size.h_in < FRIDGE_MIN_H_IN
        ? (SETUP_DIMS[state.setup] || { h: 5.75 }).h * 12 : scan.size.h_in;
      state.dimsFt = { w: clamp('w', scan.size.w_in), h: clamp('h', hIn), d: clamp('d', dIn) };
      state.dimsFromScan = true;
    }
    syncDims(false);
    if(scan.shelfCount && state.dims) state.dims.shelves = scan.shelfCount;
  }
  if(!state.catsTouched && scan.categories.length) state.cats = optionsForHousehold(scan.categories, state.household);
  state.detected = scan.items.map(i => i.name);
  if(!state.ownedTouched) state.owned = scan.containers.map(c => ({ type: c.type, count: c.count }));
  /* Pets and styles, each only while the user has not answered that step. */
  const petTypes = petsFromScan(scan);
  const h = state.household;
  if(petTypes.length && !state.householdTouched && !(h.petCount > 0)){
    h.petCount = 1;
    h.pets.present = 'yes';
    h.pets.types = petTypes.slice();
    state.petsFromScan = true;
  }
  if(!state.stylesTouched){
    const seen = stylesFromScan(scan, (STYLESETS[state.space] || STYLESETS.pantry).map(o => o.label));
    if(seen.length){
      state.styles = seen;
      recomputePrefs();
    }
  }
}

/* Take back what a read filled in, answer by answer, wherever the user has
   not since answered it themselves. Called when every photo is removed,
   when a newer read replaces this one, and when a newer photo set cannot be
   read (its answers would describe photos that are gone). Answers the user
   gave are never touched: each one is guarded by the same flag that kept
   the read from filling it. */
export function retractScanAnswers(){
  const scan = state.scan;
  const prior = scanPrior;
  scanPrior = null;
  /* No read on record: the wizard was reset (a new space) since the prior
     was taken, so it describes answers that are already gone. */
  if(!scan) return;
  if(prior){
    if(!state.setupTouched && scan && scan.seenSetup && state.setup === scan.seenSetup && prior.setup && prior.setup !== state.setup){
      state.setup = prior.setup;
      state.setupLabel = prior.setupLabel;
      if(!dimsMeasured(state.dims, state.setup)) applySetupDims(state.setup);
    }
    if(!state.catsTouched) state.cats = prior.cats.slice();
    if(state.petsFromScan && !state.householdTouched){
      const h = state.household;
      h.petCount = prior.petCount;
      h.pets.present = prior.petsPresent;
      h.pets.types = prior.petTypes.slice();
    }
    if(!state.stylesTouched){
      state.styles = prior.styles.slice();
      recomputePrefs();
    }
  }
  if(state.dimsFromScan && !dimsMeasured(state.dims, state.setup)){
    applySetupDims(state.setup);
    if(state.dims) state.dims.shelves = null;
  }
  state.dimsFromScan = false;
  if(!state.householdTouched) state.petsFromScan = false;
  if(!state.ownedTouched) state.owned = [];
  state.detected = [];
  state.scan = null;
}

/* dims are stored in inches (the plan/3D contract); dimsFt drives the UI. */
export function dimsFtNums(){
  const dd = SETUP_DIMS[state.setup] || { w: 3, h: 6.5, d: 1.5 };
  const f = state.dimsFt || dd;
  const n = (v, fb) => { const x = parseFloat(v); return Number.isFinite(x) && x > 0 ? x : fb; };
  return { w: n(f.w, dd.w), h: n(f.h, dd.h), d: n(f.d, dd.d) };
}
function dimsAreDefault(){
  const dd = SETUP_DIMS[state.setup];
  if(!dd) return false;
  const n = dimsFtNums();
  return n.w === dd.w && n.h === dd.h && n.d === dd.d;
}
/* `measured` says whether these are numbers the user gave (dimsMeasured in
   wizard-data.js). Left out, it keeps whatever the dims already said, so a
   blur on a field the user only focused does not turn a card default into a
   measurement. */
function syncDims(measured){
  const n = dimsFtNums();
  const was = !!(state.dims && dimsMeasured(state.dims, state.setup));
  state.dims = {
    w_in: Math.round(n.w * 12),
    h_in: Math.round(n.h * 12),
    d_in: Math.round(n.d * 12),
    shelves: (state.dims && state.dims.shelves) || null,
    measured: typeof measured === 'boolean' ? measured : was,
  };
  if(measured === true) state.dimsFromScan = false;
}

/* Styles + shopping answers feed the deterministic personalization layer
   through the existing preference vocabulary; raw labels also travel in the
   analysis context for the AI path. */
export function recomputePrefs(){
  /* The Set itself is built in wizard-data.js mergePrefs, which also carries
     forward the household step's home-limit chips. This function used to start
     from an empty Set, so tapping a style or shopping card after the household
     step silently dropped "Nothing drilled or mounted": the chip still showed
     selected on the way back and review still listed it, but the plan named a
     pegboard zone. Only the budget and upgrades side effects stay here. */
  const prefs = mergePrefs({
    styles: state.styles, shoppingPref: state.shoppingPref,
    shoppingTouched: state.shoppingTouched, previous: state.prefs,
  });
  if(!state.shoppingTouched){
    /* Nobody has answered the shopping step yet, so neither constraint is
       theirs to apply.

       The preselected card is "Use what I have", and treating it as an answer
       made it the most consequential thing the app decided on a user's behalf:
       it added "Use only what I already own" to prefs, pinned the budget to
       $0, and every one of applyBudget's five scrub sites then emptied
       productNeeds on ANY plan — model, demo or offline — and printed "You
       told us to use only what you already own" over it. Someone who walked
       through the wizard accepting the defaults got no recommendations at all
       and a sentence claiming they had asked for that.

       Review already labelled it "our default" and the card already rendered
       unselected. The interface was honest; only the engine was not.

       Adding neither pref is the point: "Open to buying storage" is just as
       much a claim about the user, and it makes the report announce a decision
       they did not make. No constraint means the plan may suggest products,
       and the report says plainly that they are optional. */
    if(state.budget === '$0') state.budget = null;
    state.upgrades = true;
  }else if(state.shoppingPref === 'Use what I have'){
    state.budget = '$0';
    state.upgrades = false;
  }else{
    if(state.budget === '$0') state.budget = null;
    state.upgrades = true;
  }
  state.prefs = prefs;
}

/* ---------- footer context string ---------- */
export function wizardContextString(screenId){
  const step = stepNumFor(screenId);
  if(step <= 1) return '';
  const room = roomFor(state.space);
  const area = areaFor(state.space);
  const n = dimsFtNums();
  const roomy = ROOMY.includes(state.setup);
  const ctx = [room.label, area.label];
  if(step > 3 && state.setupLabel) ctx.push(state.setupLabel);
  const mu = isMetric();
  if(step > 4) ctx.push(roomy ? fmtFt(n.w, mu) + ' × ' + fmtFt(n.d, mu) : fmtFt(n.w, mu) + ' × ' + fmtFt(n.h, mu));
  const kids = state.household.kidCount || 0;
  if(step > 6 && kids > 0) ctx.push(plural(kids, 'kid'));
  return ctx.join('  ·  ');
}

function plural(n, w){ return n + ' ' + w + (n === 1 ? '' : 's'); }

/* ---------- card / chip renderers ---------- */

function cardArt(entry){
  // The label beneath each illustration already names it, so the art is
  // decorative for assistive technology and never duplicates button copy.
  return art(entry.artKey);
}

function markSelected(wrap, active){
  /* Descendants, not children: on the space step the cards sit inside a
     group per room. Every card this touches carries aria-pressed, or
     aria-checked where the cards are radios (the space step). */
  [...wrap.querySelectorAll('[aria-pressed],[aria-checked]')].forEach(card => {
    const selected = card === active;
    card.classList.toggle('sel', selected);
    card.setAttribute(card.hasAttribute('aria-checked') ? 'aria-checked' : 'aria-pressed', String(selected));
  });
}

/* Roving tabindex for the space cards: one card is in the Tab order, the rest
   are reached with the arrow keys. */
function roveTo(wrap, card){
  wrap.querySelectorAll('.room-card').forEach(c => { c.tabIndex = c === card ? 0 : -1; });
}

/* One screen for every space, grouped under its room the way the
   homepage gallery is. Both answers are still recorded: the card carries its
   room, and setArea() sets the pair, so nothing downstream (the setup list,
   the context string, the review rows, the saved space) knows the step went. */
function renderSpace(){
  const wrap = document.getElementById('space-cards');
  if(!wrap) return;
  wrap.innerHTML = '';
  /* One answer among ten cards is a radio group: each card is a radio that
     says whether it is checked, one card is in the Tab order (the chosen one,
     or the first), and the arrow keys move between the cards and choose, the
     way radios do. Ten buttons with aria-pressed read as ten separate
     switches; a radio group reads as one question with ten answers and
     says which is checked. */
  wrap.setAttribute('role', 'radiogroup');
  const question = wrap.closest('.screen')?.querySelector('h1,h2');
  if(question){
    if(!question.id) question.id = 'space-h';
    wrap.setAttribute('aria-labelledby', question.id);
  }
  ROOMS.forEach(room => {
    const group = document.createElement('div');
    group.className = 'wiz-space-group';
    group.dataset.room = room.id;
    const heading = document.createElement('h2');
    heading.className = 'wiz-space-room';
    heading.textContent = room.label;
    const cards = document.createElement('div');
    cards.className = 'room-cards';
    (AREAS[room.id] || []).forEach((a, index) => {
      const b = document.createElement('button');
      b.type = 'button';
      /* state.space is never empty (the pantry placeholder), so "is this the
         selected card" has to ask whether anyone selected one at all. */
      const picked = state.spaceTouched && state.space === a.id;
      b.className = 'room-card' + (picked ? ' sel' : '');
      b.dataset.room = room.id;
      b.dataset.area = a.id;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(picked));
      b.tabIndex = -1;
      b.innerHTML = `
        <div class="rc-img card-visual">${cardArt(a)}</div>
        <span class="rc-check">${CHECK}</span>
        <div class="rc-label"><h3>${a.label}</h3><p>${a.desc}</p></div>`;
      b.onclick = () => {
        if(state.space !== a.id){
          /* setArea() clears the uploaded photos and resets the measurements to
             the new setup's defaults. Both are things the user typed or took, and
             losing them silently is the worst thing this wizard did — the photo
             step even went on displaying the old tiles afterwards. Ask first, and
             only when there is actually something to lose. */
          /* Declined: put the tick back where it was, which may be nowhere
             now that the placeholder card arrives unticked. */
          if(!confirmAreaChange(a.label)){ markSelected(wrap, wrap.querySelector('.sel')); return; }
          setArea(room.id, a.id);
        }
        // Tapping the card that already holds the placeholder is still a choice.
        state.spaceTouched = true;
        markSelected(wrap, b); roveTo(wrap, b); updateGate();
      };
      cards.appendChild(b);
    });
    group.append(heading, cards);
    wrap.appendChild(group);
  });
  const cards = [...wrap.querySelectorAll('.room-card')];
  roveTo(wrap, cards.find(c => c.classList.contains('sel')) || cards[0]);
  /* The wrap outlives its cards (innerHTML is cleared on every render), so
     the keys are wired once. */
  if(!wrap.dataset.keys){
    wrap.dataset.keys = '1';
    wrap.addEventListener('keydown', e => {
      const all = [...wrap.querySelectorAll('.room-card')];
      const at = all.indexOf(/** @type {HTMLElement} */ (document.activeElement));
      if(at < 0) return;
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      const to = step ? (at + step + all.length) % all.length
        : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : -1;
      if(to < 0) return;
      e.preventDefault();
      roveTo(wrap, all[to]);
      all[to].focus();
      all[to].click();
    });
  }
}

/* True if it is safe to proceed: nothing to lose, or the user said go ahead.
   Note state.dimsFt is always populated — every setup seeds it with defaults —
   so "did they measure?" has to mean "does it differ from the default", not
   "is it set". Otherwise this asks on every single area change. */
/* Shared by every way of picking a space: this step's cards, the landing
   page's gallery and the Product Library's "Plan this space". The last two
   used to call setArea straight away, so a tap on the homepage threw away a
   finished plan without a word. A plan already in My spaces is not lost by
   switching, and the landing page's sample was never theirs. */
export function confirmAreaChange(nextLabel){
  const photos = state.uploadedFiles.length;
  const def = SETUP_DIMS[state.setup];
  const cur = dimsFtNums();
  const typed = !!def && (cur.w !== def.w || cur.h !== def.h || cur.d !== def.d);
  const plan = !!state.ai && !state.activeSpaceId && !planIsSample();
  if(!photos && !typed && !plan) return true;
  const lost = [];
  if(plan) lost.push('your current plan');
  if(photos) lost.push(photos === 1 ? 'your photo' : `your ${photos} photos`);
  if(typed)  lost.push('the measurements you entered');
  return confirm(
    `Switching to ${nextLabel} starts that space fresh, so ${lost.join(' and ')} will be cleared.\n\nSwitch anyway?`
  );
}

function renderSetup(){
  const wrap = document.getElementById('setup-cards');
  if(!wrap) return;
  const area = areaFor(state.space);
  const h = document.querySelector('#screen-setup h1');
  if(h) h.textContent = `Which one looks like your ${area.short}?`;
  wrap.innerHTML = '';
  (SETUP_TYPES[state.space] || []).forEach((t, index) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wz-setup' + (state.setup === t.id ? ' sel' : '');
    b.setAttribute('aria-pressed', String(state.setup === t.id));
    b.innerHTML = `
      <span class="wz-check">${CHECK}</span>
      <span class="ws-img card-visual">${cardArt(t)}</span>
      <span class="ws-ttl">${t.label}</span>
      <span class="ws-sub">${t.desc}</span>`;
    b.onclick = () => { setSetup(t.id); markSelected(wrap, b); renderSetupNote(); };
    wrap.appendChild(b);
  });
  renderSetupNote();
}

/* Says which card came from the photos, until the user picks one. */
function renderSetupNote(){
  const wrap = document.getElementById('setup-cards');
  if(!wrap) return;
  let note = document.getElementById('setup-scan-note');
  if(!note){
    note = document.createElement('p');
    note.id = 'setup-scan-note';
    note.className = 'wz-prefilled';
    wrap.parentNode.insertBefore(note, wrap);
  }
  const fromPhotos = !state.setupTouched && !!(state.scan && state.scan.seenSetup === state.setup);
  note.classList.toggle('hide', !fromPhotos);
  note.innerHTML = fromPhotos ? `${CHECK_SMALL}Picked from your photos. Tap another if we got it wrong.` : '';
}
const CHECK_SMALL = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-11"/></svg>';

/* The pets and styles the photos filled in, while they are still ours. */
function petsFromPhotos(){
  return !!state.petsFromScan && !state.householdTouched && (state.household.petCount || 0) > 0;
}
function stylesFromPhotos(){
  return !state.stylesTouched && state.styles.length > 0
    && !!state.scan && stylesFromScan(state.scan, (STYLESETS[state.space] || STYLESETS.pantry).map(o => o.label)).length > 0;
}

/* A "we filled this in" line above a step's controls, like the setup card's. */
function renderPrefillNote(id, anchor, text){
  if(!anchor || !anchor.parentNode) return;
  let note = document.getElementById(id);
  if(!note){
    note = document.createElement('p');
    note.id = id;
    note.className = 'wz-prefilled';
    anchor.parentNode.insertBefore(note, anchor);
  }
  note.classList.toggle('hide', !text);
  note.innerHTML = text ? `${CHECK_SMALL}${escapeHtml(text)}` : '';
}
function renderPetsNote(){
  const seen = petsFromPhotos() && state.scan
    ? state.scan.items.map(i => i.name).find(n => petsFromScan({ items: [{ name: n }] }).length) : null;
  renderPrefillNote('pets-scan-note', document.getElementById('people-rows'),
    seen ? `We saw ${seen.toLowerCase()} in your photos, so we added a pet. Change it if that's wrong.` : '');
}
function renderStyleNote(){
  renderPrefillNote('style-scan-note', document.getElementById('style-cards'),
    stylesFromPhotos() ? 'Picked from what is already on your shelves. Tap to change.' : '');
}

/* ---------- measurements ---------- */

/* Bounds are the same physical space in both systems, converted and rounded to
   a number a person would actually type: 14 ft is 426.72 cm, and offering that
   as a maximum reads like a machine talking. The metric step is 5 cm rather
   than the 7.62 that 0.25 ft converts to, for the same reason. state.dimsFt
   stays in feet throughout — only what is shown and what is typed changes. */
const MEASURE_FIELDS = [
  { k: 'w', label: 'Width', min: 1, max: 14, cmMin: 30, cmMax: 430, aria: 'Width' },
  { k: 'd', label: 'Depth', min: 0.5, max: 10, cmMin: 15, cmMax: 300, aria: 'Depth' },
  { k: 'h', label: 'Height', min: 1, max: 10, cmMin: 30, cmMax: 300, aria: 'Height' },
];

/* The input works in whichever unit is showing; these move a field's value
   across that boundary without ever touching what is stored. */
const CM_PER_FT = 30.48;
const toDisplay = (ft, metric) => metric ? Math.round(ft * CM_PER_FT) : ft;
const fromDisplay = (v, metric) => metric ? v / CM_PER_FT : v;
const bounds = (f, metric) => metric
  ? { min: f.cmMin, max: f.cmMax, step: 5 }
  : { min: f.min, max: f.max, step: 0.25 };

function renderMeasure(){
  const wrap = document.getElementById('measure-fields');
  if(!wrap) return;
  const area = areaFor(state.space);
  const h = document.querySelector('#screen-measure h1');
  // "How big is your drawers?" was the heading for two of the nine spaces.
  if(h) h.textContent = `How big ${area.plural ? 'are' : 'is'} your ${area.short}?`;
  const roomy = ROOMY.includes(state.setup);
  const inside = INSIDE_DEPTH.includes(state.setup);
  const metric = isMetric();
  const n = dimsFtNums();
  const raw = state.dimsFt || n;
  renderUnitToggle();
  wrap.innerHTML = MEASURE_FIELDS.map(f => {
    const b = bounds(f, metric);
    const shown = toDisplay(raw[f.k], metric);
    return `
    <label class="wz-measure">
      <span class="wm-row">
        <span class="wm-name">${f.k === 'd' && roomy ? 'Room depth' : f.k === 'd' && inside ? 'Inside depth' : f.label}</span>
        <span class="wm-input">
          <input type="number" min="${b.min}" max="${b.max}" step="${b.step}" value="${shown}"
            id="m-num-${f.k}" aria-label="${f.aria} in ${metric ? 'centimetres' : 'feet'}" inputmode="decimal">
          <span class="wm-unit">${metric ? 'cm' : 'ft'}</span>
          <span class="wm-val" id="m-val-${f.k}">${fmtFt(n[f.k], metric)}</span>
        </span>
      </span>
      <input type="range" min="${b.min}" max="${b.max}" step="${b.step}" value="${toDisplay(n[f.k], metric)}"
        id="m-range-${f.k}" aria-label="${f.aria} in ${metric ? 'centimetres' : 'feet'}">
      <span class="wm-note" id="m-note-${f.k}" role="status" aria-live="polite"></span>
    </label>`;
  }).join('');

  MEASURE_FIELDS.forEach(f => {
    const num = document.getElementById('m-num-' + f.k);
    const range = document.getElementById('m-range-' + f.k);
    num.oninput = () => {
      state.dimsFt = state.dimsFt || dimsFtNums();
      /* Only a usable number is written. Storing '' or NaN mid-typing meant the
         value in force fell back to the SETUP's default, so the last good
         number the user typed was gone before blur could restore it. */
      const typed = parseFloat(num.value);
      if(Number.isFinite(typed) && typed > 0) state.dimsFt[f.k] = fromDisplay(typed, isMetric());
      syncDims(true); refreshMeasure(f.k, false);
    };
    num.onblur = () => {
      // Same guard as oninput: dimsFt is legitimately null for a plan that
      // never measured anything (the sample plan, a restored draft with no
      // dims), and blur fires on a field the user only focused.
      state.dimsFt = state.dimsFt || dimsFtNums();
      /* Typing 0, a negative, or letters used to leave the field reading 3 —
         the Cabinet default — with no notice, so a 14-inch cabinet was
         planned, dimensioned and product-fitted as a three-foot one. The
         number the report quotes has to be one the user can recognize, so a
         value we could not use is replaced visibly and the replacement is
         named. */
      const metric = isMetric();
      const b = bounds(f, metric);
      const unit = metric ? 'cm' : 'ft';
      const raw = String(num.value).trim();
      const typed = parseFloat(raw);
      const inForce = dimsFtNums()[f.k];
      /* The comparison happens in the unit the user typed in, so the number
         quoted back is the number they can see in the field. Only the result
         crosses back into feet for storage. */
      let shown = toDisplay(inForce, metric), note = '';
      if(raw === '' || !Number.isFinite(typed) || typed <= 0){
        note = `We kept ${fmtFt(inForce, metric)}. This needs a number.`;
      }else if(typed < b.min || typed > b.max){
        shown = Math.min(b.max, Math.max(b.min, typed));
        note = `${raw} ${unit} is outside what we can plan for, so we used ${fmtFt(fromDisplay(shown, metric), metric)}.`;
      }else{
        shown = typed;
      }
      state.dimsFt[f.k] = fromDisplay(shown, metric); num.value = shown;
      syncDims(); refreshMeasure(f.k, true);
      const noteEl = document.getElementById('m-note-' + f.k);
      if(noteEl){
        noteEl.textContent = note;
        noteEl.classList.toggle('show', !!note);
      }
    };
    range.oninput = () => {
      state.dimsFt = state.dimsFt || dimsFtNums();
      state.dimsFt[f.k] = fromDisplay(parseFloat(range.value), isMetric());
      num.value = range.value;
      syncDims(true); refreshMeasure(f.k, false);
    };
  });
  refreshMeasureSummary();
}

function refreshMeasure(k, syncRange){
  const metric = isMetric();
  const n = dimsFtNums();
  const val = document.getElementById('m-val-' + k);
  if(val) val.textContent = fmtFt(n[k], metric);
  const range = document.getElementById('m-range-' + k);
  const shown = toDisplay(n[k], metric);
  if(range && (syncRange || Math.abs(parseFloat(range.value) - shown) > 0.001)) range.value = shown;
  refreshMeasureSummary();
}

function refreshMeasureSummary(){
  const el = document.getElementById('measure-summary');
  if(!el) return;
  /* A size read off one photo can be a foot out either way. It is offered as
     a starting point and never presented as measured. */
  const estimate = state.dimsFromScan && !dimsMeasured(state.dims, state.setup);
  const shelves = estimate && state.scan && state.scan.shelfCount ? `, with ${plural(state.scan.shelfCount, 'level')} we could see` : '';
  el.innerHTML = estimate
    ? `Estimated from your photos: about <b>${escapeHtml(measureSummary(state.setup, dimsFtNums(), isMetric()))}</b>${shelves}. Photos can be off by a foot or so, so measure if you can.`
    : `About <b>${escapeHtml(measureSummary(state.setup, dimsFtNums(), isMetric()))}</b>. Sound right?`;
}

/* The toggle switches what is displayed, never what is stored, so flipping it
   mid-measure re-renders the same space in the other system rather than
   resetting anything. */
function renderUnitToggle(){
  const wrap = document.getElementById('measure-units');
  if(!wrap) return;
  wrap.innerHTML = UNITS.map(u => `
    <button type="button" class="wz-unit${state.units === u ? ' on' : ''}" data-units="${u}"
      aria-pressed="${state.units === u}">${u === 'metric' ? 'cm' : 'ft / in'}</button>`).join('');
  wrap.querySelectorAll('[data-units]').forEach(b => {
    b.onclick = () => { setUnits(b.dataset.units); renderMeasure(); };
  });
}

/* ---------- household ---------- */

const PEOPLE = [
  { k: 'adults', label: 'Adults' },
  { k: 'kidCount', label: 'Kids' },
  { k: 'petCount', label: 'Pets' },
];

function renderHousehold(){
  const wrap = document.getElementById('people-rows');
  if(!wrap) return;
  const h = state.household;
  wrap.innerHTML = PEOPLE.map(p => `
    <div class="wz-count">
      <span class="wc-name">${p.label}</span>
      <div class="wc-ctl">
        <button type="button" class="wc-btn" data-k="${p.k}" data-d="-1" aria-label="Fewer">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M5 12h14"/></svg>
        </button>
        <span class="wc-val" id="count-${p.k}">${h[p.k] || 0}</span>
        <button type="button" class="wc-btn" data-k="${p.k}" data-d="1" aria-label="More">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
        </button>
      </div>
    </div>`).join('');
  wrap.querySelectorAll('.wc-btn').forEach(btn => {
    btn.onclick = () => {
      const k = btn.dataset.k, d = parseInt(btn.dataset.d, 10);
      h[k] = Math.max(0, Math.min(12, (h[k] || 0) + d));
      document.getElementById('count-' + k).textContent = h[k];
      syncHouseholdPresence();
      renderKidAges();
      renderPetTypes();
      renderPetsNote();
    };
  });
  renderPetsNote();
  renderKidAges();
  renderPetTypes();
  renderMobility();
  renderConstraints();
  renderHouseholdNotes();
}

/* Chip pickers all follow the kid-ages shape: toggle a value in an array on
   state.household, keep aria-pressed truthful. */
function renderChipPicker(wrapId, values, list){
  const wrap = document.getElementById(wrapId);
  if(!wrap) return;
  wrap.innerHTML = '';
  values.forEach(value => {
    const chip = document.createElement('button');
    chip.type = 'button';
    const on = () => list().includes(value);
    chip.className = 'chip' + (on() ? ' sel' : '');
    chip.setAttribute('aria-pressed', String(on()));
    chip.textContent = value;
    chip.onclick = () => {
      const arr = list();
      const i = arr.indexOf(value);
      i < 0 ? arr.push(value) : arr.splice(i, 1);
      chip.classList.toggle('sel');
      chip.setAttribute('aria-pressed', String(on()));
    };
    wrap.appendChild(chip);
  });
}

function renderPetTypes(){
  const block = document.getElementById('pet-types-block');
  if(!block) return;
  const h = state.household;
  if(!Array.isArray(h.pets.types)) h.pets.types = [];
  // Only worth asking once they've said there are pets.
  block.classList.toggle('hide', (h.petCount || 0) < 1);
  renderChipPicker('pet-type-chips', PET_TYPES, () => h.pets.types);
}

function renderMobility(){
  const h = state.household;
  if(!Array.isArray(h.mobility)) h.mobility = [];
  renderChipPicker('mobility-chips', MOBILITY_NEEDS, () => h.mobility);
}

/* Home constraints (HOME_CONSTRAINTS, in wizard-data.js). Each chip writes
   straight into state.prefs, which is what makes it reach both paths: the
   deterministic engine reads prefs, and buildAnalysisContext forwards them to
   the model. */
function renderConstraints(){
  const wrap = document.getElementById('constraint-chips');
  if(!wrap) return;
  if(!(state.prefs instanceof Set)) state.prefs = new Set(state.prefs || []);
  wrap.innerHTML = '';
  // A limit picked for another space goes with it; one that means nothing
  // here is not asked.
  const here = constraintsFor(state.space);
  for(const [, pref] of HOME_CONSTRAINTS){
    if(!here.some(([, p]) => p === pref)) state.prefs.delete(pref);
  }
  const block = document.getElementById('constraints-block');
  if(block) block.classList.toggle('hide', !here.length);
  for(const [label, pref] of here){
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip' + (state.prefs.has(pref) ? ' sel' : '');
    chip.textContent = label;
    chip.setAttribute('aria-pressed', String(state.prefs.has(pref)));
    chip.onclick = () => {
      if(state.prefs.has(pref)) state.prefs.delete(pref); else state.prefs.add(pref);
      chip.classList.toggle('sel', state.prefs.has(pref));
      chip.setAttribute('aria-pressed', String(state.prefs.has(pref)));
    };
    wrap.appendChild(chip);
  }
}

/* Free text, already forwarded to the model by buildAnalysisContext and
   already fenced as untrusted there — it just had nowhere to be typed. */
function renderHouseholdNotes(){
  const box = document.getElementById('household-notes');
  if(!box) return;
  box.value = state.household.notes || '';
  const count = document.getElementById('household-notes-count');
  const MAX = Number(box.getAttribute('maxlength')) || 400;
  /* The cap used to be silent: typing simply stopped. Say how much room is
     left, and only get loud about it near the end. */
  const showCount = () => {
    if(!count) return;
    const left = MAX - box.value.length;
    count.textContent = left === 0
      ? 'Character limit reached'
      : `${left} character${left === 1 ? '' : 's'} left`;
    count.classList.toggle('is-low', left <= 40);
  };
  box.oninput = () => { state.household.notes = box.value; showCount(); };
  showCount();
}

/* Presence stays the canonical 'yes'/'no' strings the rest of the app expects. */
function syncHouseholdPresence(){
  state.householdTouched = true;   // a counter moved: the answer is theirs now
  state.householdQuick = false;    // and so are the counts
  pruneForHousehold();
}

/* Keep presence, ages, types and the kid-only picks in step with the counts. */
function pruneForHousehold(){
  const h = state.household;
  h.kids.present = (h.kidCount || 0) > 0 ? 'yes' : 'no';
  if(h.kids.present === 'no') h.kids.ages = [];
  h.pets.present = (h.petCount || 0) > 0 ? 'yes' : 'no';
  if(h.pets.present === 'no') h.pets.types = [];

  /* Someone can tick "Kids' snacks", walk back to household, and set kids to
     zero. Hiding the chip from then on is not enough: the earlier selection is
     still in state and would ride into the analysis context, where the model
     is told there are no children and the validator rejects any kid-safety
     flag. Prune the selections to match the answer. */
  if(Array.isArray(state.cats)) state.cats = optionsForHousehold(state.cats, h);
  if(Array.isArray(state.goals)){
    const kept = optionsForHousehold(state.goals, h);
    if(kept.length !== state.goals.length){
      state.goals = kept;
      state.goal = kept.length ? goalIdFor(kept[0]) : null;
    }
  }
}

/* ---------- the photo step's one safety question ----------
   A quick plan skips the household step, but children and animals decide
   where cleaners, blades and small things may go, so that much is asked with
   the photos. It writes the same household the full step does. `householdQuick`
   marks counts nobody gave: "Kids under 10" is not "1 kid". */
export const SAFETY_NONE = 'None of these';
const SAFETY_KIDS = 'Kids under 10';
const SAFETY_PETS = { 'Dog': 'Dog', 'Cat': 'Cat', 'Other pet': 'Other' };
export const SAFETY_OPTIONS = [SAFETY_KIDS, ...Object.keys(SAFETY_PETS), SAFETY_NONE];
const YOUNG_MAX = 9;
const isYoungAge = (a) => !KID_AGE_YEARS[a] || KID_AGE_YEARS[a][0] <= YOUNG_MAX;

/* What is ticked now, whoever ticked it: this question, the household step,
   or a pet the photos showed. Empty means nobody has answered. */
export function safetySelection(){
  const h = state.household;
  const ages = h.kids.ages || [], types = h.pets.types || [];
  const on = [];
  if((h.kidCount || 0) > 0 && (!ages.length || ages.some(isYoungAge))) on.push(SAFETY_KIDS);
  if((h.petCount || 0) > 0){
    Object.keys(SAFETY_PETS).forEach(o => { if(types.includes(SAFETY_PETS[o])) on.push(o); });
    if(!types.length) on.push('Other pet');   // a pet nobody named
  }
  return on.length || !state.householdTouched ? on : [SAFETY_NONE];
}

export function toggleSafety(option){
  const h = state.household;
  const adding = !safetySelection().includes(option);
  const dropYoungKids = () => {
    h.kids.ages = (h.kids.ages || []).filter(a => !isYoungAge(a));
    if(!h.kids.ages.length) h.kidCount = 0;   // a teen they told us about stays
  };
  if(!state.householdTouched) state.householdQuick = true;
  if(option === SAFETY_NONE){
    dropYoungKids();
    h.petCount = 0;
    h.pets.types = [];
  }else if(option === SAFETY_KIDS){
    if(adding){ h.kidCount = Math.max(1, h.kidCount || 0); h.kids.ages = []; }
    else dropYoungKids();
  }else{
    const type = SAFETY_PETS[option];
    const types = (h.pets.types || []).filter(t => t !== type);
    if(adding) types.push(type);
    h.pets.types = types;
    h.petCount = types.length ? Math.max(types.length, h.petCount || 0) : 0;
  }
  pruneForHousehold();
  /* Unticking the last one takes the answer back. It is not "none": that is
     its own button, because it is the answer that relaxes the rules. */
  const answered = adding || !state.householdQuick || h.kidCount > 0 || h.petCount > 0;
  state.householdTouched = answered;
  if(!answered) state.householdQuick = false;
}

function renderKidAges(){
  const block = document.getElementById('kid-ages-block');
  if(!block) return;
  const h = state.household;
  block.classList.toggle('hide', (h.kidCount || 0) < 1);
  const wrap = document.getElementById('kid-age-chips');
  wrap.innerHTML = '';
  KID_AGES.forEach(a => {
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'chip' + (h.kids.ages.includes(a) ? ' sel' : '');
    c.setAttribute('aria-pressed', h.kids.ages.includes(a));
    c.textContent = a;
    c.onclick = () => {
      const i = h.kids.ages.indexOf(a);
      i < 0 ? h.kids.ages.push(a) : h.kids.ages.splice(i, 1);
      c.classList.toggle('sel');
      c.setAttribute('aria-pressed', c.classList.contains('sel'));
    };
    wrap.appendChild(c);
  });
}

/* ---------- contents (categories) ---------- */

function renderContents(){
  const wrap = document.getElementById('contents-chips');
  if(!wrap) return;
  const cfg = SPACE_CFG[state.space] || SPACE_CFG.pantry;
  const note = document.getElementById('contents-detected');
  // Only while the chips are still the ones the photos ticked.
  if(note) note.classList.toggle('hide', !(state.detected.length && state.cats.length && !state.catsTouched));
  syncFreezerAsk();
  wrap.innerHTML = '';
  optionsForHousehold(cfg.categories, state.household).forEach(cat => {
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'chip wz-cat' + (state.cats.includes(cat) ? ' sel' : '');
    c.setAttribute('aria-pressed', state.cats.includes(cat));
    c.textContent = cat;
    c.onclick = () => {
      state.catsTouched = true;
      const i = state.cats.indexOf(cat);
      i < 0 ? state.cats.push(cat) : state.cats.splice(i, 1);
      c.classList.toggle('sel');
      c.setAttribute('aria-pressed', c.classList.contains('sel'));
      syncFreezerAsk();
    };
    wrap.appendChild(c);
  });
  renderContentsSeen();
  renderOwned();
}

/* A fridge's photos show the fresh-food part. The live French-door run
   (12-16) read the shelves and doors but nothing in the freezer drawer, and
   the plan never asked what was in it. After a photo read with no frozen
   chip ticked, the step says so, until one is. */
export const freezerUnasked = () => state.space === 'fridge' && !!state.scan
  && !state.cats.some(c => /^frozen/i.test(c));
function syncFreezerAsk(){
  const ask = document.getElementById('contents-freezer');
  if(ask) ask.classList.toggle('hide', !freezerUnasked());
}

/* What the quick photo read named, shown so the user can see the plan will
   work from their own things rather than our chip list. Read only here: the
   chips above are the answer; these travel to the analysis as what was seen. */
const SEEN_SHOWN = 14;
function renderContentsSeen(){
  const block = document.getElementById('contents-seen');
  const chips = document.getElementById('contents-seen-chips');
  if(!block || !chips) return;
  const items = (state.scan && state.scan.items) || [];
  block.classList.toggle('hide', !items.length);
  const shown = items.slice(0, SEEN_SHOWN).map(i =>
    `<span class="wz-detected-chip">${escapeHtml(i.count && i.count > 1 ? `${i.name} ×${i.count}` : i.name)}</span>`);
  if(items.length > SEEN_SHOWN) shown.push(`<span class="wz-detected-chip muted">+${items.length - SEEN_SHOWN} more</span>`);
  chips.innerHTML = shown.join('');
}

/* Organizers the photos show. Ticked means "I have this, use it": the list
   goes to the analysis, which plans around them before suggesting anything
   to buy. Unticking one is an edit, so a later read no longer refills it. */
function renderOwned(){
  const block = document.getElementById('contents-owned');
  const wrap = document.getElementById('contents-owned-chips');
  if(!block || !wrap) return;
  const seen = (state.scan && state.scan.containers) || [];
  block.classList.toggle('hide', !seen.length);
  wrap.innerHTML = '';
  seen.forEach(c => {
    const on = state.owned.some(o => o.type === c.type);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (on ? ' sel' : '');
    b.setAttribute('aria-pressed', String(on));
    b.textContent = containerLabel(c.type, c.count);
    b.onclick = () => {
      state.ownedTouched = true;
      const i = state.owned.findIndex(o => o.type === c.type);
      if(i < 0) state.owned.push({ type: c.type, count: c.count }); else state.owned.splice(i, 1);
      const now = i < 0;
      b.classList.toggle('sel', now);
      b.setAttribute('aria-pressed', String(now));
    };
    wrap.appendChild(b);
  });
}

/* ---------- goals ---------- */

function renderGoals(){
  const wrap = document.getElementById('goal-list');
  if(!wrap) return;
  const cfg = SPACE_CFG[state.space] || SPACE_CFG.pantry;
  wrap.innerHTML = '';
  optionsForHousehold(cfg.goals, state.household).forEach(goal => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wz-goal' + (state.goals.includes(goal) ? ' sel' : '');
    b.setAttribute('aria-pressed', state.goals.includes(goal));
    b.innerHTML = `<span class="wg-box"><span class="wg-check">${CHECK}</span></span><span class="wg-txt">${escapeHtml(goal)}</span>`;
    b.onclick = () => {
      const i = state.goals.indexOf(goal);
      i < 0 ? state.goals.push(goal) : state.goals.splice(i, 1);
      b.classList.toggle('sel');
      b.setAttribute('aria-pressed', b.classList.contains('sel'));
      state.goal = goalIdFor(state.goals[0]);
    };
    wrap.appendChild(b);
  });
}

/* ---------- style ---------- */

const STYLE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="14" x="3" y="6" rx="2"/><path d="M3 10h18M8 6V4M16 6V4"/></svg>';

function renderStyle(){
  const wrap = document.getElementById('style-cards');
  if(!wrap) return;
  const styles = STYLESETS[state.space] || STYLESETS.pantry;
  wrap.innerHTML = '';
  styles.forEach(o => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wz-style' + (state.styles.includes(o.label) ? ' sel' : '');
    b.setAttribute('aria-pressed', state.styles.includes(o.label));
    b.innerHTML = `
      <span class="wz-check">${CHECK}</span>
      <span class="ws-ico">${STYLE_ICON}</span>
      <span class="ws-ttl">${escapeHtml(o.label)}</span>
      <span class="ws-sub">${escapeHtml(o.desc)}</span>`;
    b.onclick = () => {
      state.stylesTouched = true;
      renderStyleNote();
      const i = state.styles.indexOf(o.label);
      i < 0 ? state.styles.push(o.label) : state.styles.splice(i, 1);
      b.classList.toggle('sel');
      b.setAttribute('aria-pressed', b.classList.contains('sel'));
      recomputePrefs();
    };
    wrap.appendChild(b);
  });
  renderStyleNote();
}

/* ---------- effort ---------- */

const EFFORT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

function renderEffort(){
  const wrap = document.getElementById('effort-cards');
  if(!wrap) return;
  wrap.innerHTML = '';
  EFFORT_OPTS.forEach(o => {
    const b = document.createElement('button');
    b.type = 'button';
    /* Untouched, the default is not drawn as a choice — see state.js. It is
       still the value the plan is built from; it just does not claim to be
       the user's answer until they give one. */
    const chosen = state.effortTouched && state.effort === o.label;
    b.className = 'wz-effort' + (chosen ? ' sel' : '');
    // single-select: expose the choice, the way every other step in the wizard
    // does. Selection used to be conveyed by the CSS class alone.
    b.setAttribute('aria-pressed', String(chosen));
    b.innerHTML = `
      <span class="we-ico">${EFFORT_ICON}</span>
      <span class="we-txt"><span class="ws-ttl">${o.label}</span><span class="ws-sub">${o.desc}</span></span>
      <span class="wz-check">${CHECK}</span>`;
    b.onclick = () => { state.effort = o.label; state.effortTouched = true; renderEffort(); };
    wrap.appendChild(b);
  });
}

/* ---------- shopping ---------- */

function renderShopping(){
  const wrap = document.getElementById('shopping-cards');
  if(!wrap) return;
  wrap.innerHTML = '';
  SHOPPING_OPTS.forEach(o => {
    const b = document.createElement('button');
    b.type = 'button';
    const chosen = state.shoppingTouched && state.shoppingPref === o.label;
    b.className = 'wz-shop' + (chosen ? ' sel' : '');
    b.setAttribute('aria-pressed', String(chosen));
    b.innerHTML = `
      <span class="wz-check">${CHECK}</span>
      <span class="ws-ttl">${o.label}</span>
      <span class="ws-sub">${o.desc}</span>`;
    b.onclick = () => { state.shoppingPref = o.label; state.shoppingTouched = true; recomputePrefs(); renderShopping(); };
    wrap.appendChild(b);
  });
}

/* ---------- review ---------- */

/* An answer we filled in, said so. Review is headed "Here's what we heard",
   and a default the user never gave is not something we heard. */
const dflt = (value) => `${value} (our default, tap Edit to change)`;

function renderReviewSummary(){
  const wrap = document.getElementById('review-rows');
  if(!wrap) return;
  const room = roomFor(state.space);
  const area = areaFor(state.space);
  const h = state.household;
  const people = [plural(h.adults || 0, 'adult'), plural(h.kidCount || 0, 'kid'), plural(h.petCount || 0, 'pet')].join(' · ')
    + ((h.kidCount || 0) > 0 && h.kids.ages.length ? ' (' + h.kids.ages.join(', ') + ')' : '');
  const rows = [
    /* Kitchen and Pantry are what the wizard starts on, and Continue now waits
       for a pick, so on the wizard's own path these are always the user's. A
       draft or row from before the flag, or a jump straight to Review, can
       still land here untouched, and then the placeholder says whose it is. */
    /* One row for the one answer: the space step picks the spot and its room
       together, and two rows read as two questions the wizard never asked. */
    ['Space', state.spaceTouched ? `${area.label} · ${room.label}` : dflt(`${area.label} · ${room.label}`), 'space'],
    ['Photos', plural(state.uploadedFiles.length, 'photo'), 'capture'],
    ['Setup', state.setupLabel, 'setup'],
    /* The setup's starting size is ours until it is changed, the same as the
       household count below (QA, 12-08: Review marked no untouched size). A
       size read off the photos is an estimate, and says so. */
    ['Measurements', dimsAreDefault() ? dflt(measureSummary(state.setup, dimsFtNums(), isMetric()))
      : state.dimsFromScan && !dimsMeasured(state.dims, state.setup) ? measureSummary(state.setup, dimsFtNums(), isMetric()) + ' (estimated from your photos)'
      : measureSummary(state.setup, dimsFtNums(), isMetric()), 'measure'],
    /* Two adults is the wizard's starting count, not something anyone said,
       and this row presented it as heard. Same treatment as Effort below. */
    ['Who uses it', petsFromPhotos() ? `${people} (pets from your photos, tap Edit to change)`
      : state.householdQuick ? safetySelection().join(', ').replace(SAFETY_NONE, 'No kids under 10, no pets')
      : householdAnswered() ? people : dflt(people), 'household'],
    /* Mobility, pet types and the free-text note were all collected, all
       forwarded to the model, and none of them appeared here — on the one
       screen headed "Here's what we heard". Someone who had just told us they
       use a wheelchair got a summary that never mentioned it, so there was no
       way to tell whether the answer had registered. Only shown when answered,
       so the screen does not grow for households that skipped them. */
    ...(h.pets.types && h.pets.types.length
      ? [['Pets', h.pets.types.join(', '), 'household']] : []),
    ...(h.mobility && h.mobility.length
      ? [['Reach & mobility', h.mobility.join(', '), 'household']] : []),
    ...((h.notes || '').trim()
      ? [['Your note', h.notes.trim(), 'household']] : []),
    ...(HOME_CONSTRAINTS.some(([, pref]) => state.prefs && state.prefs.has(pref))
      ? [['Home limits', HOME_CONSTRAINTS.filter(([, p]) => state.prefs.has(p)).map(([l]) => l).join(', '), 'household']] : []),
    ["What's inside", state.cats.length ? state.cats.join(', ') : 'Nothing selected yet', 'contents'],
    ['What bugs you', state.goals.length ? state.goals.join(', ') : 'Nothing selected yet', 'goals'],
    /* "—" here and "Nothing selected yet" two rows up were the same state
       written two ways, on the screen headed "Here's what we heard". */
    ['Style', !state.styles.length ? 'Nothing selected yet'
      : stylesFromPhotos() ? `${state.styles.join(', ')} (from your photos)` : state.styles.join(', '), 'style'],
    ['Effort', state.effortTouched ? state.effort : dflt(state.effort), 'effort'],
    /* Untouched, the engine does NOT apply "Use what I have" (see
       recomputePrefs): it may include optional product ideas, and the report
       says so. This row used to name the preselected card as our default,
       which was the opposite of what the plan then did. */
    ['Products', state.shoppingTouched ? state.shoppingPref : dflt('A few optional product ideas'), 'shopping'],
  ];
  wrap.innerHTML = rows.map(([label, value, target]) => `
    <div class="wz-rev-row">
      <span class="wr-label">${escapeHtml(label)}</span>
      <span class="wr-value">${escapeHtml(String(value || '–'))}</span>
      <button type="button" class="wr-edit" data-goto="${target}">Edit</button>
    </div>`).join('');
  wrap.querySelectorAll('.wr-edit').forEach(btn => {
    /* Editing from Review used to drop you into the step and then walk you
       forward through every remaining one — eleven Continue presses to change
       a single word. Remember that the trip started at Review so Continue can
       bring you straight back. */
    btn.onclick = () => { state.returnToReview = true; window.go(btn.dataset.goto); };
  });
}

/* ---------- dispatcher ---------- */

const RENDERERS = {
  space: renderSpace,
  setup: renderSetup,
  measure: renderMeasure,
  /* The photo step had no renderer, so its tiles were only ever drawn when a
     file was added or removed. Changing the area clears the uploaded files, and
     the step went on showing the old thumbnails — the plan was built without
     photos the user could still see on screen. Re-draw on entry. */
  capture: renderPhotoTiles,
  household: renderHousehold,
  contents: renderContents,
  goals: renderGoals,
  style: renderStyle,
  effort: renderEffort,
  shopping: renderShopping,
  review: renderReviewSummary,
};

export function renderWizardScreen(id){
  const fn = RENDERERS[id];
  if(fn){
    // Previews from older builds were stored as guest drafts.
    if(!state.activeSpaceId && !state.shareView && planIsSample()){
      setArea('kitchen','pantry',{chosen:false});
    }
    dropNobodysHousehold(state);
    // Older drafts can have no measurements even as the UI shows defaults.
    if(!state.dims && state.setup) applySetupDims(state.setup);
    fn();
  }
}

export function buildWizard(){
  // ensure the design defaults have dims before any screen renders
  if(!state.dims) applySetupDims(state.setup);
  recomputePrefs();
  Object.values(RENDERERS).forEach(fn => fn());
}
