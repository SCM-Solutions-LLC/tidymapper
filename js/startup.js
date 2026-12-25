import { currentPlanInstance, planInstanceIsCurrent } from './state.js';

/* Route restoration runs after account setup, which may take long enough for
   someone to start using the app. Never let delayed initialization replace a
   route they already chose.

   "Still on the landing page" is the navigation half of that question. The
   plan half is the plan instance (js/state.js): a visitor can start over, or
   the restore itself can be raced by another plan being opened, without the
   screen changing. Both are checked before anything is applied, and for the
   same reason — a restore is one more asynchronous writer that must not land
   on a plan it does not own.

   `prepareResults` loads the report, which is no longer part of the boot
   (js/planScreens.js). It is one more await, so it comes before anything is
   applied and the route is checked after it, like the fetches. */
export async function initializeRoute({
  setupAccount,
  getSession,
  currentScreen,
  search,
  fetchSpace,
  applyLoadedSpace,
  restoreGuestDraft,
  prepareResults=async()=>{},
  buildResults,
  applySavedProgress,
  getStepDone,
  go,
  toast,
  loadSharedPlan,
  applySharedPlan,
  hash='',
  resumeSteps=[],
  dropRestoredPlan=()=>{},
  saveRestoredPlan=()=>{},
  startPlan=(/** @type {string} */ _spaceId)=>false,
  // 'same' space, 'start' the linked one, or 'keep' what was restored.
  planLinkChoice=(/** @type {string} */ _spaceId, /** @type {any} */ _restored)=>'keep',
  askToSignIn=()=>{},
}){
  const instance=currentPlanInstance();
  const owned=()=>currentScreen()==='landing' && planInstanceIsCurrent(instance);
  await setupAccount();
  if(!owned()) return { status:'skipped-navigation' };

  const params=new URLSearchParams(search);

  // Read-only share links work for anyone — no session required, and the
  // visitor's own guest draft is left untouched (shareView blocks the writer).
  const shareId=params.get('share');
  if(shareId && loadSharedPlan){
    try{
      /* Fetch, THEN check the route, THEN apply — the same order the saved
         space path below uses, and for the same reason. loadSharedPlan used to
         apply the payload itself, and applySharedSpace() begins by wiping every
         wizard answer: someone who opened a share link and started their own
         plan while it was in flight had their answers replaced when it landed.
         The navigation was correctly skipped; the damage was already done.
         loadSharedPlan must not touch state — applySharedPlan does that. */
      const [payload]=await Promise.all([loadSharedPlan(shareId), prepareResults()]);
      if(!owned()) return { status:'skipped-navigation' };
      if(applySharedPlan) applySharedPlan(payload);
      buildResults();
      go('results');
      toast('You’re viewing a shared plan. It is read-only.');
      return { status:'shared-view' };
    }catch(e){
      toast((e && (e.code==='http_404'||e.code==='not_found'))
        ? 'That share link is no longer active.'
        : 'Could not open that shared plan.');
    }
  }

  /* A reload used to keep a signed-in visitor nowhere: the draft below was
     written for guests only and the address never named the saved space, so
     the plan, its progress and any half-finished answers were all gone
     (QA, 2026-12). The draft is now written for everyone and records the
     saved space it belongs to; the space row, not the draft's copy of the
     plan, is what reopens. A ?space= link still wins over the draft. */
  const signedIn=!!getSession();
  let spaceId=params.get('space');
  let res=null;
  let fromDraft=false;
  if(signedIn && !spaceId){
    res=restoreGuestDraft();
    if(res && res.spaceId){ spaceId=res.spaceId; fromDraft=true; }
  }
  /* A saved plan's link (every reminder email carries one) opened where nobody
     is signed in. It used to be ignored in silence, which reads as the plan
     being gone. */
  if(spaceId && !signedIn){
    askToSignIn();
    return { status:'needs-sign-in' };
  }
  /* ?plan=<space> is how the organizing guides (pantry-organization.html and
     the rest) hand a reader straight to the planner with that space picked,
     instead of the homepage and one more choice. A share link and a ?space=
     link still win over it. A plan or answers for another space do not win in
     silence: "Plan my pantry" used to open last month's closet, so the reader
     is asked, unless that plan is safe in My spaces already. */
  const planFor=params.get('plan');
  if(planFor && !params.get('space')){
    if(!signedIn) res=restoreGuestDraft();
    const choice=res && (res.planReady||res.restored) ? planLinkChoice(planFor, res) : 'keep';
    if(choice==='start' && startPlan(planFor)) return { status:'started-plan' };
    if(choice==='same' && !res.planReady && !res.spaceId){
      go('capture');
      toast('Your answers are still here. Pick up where you left off.');
      return { status:'resumed-step' };
    }
  }
  if(spaceId && signedIn){
    try{
      const [loaded]=await Promise.all([fetchSpace(spaceId), prepareResults()]);
      if(!owned()) return { status:'skipped-navigation' };
      const data=applyLoadedSpace(loaded);
      buildResults();
      applySavedProgress((data.progress&&data.progress.stepsDone)||[]);
      go('results');
      return { status:'restored-space' };
    }catch(e){
      if(!fromDraft){ toast(e.message); }
      else {
        /* The space the draft names is gone (deleted on another device) or
           unreachable. Its answers stay; its plan does not, or the next save
           would bring back a space the visitor deleted. */
        if(!owned()) return { status:'skipped-navigation' };
        dropRestoredPlan();
        toast('We could not reopen your last plan. Your saved spaces are under “My spaces”.');
        return { status:'space-unavailable' };
      }
    }
  }

  if(!owned()) return { status:'skipped-navigation' };
  if(!signedIn && !res) res=restoreGuestDraft();
  if(res && res.planReady){
    const savedSteps=[...(getStepDone()||[])];
    /* The draft is applied already (restoring it is how we learn there is
       a plan), so a visitor who moves on while the report loads keeps their
       answers and stays where they went. A report that cannot load leaves
       the draft on disk: main.js clears a draft that fails to restore, and
       a dropped connection is not a broken plan. */
    try{
      await prepareResults();
    }catch(_){
      if(!owned()) return { status:'skipped-navigation' };
      toast('We could not reopen your last plan just now. Reload the page to try again.');
      return { status:'results-unavailable' };
    }
    if(!owned()) return { status:'skipped-navigation' };
    buildResults();
    applySavedProgress(savedSteps);
    go('results');
    // Signed in with no saved space behind it: the reload beat the first
    // autosave, or it failed. Save it now, or every later edit goes nowhere.
    if(signedIn) saveRestoredPlan();
    toast('Welcome back. We restored your last plan.');
    return { status:'restored-draft' };
  }
  if(res && res.restored){
    /* A reload part-way through the wizard used to land on the landing page
       with every answer kept, which reads as having lost the session: people
       started again on top of answers that were never gone. The address names
       the step they were on, so that is where they go back to. */
    const step=String(hash||'').replace(/^#/,'');
    const resumed=resumeSteps.includes(step);
    if(resumed) go(step);
    /* The photos never survive a reload (they live in memory only), and the
       old line let "still here" cover them. Say which half came back. */
    toast(res.lostMedia
      ? 'Your answers are still here, but the photos you added were not kept. Add them again on the photo step.'
      : (resumed ? 'Your answers are still here.' : 'Your answers are still here. Pick up where you left off.'));
    return { status: resumed ? 'resumed-step' : 'restored-answers' };
  }
  // Nothing restored: the guide's space, unless the planner does not know it.
  if(planFor && startPlan(planFor)) return { status:'started-plan' };
  return { status:'unchanged' };
}
