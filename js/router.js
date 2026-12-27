import { state, persistGuestDraft, clearGuestDraft, clearGuestMedia, resetPlanRecord, resetWizardAnswers, leaveSamplePreview } from './state.js';
import { track, arrivalRef } from './telemetry.js';
import { scrollToTop, closeSiteNav, toast } from './ui.js';
import { getSession } from './auth.js';
import { buildAll } from './screens/index.js';
import { loadResults, loadLoading, loadCustomize, cancelAnalysis } from './planScreens.js';
import { buildDashboard } from './screens/dashboard.js';
import { buildFeedback } from './screens/feedback.js';
import { closeSiteFeedback, siteFeedbackOpen } from './screens/siteFeedback.js';
import { setArea, renderWizardScreen, wizardContextString, stepNumFor, WIZARD_STEPS } from './screens/wizard.js';
import { closeAuth } from './screens/account.js';
import { roomFor } from './wizard-data.js';

/* ============================================================
   Flow / routing — the design-contract 11-step wizard:
   space → photos → setup → measurements → household →
   contents → goals → style → effort → shopping → review → plan
   ============================================================ */
export const FLOW = ['landing','space','capture','setup','measure','household','contents','goals','style','effort','shopping','review','loading','results','customize','save','feedback','done'];
// screens that show the sticky Back/Continue footer
export const FLOW_SCREENS = {
  space:{next:'capture',back:null,label:'Continue'},
  capture:{next:'setup',back:'space',label:'Continue'},
  setup:{next:'measure',back:'capture',label:'Continue'},
  measure:{next:'household',back:'setup',label:'Continue'},
  household:{next:'contents',back:'measure',label:'Continue'},
  contents:{next:'goals',back:'household',label:'Continue'},
  goals:{next:'style',back:'contents',label:'Continue'},
  style:{next:'effort',back:'goals',label:'Continue'},
  effort:{next:'shopping',back:'style',label:'Continue'},
  shopping:{next:'review',back:'effort',label:'Continue'},
  review:{next:'loading',back:'shopping',label:'Build my plan'}
};
// Screens that keep the marketing chrome (site nav, "Plan my space" CTA).
const SITE_SCREENS=new Set(['landing','products']);
let current='landing';
let navigationId=0;
export const currentNavigation=()=>navigationId;

export function getCurrentScreen(){
  return current;
}

/* go() writes the draft when a step is left, so a reload kept every answer
   except the ones given on the step still open: add a kid on Step 5, reload,
   and the planner came back on Step 5 saying "Your answers are still here"
   with Kids at 0 (QA retest, 2026-12-10). Write it again as the page goes.
   `visibilitychange` to hidden, not `beforeunload`, which mobile browsers do
   not fire reliably; `pagehide` covers the bfcache path. Wizard steps only:
   every other screen already saves through its own path, and a page closing
   on the landing page has nothing to add. Guarded for the Node suite. */
function persistOpenStep(){
  if(WIZARD_STEPS.includes(current)) persistGuestDraft();
}
if(typeof document!=='undefined' && typeof document.addEventListener==='function'){
  document.addEventListener('visibilitychange', ()=>{
    if(document.visibilityState==='hidden') persistOpenStep();
  });
  if(typeof addEventListener==='function') addEventListener('pagehide', persistOpenStep);
}

/* ============================================================
   Browser history

   There was none. Eleven steps of answers behind a Back button that left the
   site, on a phone, where Back is how people move — and the swipe gesture is
   the same action. Nothing was lost (the guest draft survives), but landing on
   a marketing page mid-wizard reads as having lost it, which is the same thing
   from the outside.

   Every screen change pushes an entry, so Back walks the flow in reverse. Two
   rules keep the stack honest:

   - A transient screen is REPLACED by whatever follows it, never pushed over.
     The loading screen exists for as long as an analysis takes and cannot be
     returned to; pushing it would put a dead screen behind the report, and
     Back from the report would re-enter a spinner that is not spinning.
   - popstate navigates without pushing, or every Back would append a new
     entry and the button would stop making progress.

   The URL carries the screen as a fragment so a mid-session reload is at least
   legible. Restoring a screen from the fragment is deliberately NOT done here:
   photos live in memory only and are gone after a reload, so a restored capture
   step would show an empty picker over answers that say otherwise. The reload
   path keeps its existing behaviour — the landing page, and a toast saying the
   answers are still there.
   ============================================================ */
const TRANSIENT=new Set(['loading']);
const canHistory=()=>typeof history!=='undefined' && typeof history.pushState==='function';
let popping=false;
/* Bumped by Start over. Entries stamped with an older generation describe
   answers that no longer exist, so returning to one would drop the user into a
   step that has been reset under them. History entries cannot be deleted, so
   they are marked dead instead. */
let generation=0;

/* The area step was folded into the space step on 2026-09-03. A history
   entry, a #area fragment or a resume path written before that still names
   it, and a screen id with no section behind it would throw on the first
   element lookup. Every id that reaches go() or the popstate handler goes
   through here first; the handler used to check for the section BEFORE go()
   could rename the id, so Back onto an old tab's `area` entry did nothing. */
const RENAMED_SCREENS={ area:'space' };
const resolveScreen=(id)=>RENAMED_SCREENS[id]||id;

// Keep the share link usable while reading the plan, but never carry it
// into a new wizard. A fragment alone would retain the previous query.
function urlFor(id){
  const url=new URL(location.href);
  if(!state.shareView || !['results','viewer3d'].includes(id)) url.searchParams.delete('share');
  return url.pathname+url.search+(id==='landing' ? '' : '#'+id);
}

function syncHistory(id, from, replace){
  if(!canHistory()) return;
  if(history.state && history.state.screen===id && history.state.gen===generation) return;
  const entry={ screen:id, gen:generation };
  if(state.samplePreview) entry.sampleSteps=state.stepDone || [];
  if(replace || TRANSIENT.has(from) || !history.state) history.replaceState(entry,'',urlFor(id));
  else history.pushState(entry,'',urlFor(id));
}

/* Called once at startup so the session's first entry names a screen. Without
   it the opening entry has null state, and the first Back would read as "no
   screen recorded" — indistinguishable from arriving from another site. */
export function initHistory(){
  if(!canHistory()) return;
  /* Stamped with the generation like every other entry. Unstamped, it failed
     the `gen === generation` test below forever — `undefined !== 0` — so Back
     onto the session's FIRST entry was read as an obsolete pre-restart one and
     answered with a pushed landing entry. Pressing Back again popped to the
     same unstamped entry and pushed another: the button stopped being able to
     leave the site at all. */
  history.replaceState({ screen:current, gen:generation },'',location.pathname+location.search);
  addEventListener('popstate',(e)=>{
    /* An open modal is what Back should dismiss — on a phone it is the only
       gesture people use for "get me out of this". Dismiss it and put the entry
       straight back, so the press spends itself on the modal instead of
       navigating the screen behind it. pushState does not re-fire popstate, so
       this cannot loop. */
    const modal=document.getElementById('auth-modal');
    const authOpen=modal && !modal.classList.contains('hide');
    const reminder=document.getElementById('reminder-modal');
    const reminderOpen=reminder && !reminder.classList.contains('hide');
    if(authOpen || reminderOpen || siteFeedbackOpen()){
      if(authOpen) closeAuth(); else if(reminderOpen) /** @type {any} */ (window).closeReminder(); else closeSiteFeedback();
      // The entry we just popped off carried the PREVIOUS screen's fragment, so
      // the URL has to be rebuilt from the screen actually on display.
      history.pushState({ screen:current, gen:generation },'', urlFor(current));
      return;
    }
    /* An entry with no screen on it is not ours. The report's contents list is
       six ordinary fragment links, and following one is a same-document
       navigation that fires popstate with null state — which this handler read
       as "no screen recorded" and answered with the landing page, so every
       table-of-contents link threw the finished plan away. Anything we did not
       stamp is a fragment jump: let the browser scroll and stay out of it. */
    if(!e.state || !e.state.screen) return;
    /* An entry from before Start over describes answers that were cleared.
       Rather than restore a step that no longer means anything, land on the
       landing page and CLAIM the entry — replace it in place, rather than
       pushing a new one over it. Pushing left the dead entry underneath, so
       the next Back popped straight back onto it and pushed again; the stack
       grew by one per press and Back could never reach whatever came before
       the app. Replacing means a second Back keeps going back, which is what
       this branch was always meant to do. */
    if(e.state.gen !== generation){
      popping=true;
      try{ go('landing'); } finally { popping=false; }
      history.replaceState({ screen:'landing', gen:generation },'', urlFor('landing'));
      return;
    }
    const id=resolveScreen(e.state.screen);
    // A renamed entry is claimed under its new name, so the address bar and a
    // later Forward say what is on screen. replaceState does not fire popstate.
    if(id!==e.state.screen || new URLSearchParams(location.search).has('share')
      || (e.state.sampleSteps && !state.samplePreview)){
      const entry={ ...e.state, screen:id };
      if(!state.samplePreview) delete entry.sampleSteps;
      history.replaceState(entry,'',urlFor(id));
    }
    if(id===current) return;
    // An entry for a screen this build does not have (an old tab, a hand-edited
    // fragment) is left to the browser rather than throwing on a null element.
    if(!document.getElementById('screen-'+id)) return;
    /* A screen that draws the plan, reached by Back after the plan was
       cleared (Edit answers, then a different space, then Back), showed the
       old plan's DOM with nothing behind it (audit 11-24). The plan is gone,
       so the entry is claimed for the wizard step the answers are on. */
    if(NEEDS_PLAN.has(id) && !state.ai){
      const to=state.space ? 'space' : 'landing';
      history.replaceState({ screen:to, gen:generation },'', urlFor(to));
      if(to===current) return;
      popping=true;
      try{ go(to); } finally { popping=false; }
      return;
    }
    popping=true;
    try{ go(id); } finally { popping=false; }
  });
}

/* The rail under the running head is the wizard's. It is empty before the
   wizard (the landing page, the product library, the dashboard), advances a
   step at a time through it, and stays full from Review on: the loading
   screen, the report, the screens past it and the 3D view all carry a plan
   the wizard has finished building. It used to switch formulas after Review,
   dividing the screen's index in FLOW by FLOW's length, so a rail that had
   just reached 100% at Review fell to 75% on the loading screen and climbed
   back to 81% on the report, as if building the plan had undone two steps. */
// The screens that render state.ai; without one they show a stale report.
const NEEDS_PLAN=new Set(['results','customize','save','viewer3d']);
const PLAN_SCREENS=new Set([...FLOW.slice(FLOW.indexOf('review')+1),'viewer3d']);
export function railPercent(id){
  const stepNum=stepNumFor(id);
  if(stepNum>0) return Math.round(stepNum/WIZARD_STEPS.length*100);
  return PLAN_SCREENS.has(id)?100:0;
}
export function setRail(){
  const rail=document.getElementById('rail');
  if(!rail) return;
  rail.style.width=railPercent(current)+'%';
}
export function go(id, opts={}){
  id=resolveScreen(id);
  const from=current;
  navigationId++;
  if(state.samplePreview && (SITE_SCREENS.has(id) || WIZARD_STEPS.includes(id) || id==='dashboard')){
    leaveSamplePreview();
    // Back can reach the previous report. Repaint it from the restored
    // record so the sample's DOM never stands in for a personal plan.
    const plan=state.ai;
    if(plan) loadResults().then(({ buildResults, checklistProgress })=>{
      if(state.ai===plan) buildResults(checklistProgress());
    });
  }
  /* Leaving the loading screen abandons the analysis, whichever way they left
     — Back, Start over, My spaces. The run is retired here rather than only
     where a new one begins, because those three exits start no new run and the
     abandoned one would otherwise still be current when its answer lands. */
  if(from==='loading' && id!=='loading') cancelAnalysis();
  if(current==='viewer3d' && id!=='viewer3d'){
    // free WebGL resources when leaving the 3D screen
    import('./screens/viewer3d.js').then(m=>m.disposeViewer3d());
  }
  // per-space screens re-render on entry so they always reflect the answers
  renderWizardScreen(id);
  // Every screen past the site pages ends at a plan: fetch its modules while
  // the visitor answers questions, not after they press Build.
  if(!SITE_SCREENS.has(id)) loadResults().catch(()=>{});
  // the Adjust options depend on the household answer, so they are built on
  // every entry; the module loads with the report (js/planScreens.js)
  /* Back or Forward onto the 3D screen. Its scene was disposed when it was
     left, and openViewer3d (the only way in) was never called again, so the
     screen came back frozen on its last frame with nothing listening. It calls
     go('viewer3d') itself; that lands on the current entry and pushes none. */
  if(id==='viewer3d' && popping && from!=='viewer3d') import('./screens/viewer3d.js').then(m=>m.openViewer3dResume());
  if(id==='customize') loadCustomize().then(m=>{ if(current==='customize') m.buildCustomize(); },
    ()=>toast('Could not load these options. Check your connection and try again.'));
  document.querySelectorAll('.screen').forEach(s=>s.classList.remove('active','entering'));
  const el=document.getElementById('screen-'+id);
  // the rise plays on a change of screen, never on the page's first paint
  el.classList.add('active');
  if(id!==from) el.classList.add('entering');
  current=id;
  // the appbar shows site navigation on the landing page and
  // workflow controls (Start over, My spaces) everywhere else
  document.body.dataset.screen=id;
  // Landing and the product library are site pages: they keep the marketing
  // nav and CTA in the appbar, where flow and report screens show workflow
  // controls instead.
  document.body.dataset.site=SITE_SCREENS.has(id)?'1':'';
  /* The room's label colour (css/app.css): the planner, the report and its
     screens wear the colour of the space being planned, the way the
     landing's gallery tags it. */
  document.body.dataset.room=roomFor(state.space).id;
  /* Every screen change, not only the ones that leave the site pages: the
     product library is itself a site page, and the menu that opened it stayed
     on screen over its heading. A menu is spent by the tap that uses it. */
  closeSiteNav();
  // wizard funnel / drop-off; ref is null without a tagged link, and the
  // sanitizer drops a null prop
  track('screen_viewed', { screen:id, ref:arrivalRef() });
  setRail();
  // step counter in appbar for wizard screens
  const stepEl=document.getElementById('appbar-step');
  const stepScreen=document.querySelector('#screen-'+id+' .step-num');
  if(stepEl){
    if(stepScreen){
      stepEl.textContent=stepScreen.textContent;
      stepEl.style.display='inline';
    } else {
      stepEl.style.display='none';
      // Also clear the text, so a stale "Step 11 of 11" never lingers.
      stepEl.textContent='';
    }
  }
  // footer
  const foot=document.getElementById('flow-foot');
  // Flow screens own the bottom of the viewport with their sticky nav, so the
  // marketing footer is suppressed there — otherwise it lands mid-page on short
  // steps and reads as a false end-of-page above the Back/Continue bar.
  document.body.dataset.flow=FLOW_SCREENS[id]?'1':'';
  if(FLOW_SCREENS[id]){
    foot.classList.remove('hide');
    const cfg=FLOW_SCREENS[id];
    document.getElementById('flow-back').style.visibility=cfg.back?'visible':'hidden';
    document.getElementById('flow-next').innerHTML=cfg.label
      +' <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';
    const ctx=document.getElementById('flow-ctx');
    if(ctx) ctx.textContent=wizardContextString(id);
    updateGate();
  }else{
    foot.classList.add('hide');
  }
  if(id==='dashboard') buildDashboard();
  // Rebuilt on entry, not once at startup: whether to ask at all depends on
  // whether the report's inline ask was already answered, which is decided
  // long after buildAll() runs.
  if(id==='feedback') buildFeedback();
  // The plan is finished at 'done'. For signed-out visitors this is where the
  // landing page's photo promise is enforced: photos were only ever held in
  // memory for the analysis, and they're dropped here.
  if(id==='done' && !getSession()) clearGuestMedia();
  /* Signed in too: their answers have no other home until a plan exists, and
     a reload mid-wizard lost them all (QA, 2026-12). */
  persistGuestDraft();
  if(!popping) syncHistory(id, from, opts.replace);
  if(id!=='landing'){
    const heading=el.querySelector('h1,h2');
    if(heading){ heading.tabIndex=-1; heading.focus({preventScroll:true}); }
  }
  scrollToTop();
}
/* The analysis loads with the report (js/planScreens.js), warmed from the
   first wizard step, so it is usually here already. Leaving the loading
   screen before it arrives abandons a run that never began, so it does not
   begin; a dropped connection goes back to Review (or the photos
   step, for a quick plan) rather than leaving a spinner running over nothing. */
function startAnalysis(from='review'){
  loadLoading().then(m=>{ if(current==='loading') m.runLoading(); }, ()=>{
    if(current!=='loading') return;
    toast('Could not start the analysis. Check your connection and try again.');
    go(from);
  });
}
/* "Build my plan now" on the photos step: what Review's button does, without
   the questions in between. Every answer skipped stays marked as ours. */
export function startQuickPlan(){
  state.capture='photos';
  state.returnToReview=false;
  go('loading');
  startAnalysis('capture');
}
export function goNext(){
  const cfg=FLOW_SCREENS[current];
  if(!cfg)return;
  if(current==='capture'){
    // capture mode follows what the user actually provided
    state.capture = state.uploadedFiles.length ? 'photos'
      : (state.uploadedVideo ? 'video' : 'demo');
  }
  if(current==='review'){ state.returnToReview=false; go('loading'); startAnalysis(); return; }
  // Came here from a Review "Edit" link? Go straight back rather than marching
  // the user through every remaining step to reach the button they came from.
  if(state.returnToReview){ state.returnToReview=false; go('review'); return; }
  go(cfg.next);
}
export function goBack(){
  const cfg=FLOW_SCREENS[current];
  if(cfg&&cfg.back) go(cfg.back);
}
export function updateGate(){
  /* Every step but the first preselects a valid default (design contract), so
     Continue is enabled whenever the minimal selection exists. The space step
     is the exception: state.space always holds the pantry placeholder, and
     letting that through meant the wizard's first question could be skipped
     and its answer then reported as the user's. */
  const btn=document.getElementById('flow-next');
  let ok=true;
  if(current==='space') ok=!!state.space && !!state.spaceTouched;
  if(current==='setup') ok=!!state.setup;
  btn.disabled=!ok;
}

/* `to` is where the fresh start lands. Start over goes home; "Start another
   space" means the planner, and sending it home made the tester start it a
   second time from the landing page. */
export function restart({ ask=true, to='landing' }={}){
  // The visitor is leaving a sample, not discarding the work behind it.
  // Let go() restore that work. Sign-out (ask:false) must still clear it.
  if(ask && state.samplePreview){
    go(to, { replace:true });
    state.returnToReview=false;
    return;
  }
  const hasProgress = current!=='landing' && (state.ai || state.uploadedFiles.length || WIZARD_STEPS.indexOf(current)>0);
  if(ask && hasProgress && !confirm('Start over? Your current answers will be cleared.')) return;
  /* Every wizard answer, from one list (js/state.js) — including the "did they
     actually say this?" flags, which belong to the answers they qualify.
     Without those, Start over left the two defaults pre-ticked and Review went
     back to calling them the user's: the whole bug, restored by the button
     meant to clear everything. This used to be a second hand-maintained copy
     of that list and had already drifted from it. */
  resetWizardAnswers(state);
  resetPlanRecord(state);
  // back to the design defaults: Kitchen → Pantry → Cabinet. Ours, not
  // chosen: Start over must not leave the first step already answered.
  setArea('kitchen','pantry',{ chosen:false });
  clearGuestDraft();
  const custom=document.getElementById('customize-result');
  if(custom) custom.classList.add('hide');
  buildAll();
  /* Every entry already on the stack points at a step whose answers have just
     been wiped. They cannot be removed, so the generation moves on and they
     stop resolving to a screen; the current entry is replaced rather than
     pushed so Start over does not also grow the stack. */
  generation++;
  go(to, { replace:true });
}
