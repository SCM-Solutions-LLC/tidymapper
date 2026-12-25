import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeRoute } from '../js/startup.js';
import { startPlanInstance } from '../js/state.js';

function deferred(){
  let resolve;
  const promise=new Promise((res)=>{ resolve=res; });
  return { promise, resolve };
}

function harness(overrides={}){
  const calls=[];
  let screen='landing';
  return {
    calls,
    setScreen(value){ screen=value; },
    deps:{
      setupAccount:async()=>{},
      getSession:()=>null,
      currentScreen:()=>screen,
      search:'',
      fetchSpace:async()=>({ data:{} }),
      applyLoadedSpace:(loaded)=>loaded.data,
      restoreGuestDraft:()=>null,
      buildResults:()=>calls.push('buildResults'),
      applySavedProgress:(steps)=>calls.push(['progress',steps]),
      getStepDone:()=>[],
      go:(route)=>calls.push(['go',route]),
      toast:(message)=>calls.push(['toast',message]),
      ...overrides,
    },
  };
}

test('does not overwrite navigation while account setup is pending', async()=>{
  const gate=deferred();
  const h=harness({ setupAccount:()=>gate.promise });
  const initializing=initializeRoute(h.deps);

  h.setScreen('viewer3d');
  gate.resolve();

  assert.deepEqual(await initializing, { status:'skipped-navigation' });
  assert.deepEqual(h.calls, []);
});

test('restores a ready guest draft when startup remains on landing', async()=>{
  const h=harness({
    restoreGuestDraft:()=>({ planReady:true }),
    getStepDone:()=>[true,false,true],
  });

  assert.deepEqual(await initializeRoute(h.deps), { status:'restored-draft' });
  assert.deepEqual(h.calls, [
    'buildResults',
    ['progress',[true,false,true]],
    ['go','results'],
    ['toast','Welcome back. We restored your last plan.'],
  ]);
});

test('restores a signed-in deep link when startup remains on landing', async()=>{
  const loaded={ data:{ progress:{ stepsDone:[true,false] } } };
  const h=harness({
    getSession:()=>({ access_token:'test' }),
    search:'?space=space-123',
    fetchSpace:async(id)=>{
      h.calls.push(['fetch',id]);
      return loaded;
    },
    applyLoadedSpace:(value)=>{
      h.calls.push(['apply',value]);
      return value.data;
    },
  });

  assert.deepEqual(await initializeRoute(h.deps), { status:'restored-space' });
  assert.deepEqual(h.calls, [
    ['fetch','space-123'],
    ['apply',loaded],
    'buildResults',
    ['progress',[true,false]],
    ['go','results'],
  ]);
});

/* The share path had the saved-space path's guard on NAVIGATION but not on
   STATE: loadSharedPlan applied the payload itself, and applySharedSpace()
   begins by wiping every wizard answer. Someone who opened a share link and
   started their own plan while it was still in flight kept their screen and
   lost their answers. The fetch and the apply are separate deps now, and only
   the fetch may run before the route check. */
test('restores a shared plan when startup remains on landing', async()=>{
  const payload={ name:'someone else’s pantry' };
  const h=harness({
    search:'?share=abc-123',
    loadSharedPlan:async(id)=>{ h.calls.push(['fetchShared',id]); return payload; },
    applySharedPlan:(value)=>h.calls.push(['applyShared',value]),
  });

  assert.deepEqual(await initializeRoute(h.deps), { status:'shared-view' });
  assert.deepEqual(h.calls, [
    ['fetchShared','abc-123'],
    ['applyShared',payload],
    'buildResults',
    ['go','results'],
    ['toast','You’re viewing a shared plan. It is read-only.'],
  ]);
});

test('does not apply a shared plan after navigation changes', async()=>{
  const gate=deferred();
  const h=harness({
    search:'?share=abc-123',
    loadSharedPlan:()=>gate.promise,
    applySharedPlan:()=>h.calls.push('applyShared'),
  });
  const initializing=initializeRoute(h.deps);

  // The visitor started answering the wizard while the share fetch was open.
  h.setScreen('goals');
  gate.resolve({ name:'someone else’s pantry' });

  assert.deepEqual(await initializing, { status:'skipped-navigation' });
  assert.deepEqual(h.calls, [], 'the shared payload must not touch state once they have moved on');
});

test('a failed share fetch says so and falls through', async()=>{
  const h=harness({
    search:'?share=abc-123',
    loadSharedPlan:async()=>{ const e=new Error('gone'); e.code='http_404'; throw e; },
    applySharedPlan:()=>h.calls.push('applyShared'),
  });

  assert.deepEqual(await initializeRoute(h.deps), { status:'unchanged' });
  assert.deepEqual(h.calls, [['toast','That share link is no longer active.']]);
});

test('does not apply a fetched space after navigation changes', async()=>{
  const gate=deferred();
  const h=harness({
    getSession:()=>({ access_token:'test' }),
    search:'?space=space-123',
    fetchSpace:()=>gate.promise,
    applyLoadedSpace:()=>h.calls.push('apply'),
  });
  const initializing=initializeRoute(h.deps);

  h.setScreen('viewer3d');
  gate.resolve({ data:{ id:'space-123' } });

  assert.deepEqual(await initializing, { status:'skipped-navigation' });
  assert.deepEqual(h.calls, []);
});

/* Navigation is not the only way a restore stops being wanted. Start over
   clears every answer and lands the user back on the LANDING page, which is
   exactly the screen the guard was looking for — so a deep link still in
   flight passed the check and dropped a saved plan on top of answers that had
   just been deliberately cleared. The plan instance is what tells those two
   landing pages apart. */
test('does not apply a fetched space after the user has started a different plan', async()=>{
  const gate=deferred();
  const h=harness({
    getSession:()=>({ access_token:'test' }),
    search:'?space=space-123',
    fetchSpace:()=>gate.promise,
    applyLoadedSpace:()=>h.calls.push('apply'),
  });
  const initializing=initializeRoute(h.deps);

  // Still on landing — but not on the same plan.
  startPlanInstance();
  gate.resolve({ data:{ id:'space-123' } });

  assert.deepEqual(await initializing, { status:'skipped-navigation' });
  assert.deepEqual(h.calls, []);
});

test('does not apply a shared plan after the user has started a different plan', async()=>{
  const gate=deferred();
  const h=harness({
    search:'?share=abc-123',
    loadSharedPlan:()=>gate.promise,
    applySharedPlan:()=>h.calls.push('applyShared'),
  });
  const initializing=initializeRoute(h.deps);

  startPlanInstance();
  gate.resolve({ name:'someone else’s pantry' });

  assert.deepEqual(await initializing, { status:'skipped-navigation' });
  assert.deepEqual(h.calls, [], 'the shared payload must not wipe the plan they started');
});

/* A reload part-way through the wizard keeps the answers and loses the photos
   (File objects live in memory only). The toast said "your answers are still
   here", which a reader took to cover the photos too, and the photo step had
   emptied without a word. The draft now says whether there were photos, and
   the toast says which half came back. */
test('a mid-wizard reload that lost photos says so', async()=>{
  const h=harness({ restoreGuestDraft:()=>({ restored:true, planReady:false, lostMedia:true }) });
  assert.deepEqual(await initializeRoute(h.deps), { status:'restored-answers' });
  const [[kind, message]]=h.calls;
  assert.equal(kind, 'toast');
  assert.match(message, /photos you added were not kept/, 'the toast hides the photo loss');
  assert.match(message, /answers are still here/, 'the toast lost the half that did come back');
});

test('a mid-wizard reload with no photos to lose says only that the answers are here', async()=>{
  const h=harness({ restoreGuestDraft:()=>({ restored:true, planReady:false, lostMedia:false }) });
  assert.deepEqual(await initializeRoute(h.deps), { status:'restored-answers' });
  assert.deepEqual(h.calls, [['toast','Your answers are still here. Pick up where you left off.']]);
});

/* ---------- the report loads on first use ----------
   js/planScreens.js: the report is no longer part of the boot, so startup
   waits for it, and that wait is one more await the restore can be raced
   across. The share payload is applied only after it, and a draft that is
   restored but cannot be shown stays on disk. */

test('does not apply a shared plan when the visitor moves on while the report loads', async()=>{
  const gate=deferred();
  const h=harness({
    search:'?share=abc-123',
    loadSharedPlan:async()=>({ name:'someone else’s pantry' }),
    applySharedPlan:()=>h.calls.push('applyShared'),
    prepareResults:()=>gate.promise,
  });
  const initializing=initializeRoute(h.deps);
  await new Promise((resolve)=>setImmediate(resolve));

  h.setScreen('goals');
  gate.resolve();

  assert.deepEqual(await initializing, { status:'skipped-navigation' });
  assert.deepEqual(h.calls, [], 'the shared payload was applied across the report load');
});

test('a draft whose report cannot load is kept, and the visitor is told', async()=>{
  const h=harness({
    restoreGuestDraft:()=>({ restored:true, planReady:true }),
    prepareResults:async()=>{ throw new Error('Failed to fetch dynamically imported module'); },
  });

  // Resolves rather than rejects: main.js clears a draft whose restore throws.
  assert.deepEqual(await initializeRoute(h.deps), { status:'results-unavailable' });
  assert.deepEqual(h.calls, [['toast','We could not reopen your last plan just now. Reload the page to try again.']]);
});

test('a restored draft does not open the report once the visitor has moved on', async()=>{
  const gate=deferred();
  const h=harness({
    restoreGuestDraft:()=>({ restored:true, planReady:true }),
    prepareResults:()=>gate.promise,
  });
  const initializing=initializeRoute(h.deps);
  await new Promise((resolve)=>setImmediate(resolve));

  h.setScreen('space');
  gate.resolve();

  assert.deepEqual(await initializing, { status:'skipped-navigation' });
  assert.deepEqual(h.calls, []);
});

/* ---------- reloads keep your place (QA, 2026-12) ----------
   A reload mid-wizard landed on the homepage, and a signed-in reload kept
   nothing at all: the draft was guest-only and the address never named the
   saved space. */

test('a mid-wizard reload goes back to the step the address names', async()=>{
  const h=harness({
    hash:'#goals', resumeSteps:['space','goals','review'],
    restoreGuestDraft:()=>({ restored:true, planReady:false, lostMedia:false }),
  });
  assert.deepEqual(await initializeRoute(h.deps), { status:'resumed-step' });
  assert.deepEqual(h.calls, [['go','goals'], ['toast','Your answers are still here.']]);
});

test('a reload on an address that is not a wizard step stays put', async()=>{
  const h=harness({
    hash:'#res-steps', resumeSteps:['space','goals','review'],
    restoreGuestDraft:()=>({ restored:true, planReady:false, lostMedia:false }),
  });
  assert.deepEqual(await initializeRoute(h.deps), { status:'restored-answers' });
  assert.deepEqual(h.calls, [['toast','Your answers are still here. Pick up where you left off.']]);
});

test('a signed-in reload reopens the saved space the draft names', async()=>{
  const loaded={ data:{ progress:{ stepsDone:[true] } } };
  const h=harness({
    getSession:()=>({ access_token:'test' }),
    restoreGuestDraft:()=>({ restored:true, planReady:true, spaceId:'space-9' }),
    fetchSpace:async(id)=>{ h.calls.push(['fetch',id]); return loaded; },
    saveRestoredPlan:()=>h.calls.push('save'),
  });
  assert.deepEqual(await initializeRoute(h.deps), { status:'restored-space' });
  assert.deepEqual(h.calls, [['fetch','space-9'], 'buildResults', ['progress',[true]], ['go','results']]);
});

test('a signed-in reload whose saved space is gone keeps the answers, not the plan', async()=>{
  const h=harness({
    getSession:()=>({ access_token:'test' }),
    restoreGuestDraft:()=>({ restored:true, planReady:true, spaceId:'deleted' }),
    fetchSpace:async()=>{ throw new Error('not found'); },
    dropRestoredPlan:()=>h.calls.push('drop'),
    saveRestoredPlan:()=>h.calls.push('save'),
  });
  assert.deepEqual(await initializeRoute(h.deps), { status:'space-unavailable' });
  assert.equal(h.calls[0], 'drop');
  assert.ok(!h.calls.includes('save'), 'a deleted space must not be saved back');
  assert.ok(!h.calls.some(c=>Array.isArray(c) && c[0]==='go'));
});

test('a signed-in reload of a plan that was never saved restores and saves it', async()=>{
  const h=harness({
    getSession:()=>({ access_token:'test' }),
    restoreGuestDraft:()=>({ restored:true, planReady:true, spaceId:null }),
    saveRestoredPlan:()=>h.calls.push('save'),
  });
  assert.deepEqual(await initializeRoute(h.deps), { status:'restored-draft' });
  assert.deepEqual(h.calls.slice(0,4), ['buildResults', ['progress',[]], ['go','results'], 'save']);
});

test('a signed-in reload mid-wizard goes back to the step too', async()=>{
  const h=harness({
    getSession:()=>({ access_token:'test' }),
    hash:'#measure', resumeSteps:['space','measure'],
    restoreGuestDraft:()=>({ restored:true, planReady:false, lostMedia:false }),
  });
  assert.deepEqual(await initializeRoute(h.deps), { status:'resumed-step' });
  assert.deepEqual(h.calls[0], ['go','measure']);
});

/* The organizing guides link to /?plan=<space>. A first visit opens the
   planner on that space; anything the visitor already has wins over it. */
test('a ?plan= link starts the planner on that space when nothing is restored', async()=>{
  const started=[];
  const h=harness({
    search:'?plan=closet&ref=guide-closet',
    startPlan:(id)=>{ started.push(id); return true; },
  });
  assert.deepEqual(await initializeRoute(h.deps), { status:'started-plan' });
  assert.deepEqual(started, ['closet']);
});

test('a ?plan= link the planner does not know leaves the landing page alone', async()=>{
  const h=harness({ search:'?plan=attic', startPlan:()=>false });
  assert.deepEqual(await initializeRoute(h.deps), { status:'unchanged' });
});

test('a ?plan= link never replaces a draft with answers in it', async()=>{
  const started=[];
  const h=harness({
    search:'?plan=closet',
    restoreGuestDraft:()=>({ restored:true }),
    startPlan:(id)=>{ started.push(id); return true; },
  });
  assert.deepEqual(await initializeRoute(h.deps), { status:'restored-answers' });
  assert.deepEqual(started, []);
});

/* "Plan my pantry" opened last month's closet and said nothing (Saawan's phone
   review, 12-24). What the visitor has still wins, once they have been asked. */
for(const [choice, draft, status, startedSpaces] of [
  ['start', { planReady:true }, 'started-plan', ['pantry']],
  ['keep', { planReady:true }, 'restored-draft', []],
  ['start', { restored:true }, 'started-plan', ['pantry']],
  ['same', { restored:true }, 'resumed-step', []],
]){
  test(`a ?plan= link over ${draft.planReady?'a plan':'answers'}: ${choice}`, async()=>{
    const started=[], asked=[];
    const h=harness({
      search:'?plan=pantry&ref=guide-pantry',
      restoreGuestDraft:()=>draft,
      planLinkChoice:(space, res)=>{ asked.push([space, res]); return choice; },
      startPlan:(id)=>{ started.push(id); return true; },
    });
    assert.deepEqual(await initializeRoute(h.deps), { status });
    assert.deepEqual(asked, [['pantry', draft]]);
    assert.deepEqual(started, startedSpaces);
  });
}
