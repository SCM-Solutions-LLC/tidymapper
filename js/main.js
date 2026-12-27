/* ============================================================
   TidyMapper — entry point
   ============================================================ */
import { toast, setAppbarHeightVar, toggleSiteNav, closeSiteNav } from './ui.js';
import { state, restoreGuestDraft, applySharedSpace, resetPlanRecord, persistGuestDraft, getUnits } from './state.js';
import { fetchSharedSpace } from './api.js';
import { normalizeAi, mergeRepeats } from './plan.js';
import { track, telemetryStatus } from './telemetry.js';
import { setRail, go, goNext, goBack, restart, getCurrentScreen, initHistory } from './router.js';
import { getSession } from './auth.js';
import { fetchSpace, applyLoadedSpace, saveAfterSignIn } from './db.js';
import { WIZARD_STEPS, setArea } from './screens/wizard.js';
import { ROOMS, AREAS, areaFor } from './wizard-data.js';
import { answeredAnything } from './planProvenance.js';
import { buildAll } from './screens/index.js';
import { runDemo, requestInvite, initLanding, navHome } from './screens/landing.js';
import { handleFiles } from './screens/capture.js';
import { submitFeedback, sendRate } from './screens/feedback.js';
import { openSiteFeedback, closeSiteFeedback, sendSiteFeedback, openFromLink } from './screens/siteFeedback.js';
import { loadResults, planScreenGlobals } from './planScreens.js';
import { setupAccount, openAuth, registerAuthIntent, closeAuth, changeAuthEmail, sendAuthCode, verifyAuthCode } from './screens/account.js';
import { dashSignOut } from './screens/dashboard.js';
import { initializeRoute } from './startup.js';

/* screens/products.js and screens/viewer3d.js (three.js-backed, the single
   biggest chunk in the app) are dynamic-imported on first use, same pattern
   router.js already uses to dispose the 3D view on exit. The report, Adjust
   and the export load the same way through js/planScreens.js, which every
   module that used to import them statically now goes through: deferring
   them here alone would have bought nothing while landing.js, router.js and
   buildAll() still pulled them in. */
async function openViewer3d(...args){
  const m = await import('./screens/viewer3d.js');
  return m.openViewer3d(...args);
}
async function openPlanView(...args){
  const m = await import('./screens/viewer3d.js');
  return m.openPlanView(...args);
}
async function saveArrangement(...args){
  const m = await import('./screens/viewer3d.js');
  return m.saveArrangement(...args);
}
async function resetArrangement(...args){
  const m = await import('./screens/viewer3d.js');
  return m.resetArrangement(...args);
}
async function openProducts(...args){
  const m = await import('./screens/products.js');
  return m.openProducts(...args);
}

/* Expose every function referenced by inline on* handlers
   (in index.html and in injected template strings) */
Object.assign(window, {
  go, goBack, goNext, restart,
  toast, toggleSiteNav,
  runDemo, requestInvite, submitFeedback, sendRate,
  openSiteFeedback, closeSiteFeedback, sendSiteFeedback, navHome, openProducts,
  handleFiles,
  // The report's, Adjust's and the export's handlers: stand-ins until their
  // module loads (js/planScreens.js).
  ...planScreenGlobals(),
  openAuth, closeAuth, changeAuthEmail, sendAuthCode, verifyAuthCode, dashSignOut,
  openViewer3d, openPlanView, saveArrangement, resetArrangement,
  // Answers "is telemetry actually running?" from the console. See
  // telemetryStatus() for why this exists.
  telemetryStatus,
});

/* Before the first render: units are a display choice, and reading them after
   the wizard has drawn itself would show feet for a moment to someone who
   chose centimetres last visit. Its own read is guarded internally, so blocked
   site data falls back to imperial rather than failing the boot. */
state.units = getUnits();

buildAll();
initLanding();
// Read before initHistory rewrites the address: on a reload it names the step
// the visitor was on, which startup returns them to.
const bootHash = location.hash;
// A preview may resume on reload only when no personal draft or link won.
const sampleSteps = history.state?.sampleSteps;
// Before any restore below can navigate, so the session's first history entry
// names the landing page rather than carrying null state.
initHistory();
setRail();
setAppbarHeightVar();
addEventListener('resize', () => { setAppbarHeightVar(); });
// The desktop navigation has no overlay. Release the menu's focus and scroll
// locks when the toggle disappears, including on tablet rotation.
matchMedia('(max-width: 859px)').addEventListener('change', e=>{
  if(!e.matches) closeSiteNav();
});

// TidyMapper now runs analysis server-side; scrub any bring-your-own-key
// remnants from the prototype era.
/* Guarded: reading localStorage THROWS, rather than returning null, when site
   data is blocked — third-party-cookie blocking, Safari's Lockdown mode, an
   incognito profile with storage off. An unguarded read here ran before the
   startup routing below and took the whole module down with it, so a share
   link showed the marketing page and never made its request. */
try{
  if(localStorage.getItem('tidymap_key')){
    localStorage.removeItem('tidymap_key');
    localStorage.removeItem('tidymap_model');
    setTimeout(()=>toast('TidyMapper now runs its own AI. Your saved API key was removed from this browser.'), 800);
  }
}catch(e){ /* no storage available; nothing to clean up */ }

/* Every inline handler now has its global and every screen is built, so the
   head guard in index.html can stop holding clicks and replay the one it
   kept. Here, not after initializeRoute: that waits on account setup, and a
   replayed click that lands before the restore is exactly the "visitor chose
   a route first" case initializeRoute already yields to. */
const releaseClicks = /** @type {any} */ (window).__tmReleaseClicks;
if(typeof releaseClicks === 'function') releaseClicks();

// Session restore + deep links, then guest-draft recovery as the fallback.
// Route restoration is guarded so delayed account setup cannot interrupt a
// person who has already opened the wizard, results, or 3D viewer. The report
// loads on first use (js/planScreens.js); startup waits for it before it
// applies anything, so a restore is still all or nothing.
/* A guide's link is spent once it is followed. Left in the address, a reload
   after moving on to another space would ask about it all over again. */
function dropPlanParam(){
  const url=new URL(location.href);
  if(!url.searchParams.has('plan')) return;
  url.searchParams.delete('plan');
  history.replaceState(history.state,'',url.pathname+url.search+url.hash);
}
/** @type {any} */
let resultsScreen=null;
initializeRoute({
  setupAccount,
  getSession,
  currentScreen:getCurrentScreen,
  search:location.search,
  fetchSpace,
  applyLoadedSpace,
  /* A saved arrangement finds its things by their place in the row
     (itemIdFor), so a plan that has one keeps the lists it was made from. */
  restoreGuestDraft: ()=>{
    const res = restoreGuestDraft();
    if(!state.arrangement) mergeRepeats(state.ai);
    return res;
  },
  prepareResults:async()=>{ resultsScreen=await loadResults(); },
  buildResults:()=>resultsScreen.buildResults(),
  applySavedProgress:(steps)=>resultsScreen.applySavedProgress(steps),
  getStepDone:()=>state.stepDone,
  go,
  toast,
  // A reload mid-wizard goes back to the step the address names.
  hash:bootHash,
  resumeSteps:WIZARD_STEPS,
  // The address still names the space, so a reload with a session opens it.
  askToSignIn:()=>{
    registerAuthIntent('open-space', ()=>location.reload());
    toast('Sign in to open your saved plan.');
    openAuth('open-space');
  },
  dropRestoredPlan:()=>{ resetPlanRecord(state); persistGuestDraft(); },
  saveRestoredPlan:()=>{ saveAfterSignIn(); },
  planLinkChoice:(spaceId, restored)=>{
    const area=Object.values(AREAS).flat().find(a=>a.id===spaceId);
    if(!area) return 'keep';
    dropPlanParam();
    /* Nothing of theirs to lose: the sample, a wizard nobody answered in, or
       another space that is safe in My spaces. */
    if(!answeredAnything()) return 'start';
    if(state.space===spaceId) return 'same';
    if(restored.spaceId) return 'start';
    const old=areaFor(state.space).short;
    return confirm(`You already have ${restored.planReady?'a plan':'answers'} for your ${old} on this device.\n\nStart your ${area.short} plan instead? That clears the ${old} one.\n\nOK starts the ${area.short}. Cancel keeps the ${old}.`)
      ? 'start' : 'keep';
  },
  // A guide's "Plan my pantry" link: pick the space, open the next step.
  startPlan:(spaceId)=>{
    const room=ROOMS.find(r=>(AREAS[r.id]||[]).some(a=>a.id===spaceId));
    if(!room) return false;
    dropPlanParam();
    setArea(room.id, spaceId);
    go('capture');
    return true;
  },
  /* Read-only share links, in two halves on purpose: the fetch must leave
     state alone so startup can check whether the visitor navigated away
     before any of it is applied (js/startup.js). */
  loadSharedPlan: async (shareId)=>{
    const { space } = await fetchSharedSpace(shareId);
    return space;
  },
  // Apply the sanitized payload as a share view (blocks draft writes) and
  // normalize the plan for rendering.
  applySharedPlan: (space)=>{
    applySharedSpace(space);
    state.ai = mergeRepeats(normalizeAi(space.plan));
    state.planMeta = space.planMeta || null;
    track('shared_plan_viewed', {});
  },
}).then((route)=>{
  if(route.status==='unchanged' && Array.isArray(sampleSteps) && getCurrentScreen()==='landing'){
    return runDemo(undefined, sampleSteps);
  }
}).catch((e)=>{
  /* A stored draft the renderer chokes on used to fail silently here and stay
     on disk, so every later visit repeated it: the visitor landed on the
     marketing page with no explanation, forever. Drop the unreadable PLAN and
     keep the answers, which are what took effort to give. */
  console.error('startup restore failed', e);
  try{
    resetPlanRecord(state);
    persistGuestDraft();
    toast('We could not reopen your last plan, so we cleared it. Your answers are still here.');
  }catch(_){ /* storage unavailable; the message is the most we can do */ }
})
  // After the restore, so a screen it opens cannot take focus from the dialog.
  .then(openFromLink)
  .then(async ()=>{
    const url=new URL(location.href);
    const token=url.searchParams.get('reminder-off');
    if(!token) return;
    // Dropped once used: it is a key, and a reload would ask again.
    url.searchParams.delete('reminder-off');
    history.replaceState(history.state,'',url.pathname+url.search+url.hash);
    (await import('./screens/reminderOff.js')).openReminderOff(token);
  });
