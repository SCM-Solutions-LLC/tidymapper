import { LOAD_LABELS_PHOTOS, LOAD_LABELS_VIDEO, LOAD_LABELS_COMMON, LOAD_LABELS_NO_MEDIA } from '../data.js';
import { ICON } from '../icons.js';
import { state, currentPlanInstance, planInstanceIsCurrent } from '../state.js';
import { escapeHtml } from '../ui.js';
import { backendConfigured } from '../config.js';
import { analyzeSpace } from '../api.js';
import { fileToScaledB64, extractVideoFrames, formatTime, MAX_PHOTOS } from '../media.js';
import { normalizeAi, buildAnalysisContext, analysisContextForPhotos, seatRawFloorRow } from '../plan.js';
import { citeGoals } from '../personalize.js';
import { go, getCurrentScreen } from '../router.js';
import { autoSaveSpace } from '../db.js';
import { syncCategoriesToResults } from './results.js';
import { track } from '../telemetry.js';
import { wallsPlaced } from '../placement.js';
/* The deterministic engine is 150KB of plan copy and is loaded when a build
   asks for it: the demo path always, the AI path only as its fallback. */
import { loadDemoScenarios } from '../planScreens.js';
import { scenarioKeyFor, areaFor } from '../wizard-data.js';
import { resolveLayout } from '../layout.js';
import { enforceArchetypeHonesty } from '../setupStructure.js';
import { setupMismatch } from '../setupMismatch.js';
import { markUnsure } from '../depthPlan.js';
import { switchSetup } from './wizard.js';

function showFrames(frames){
  const fw=document.getElementById('frames-wrap');
  const f=document.getElementById('frames');
  fw.classList.remove('hide');
  f.innerHTML='';
  frames.forEach((fr,k)=>{
    const d=document.createElement('div');
    d.className='frame'; d.setAttribute('data-t',formatTime(fr.t));
    const img=document.createElement('img');
    img.src='data:image/jpeg;base64,'+fr.data;
    img.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:cover';
    img.alt='Video frame at '+formatTime(fr.t);
    d.appendChild(img);
    f.appendChild(d);
    setTimeout(()=>d.classList.add('in'), k*150);
  });
}

/* Anything thrown between here and the network can end up in the banner the
   user reads, and a JS runtime message there is worse than no message: it
   reads as the app breaking rather than one analysis not working out. Our own
   thrown text is written for that banner and passes through; a runtime
   exception is replaced with the plain version. */
const RUNTIME_ERROR=/cannot (?:read|destructure|access)|undefined is not|is not a function|null \(reading|JSON|unexpected token|\bNaN\b/i;
export function readableError(e){
  const message=(e && e.message) ? String(e.message) : '';
  if(!message || RUNTIME_ERROR.test(message)) return 'We could not read the plan that came back.';
  return message;
}

/* The part of an ApiError the report needs beyond its message: the code, so
   the banner can tell a rate limit from an outage, and the wait. The message
   alone used to travel, and the banner read the same for both. */
export function failureOf(e){
  if(!e || typeof e.code!=='string') return null;
  return { code: e.code, retryAfterSeconds: (Number(e.retryAfterSeconds) > 0) ? Number(e.retryAfterSeconds) : null };
}

/* ---------- Loading ----------

   An analysis takes 70-90 seconds and Back is reachable the whole time, so a
   second run can start while the first is still in the air. Nothing tied a
   response to the run that asked for it: whichever finished LAST wrote
   state.ai and pushed the user to the report, so the plan on screen could be
   the one built from the answers they had just changed away from.

   Checking `getCurrentScreen()!=='loading'` was not enough on its own, because
   a second run puts the loading screen back up — run A would find the screen
   it expected and overwrite run B. Every run now carries a token, and a run
   that is no longer the current one writes nothing and navigates nowhere. The
   token is checked again inside the delayed navigation, which is its own race:
   the user has 550ms (or 1400ms on the fallback path) to leave.

   The token stopped the wrong plan from being SHOWN, but the plan was still
   written into state the moment it arrived, one guarded handoff earlier than
   the navigation. That gap was reachable: the user has the whole handoff
   delay to press Back, and if they did, they correctly stayed on Review with
   an AI plan already sitting in state.ai — which the guest-draft writer then
   serialized on the next screen change, so the next visit offered to restore
   a plan they had walked away from. On the signed-in side autoSaveSpace() had
   already started, creating the row too.

   So the run keeps its answer to itself. `run.result` holds the plan; nothing
   in `state` moves until enterResults(), which runs behind the same guard that
   decides the navigation and is the ONLY place this file writes plan state.
   Committing and entering the report are now one operation, not two.

   A run also belongs to a plan instance (js/state.js), so a run abandoned by
   opening a saved space is retired by that switch as well as by the router. */
let analysisRun=0;
let activeAnalysis=null;   // AbortController for the run in flight

/* Comfortably above the request's own 125s budget (TIMEOUT_MS in js/api.js),
   so a slow request still fails in its own words and this only catches a
   promise that has stopped settling at all. */
const ANALYSIS_WATCHDOG_MS = 150000;

/* Leaving the loading screen abandons the build, and abandoning it has to
   retire the run — not just the navigation it would have caused.

   Starting a NEW analysis is not the only way to walk away from one. "Start
   over" and "My spaces" both sit in the appbar, which the loading screen keeps
   (it has no step counter, so nothing hides them), and Back is always there.
   A run abandoned that way was still the current run 60 seconds later, so it
   wrote its plan into state on top of whatever the user had moved on to: over
   the answers Start over had just cleared — which the guest-draft writer then
   put back on disk, so the next visit "restored" the plan they deleted — or
   over the saved space they had opened in the meantime.

   Called by the router on every departure from the loading screen. */
export function cancelAnalysis(){
  analysisRun++;
  if(activeAnalysis){ activeAnalysis.abort(); activeAnalysis=null; }
}

/* `setupConfirmed`: the user just answered the setup check (#3) for this
   build, so it is not asked again even if the rebuild's photos read
   differently a second time. `fallback`: the plan already built for the
   setup they switched away from, and how to put that setup back. A rebuild
   that fails opens that plan rather than the demo: they waited for a real
   one, and Switch must never cost them it. */
export function runLoading({ setupConfirmed=false, fallback=null }={}){
  /* Retire the previous run before claiming a token, so the old run's
     isCurrent() is already false by the time its aborted request rejects. */
  cancelAnalysis();
  const runId=analysisRun;
  const planInstance=currentPlanInstance();
  const controller=(typeof AbortController==='function') ? new AbortController() : null;
  activeAnalysis=controller;
  const isCurrent=()=>analysisRun===runId && planInstanceIsCurrent(planInstance);
  /* This run's answer, held here rather than in `state` until the handoff.
     `{ ai, meta }` on success, `{ error }` on failure. */
  const run={ result:null, setupConfirmed, fallback };

  hideSetupCheck();
  const wrap=document.getElementById('load-steps'); wrap.innerHTML='';
  const fw=document.getElementById('frames-wrap');
  fw.classList.add('hide');
  const title=document.getElementById('load-title');
  if(title) title.textContent=`Building your ${areaFor(state.space).short} plan…`;
  // Only claim the media work that was actually done: a video has key frames
  // to extract, photos do not, and answers alone have neither.
  const labels = state.uploadedVideo
    ? [...LOAD_LABELS_VIDEO, ...LOAD_LABELS_COMMON]
    : state.uploadedFiles.length > 0
      ? [...LOAD_LABELS_PHOTOS, ...LOAD_LABELS_COMMON]
      : [...LOAD_LABELS_NO_MEDIA, ...LOAD_LABELS_COMMON];
  labels.forEach((l,i)=>{
    const row=document.createElement('div'); row.className='load-step'; row.id='ls-'+i;
    row.innerHTML=`<span class="dot">${ICON.check}</span><span>${l}</span>`;
    wrap.appendChild(row);
  });

  /* Clearing the plan the build replaces, which is not the same act as
     committing the one it produces — that happens once, in enterResults(),
     behind the handoff guard. */
  state.ai=null; state.aiError=null; state.aiFailure=null; state.planMeta=null; state.frames=[];
  state.afterRenderB64=null; state.afterRenderUrl=null;

  // Video: really extract frames client-side (thumbnails show even without a backend)
  let framesPromise=null;
  if(state.capture==='video' && state.uploadedVideo){
    framesPromise = extractVideoFrames(state.uploadedVideo, 6)
      .then(frames=>{
        // Frames belong to the run that extracted them; a superseded run must
        // not paint its thumbnails over the current one's.
        if(isCurrent()){ state.frames=frames; showFrames(frames); }
        return frames;
      })
      .catch(()=>{ return []; });
  }

  // Real analysis through the edge function (photos or video frames)
  const wantsReal = backendConfigured() &&
    ((state.capture==='photos' && (state.uploadedFiles||[]).length) ||
     (state.capture==='video' && state.uploadedVideo));

  // Final checklist row: keeps spinning until the analysis actually finishes,
  // so progress reads top-to-bottom instead of a detached spinner up top.
  const fin=document.createElement('div');
  fin.className='load-step'; fin.id='ls-final';
  fin.innerHTML=`<span class="dot">${ICON.check}</span><span>${
    wantsReal ? 'Writing the plan from your photos (usually under 30 seconds)' : 'Finalizing your plan'
  }</span>`;
  wrap.appendChild(fin);

  let aiPromise=null;
  if(wantsReal){
    /* An analysis runs 70 to 90 seconds. Nothing on this screen used to say
       so, and a spinner with no horizon is where people give up. */
    document.getElementById('load-sub').textContent='Reading your photos and writing the plan. This usually takes under 30 seconds, so keep this page open.';
    aiPromise = (async ()=>{
      let images;
      if(state.capture==='video'){
        const frames = await (framesPromise||Promise.resolve([]));
        if(!frames.length) throw new Error('We could not read frames from that video. Try photos instead.');
        images = frames.map(fr=>({ media_type:'image/jpeg', data:fr.data }));
      }else{
        // Encode each photo on its own. Promise.all used to mean one file the
        // browser couldn't decode rejected the whole batch — before a single
        // request left the browser — so the user got the deterministic plan
        // and a bare "Analysis failed" with five perfectly good photos in hand.
        const files=(state.uploadedFiles||[]).slice(0,MAX_PHOTOS);
        const encoded = await Promise.all(files.map(f=>
          fileToScaledB64(f)
            .then(data=>({ media_type:'image/jpeg', data }))
            .catch(e=>{ console.warn('skipping a photo we could not read:', e.message); return null; })
        ));
        images = encoded.filter(Boolean);
        if(!images.length){
          throw new Error('We could not read those photos. JPG or PNG versions usually work.');
        }
      }
      const answer = await analyzeSpace(images.slice(0,MAX_PHOTOS), analysisContextForPhotos(),
        controller ? { signal:controller.signal } : {});
      /* Checked before it is destructured, and checked for CONTENT rather than
         truthiness. A null body used to throw "Cannot destructure property
         'plan' of '(intermediate value)' as it is null" — straight into the
         banner the user reads — and `{plan:{}}` passed as a successful analysis,
         so an empty report shipped under the byline "Analyzed by Claude". A
         plan is a map and a list of steps; anything else is a failed analysis,
         whatever status code carried it. */
      const plan = answer && answer.plan;
      const model = answer && answer.model;
      if(!plan || typeof plan!=='object'
        || !Array.isArray(plan.map) || !plan.map.length
        || !Array.isArray(plan.steps) || !plan.steps.length){
        throw new Error('The analysis came back incomplete.');
      }
      /* Bring the model's words into line with the shape the viewer will draw,
         BEFORE normalizing: the honesty pass reads the plan contract's own field
         names (task/why, title/detail), which normalizeAi renames to the render
         shape (t/w, ft/fd), so running it afterwards silently skips the steps
         and the existing-kit cards — the two places the leak was loudest. */
      seatRawFloorRow(plan);
      const drawn = resolveLayout({
        ai: plan, setup: state.setup, setupTouched: state.setupTouched,
        aiFromPhotos: true, scenarioKey: scenarioKeyFor(state.space, state.setup),
        map: plan && plan.map,
      });
      enforceArchetypeHonesty(plan, drawn.type, drawn.setup);
      /* The model names, per step, which of the user's goals it answers. That
         is a claim about the user, so it is checked against the goals they
         actually gave before it becomes a "You told us" on the step's face;
         a goal the model made up stays uncited. Also before normalizing: the
         check reads the raw `goal` field, and normalizeAi carries `cite`
         through to the report. */
      citeGoals(plan, state.goals || [], state.household && state.household.notes);
      /* Says the size was read off the photos, so normalizeGeometry keeps it
         over a setup card's default (it still yields to a real measurement). */
      if(plan.geometry && typeof plan.geometry==='object') plan.geometry.fromPhotos = true;
      if(!isCurrent()) return;   // superseded mid-flight: this plan is for answers that changed
      run.result = { ai: markUnsure(normalizeAi(plan), state.scan), meta:{ model, source:'ai', analyzedAt: Date.now() },
        // What the photos show, read off the raw plan: normalizeAi does not
        // carry it, and it is a question for the user, not part of the plan.
        seenLayout: typeof plan.seenLayout==='string' ? plan.seenLayout : null,
        seenSetup: typeof plan.seenSetup==='string' ? plan.seenSetup : null };
    })().catch(e=>{
      if(!isCurrent()) return;
      run.result = { error: readableError(e), failure: failureOf(e) };
    });
    /* A last resort, because finishLoading hands the whole screen to this one
       promise: if it never settles, the spinner runs forever with no banner and
       no way out but a reload, which is a worse failure than any plan we could
       have shown instead. The request itself already has a deadline in
       js/api.js — this covers everything AROUND it, which is where the hang
       actually was. It sits above the request's own budget so a real timeout
       still reports itself in the request's own words. */
    aiPromise = Promise.race([
      aiPromise,
      new Promise(res=>setTimeout(()=>{
        if(isCurrent() && !run.result){
          run.result = { error:'That took longer than expected.' };
        }
        res();
      }, ANALYSIS_WATCHDOG_MS)),
    ]);
  }else{
    // Space-specific demo data, personalized by the full wizard answer set
    // (prefs, budget, effort, toggles, dims) — never a bare template. The
    // chosen setup can refine the scenario (a walk-in closet gets the
    // walk-in plan, not the reach-in one).
    /* "Building your personalized plan" used to sit over a plan that the
       report would then call a sample. Say what is actually happening: the
       answers are being used, and no photo is. */
    document.getElementById('load-sub').textContent =
      backendConfigured() ? 'Building your plan from your answers. No photos were added, so nothing here comes from a look at your space.'
                          : 'Generating a sample plan from your selections.';
    // Held like the AI plan is, and committed at the same handoff. A demo plan
    // written straight into state was the same abandoned-plan-on-disk problem
    // with a shorter fuse. The engine loads on demand; the ticker below takes
    // several seconds to reach finishLoading, which waits on this promise.
    aiPromise = loadDemoScenarios().then(({ getDemoScenario })=>{
      if(!isCurrent()) return;
      const scenario = getDemoScenario(scenarioKeyFor(state.space, state.setup), state.goal, state.household, { ...buildAnalysisContext(), dimsFromScan: state.dimsFromScan }, state.setup);
      run.result = { ai: normalizeAi(scenario), meta:{ model:'demo', source:'demo', analyzedAt: Date.now() } };
    }).catch(e=>{
      if(isCurrent()) run.result = { error: readableError(e) };
    });
  }

  let i=0;
  const tick=()=>{
    // A superseded run's ticker is driving rows that belong to the new run.
    if(!isCurrent()) return;
    if(i>0){
      const prev=document.getElementById('ls-'+(i-1));
      if(prev) prev.classList.replace('doing','done');
    }
    /* Count the numbered rows actually rendered — the media rows are
       conditional now. #ls-final is appended separately and is not part of the
       ticker's sequence, so it must not be counted. */
    if(i>=document.querySelectorAll('#load-steps .load-step:not(#ls-final)').length){ finishLoading(aiPromise, isCurrent, run); return; }
    const row=document.getElementById('ls-'+i);
    if(row) row.classList.add('doing');
    i++;
    setTimeout(tick, i===2?780:430);
  };
  setTimeout(tick,400);
}
export function finishLoading(aiPromise, isCurrent=()=>true, run={ result:null }){
  const fin=document.getElementById('ls-final');
  if(fin) fin.classList.add('doing');

  /* The one place this file writes the plan. Everything that makes the plan
     the user's — state.ai, the categories folded into it, the saved row, the
     telemetry — happens here, together, after the last guard and immediately
     before the report opens. Split across the handoff delay, as it used to be,
     any of it could survive a Back press that correctly cancelled the
     navigation: the plan stayed in memory and went to disk with the next
     screen change, and for a signed-in user the row was already created.

     `plan_created` moved in here with the rest, so it counts plans that
     actually reached a reader rather than ones that were merely built. */
  const enterResults=(payload)=>{
    if(!isCurrent() || getCurrentScreen()!=='loading') return;
    state.ai = payload.ai;
    state.planMeta = payload.meta;
    state.aiError = payload.error || null;
    state.aiFailure = payload.failure || null;
    track('plan_created', {
      space: state.space || 'unknown',
      source: payload.meta.source,
      steps: (payload.ai && payload.ai.steps) ? payload.ai.steps.length : 0,
      walls: wallsPlaced(payload.ai),
      spotted: (payload.ai && Array.isArray(payload.ai.spotted)) ? payload.ai.spotted.length : 0,
    });
    syncCategoriesToResults();
    autoSaveSpace();
    go('results');
  };

  const proceed=()=>{
    /* Leaving the loading screen cancels the build. Back is reachable during an
       analysis — they run long enough to press it — and the request cannot be
       recalled, so the finished plan used to arrive later and throw the user
       onto the report from wherever they had navigated to, mid-edit. Someone
       who pressed Back wanted to change an answer; the plan they get should be
       the one built from the answer they changed.

       The screen check alone cannot tell two runs apart — a newer run puts the
       loading screen back up, and the older one would find exactly what it
       expected — so the run token is checked with it. */
    if(!isCurrent() || getCurrentScreen()!=='loading') return;
    const result=run.result || { error:'We could not read the plan that came back.' };
    if(result.error && run.fallback){
      document.getElementById('load-sub').textContent='We could not build it again, so here is the plan for the setup you picked.';
      if(fin){ fin.classList.remove('doing'); fin.classList.add('err'); }
      const { result:first, undo }=run.fallback;
      // The setup goes back with the plan, together, inside the guard: a
      // Back press in the delay leaves neither changed.
      setTimeout(()=>{
        if(!isCurrent() || getCurrentScreen()!=='loading') return;
        undo();
        enterResults(first);
      }, 1400);
      return;
    }
    if(result.error){
      /* api.js says what went wrong; this says what happens next. It used to
         say "Showing the demo plan instead", which a tester read as the plan
         failing while a full plan opened a moment later. The plan that opens
         is built from their answers, so that is what it says. */
      const tail = ' Your photos were not analyzed, so your plan is built from your answers.';
      document.getElementById('load-sub').innerHTML =
        '<span style="color:var(--danger-ink)">'+escapeHtml(result.error)+tail+'</span>';
      if(fin){ fin.classList.remove('doing'); fin.classList.add('err'); }
      /* Re-checked inside the delay, not only before it. The user has the full
         1400ms to press Back, and the timer used to fire regardless — landing
         them on the report they had just left, or saving a plan they had
         walked away from. The fallback plan is built inside the timer too, so
         a build that is never delivered is never built from state that has
         moved on. */
      setTimeout(()=>{
        if(!isCurrent() || getCurrentScreen()!=='loading') return;
        // Fallback to demo scenario on AI failure too, with the same
        // personalization. The engine is loaded on demand; if even that fails
        // the report renders its built-in sample rather than spinning forever.
        loadDemoScenarios().then(({ getDemoScenario })=>{
          const scenario = getDemoScenario(scenarioKeyFor(state.space, state.setup), state.goal, state.household, { ...buildAnalysisContext(), dimsFromScan: state.dimsFromScan }, state.setup);
          return normalizeAi(scenario);
        }).catch(()=>null).then(ai=>{
          if(!isCurrent() || getCurrentScreen()!=='loading') return;
          enterResults({ ai, error: result.error, failure: result.failure || null,
                         meta:{ model:'demo', source:'demo-fallback', analyzedAt: Date.now() } });
        });
      }, 1400);
    }else{
      if(fin) fin.classList.replace('doing','done');
      const mismatch=!run.setupConfirmed && setupMismatch({ space:state.space, setup:state.setup, setupTouched:state.setupTouched, seenLayout:result.seenLayout, seenSetup:result.seenSetup });
      if(mismatch){ askSetupCheck(mismatch, result, ()=>enterResults(result), isCurrent); return; }
      setTimeout(()=>enterResults(result), 550);
    }
  };
  if(aiPromise){ aiPromise.then(proceed); }
  else { setTimeout(proceed, 450); }   // let the final check land visually
}

/* #3: the photos show a different setup from the card the user picked. Asked
   once, here, before the plan opens. Keep opens the plan already built for
   their pick; Switch changes the setup and builds again for it, so the plan
   always matches the setup they confirmed. Switch is a second full wait, so
   the box says so before they choose. Which button was pressed is counted,
   nothing else: no setup names, no photos. */
function askSetupCheck(m, result, keep, isCurrent){
  const box=document.getElementById('setup-check');
  if(!box){ keep(); return; }
  box.innerHTML=`<p class="setup-check-q" id="setup-check-q">${escapeHtml(m.question)}</p>`+
    `<p class="muted small setup-check-note" id="setup-check-note">Switching builds your plan again, which usually takes under 30 seconds.</p>`+
    `<div class="setup-check-actions">`+
    `<button type="button" class="btn btn-primary" id="setup-check-switch">${escapeHtml(m.switchLabel)}</button>`+
    `<button type="button" class="btn btn-ghost" id="setup-check-keep">${escapeHtml(m.keepLabel)}</button>`+
    `</div>`;
  box.classList.remove('hide');
  document.getElementById('load-sub').textContent='One quick check before your plan opens.';
  const sw=/** @type {HTMLButtonElement} */ (document.getElementById('setup-check-switch'));
  const kp=/** @type {HTMLButtonElement} */ (document.getElementById('setup-check-keep'));
  let answered=false;
  const answer=(choice)=>{
    if(answered || !isCurrent() || getCurrentScreen()!=='loading') return;
    answered=true;
    track('setup_mismatch_choice', { choice });
    hideSetupCheck();
    if(choice==='keep'){ keep(); return; }
    const undo=switchSetup(m.toId);
    if(!undo){ keep(); return; }
    runLoading({ setupConfirmed:true, fallback:{ result, undo } });
  };
  sw.onclick=()=>answer('switch');
  kp.onclick=()=>answer('keep');
  sw.focus();
}
function hideSetupCheck(){
  const box=document.getElementById('setup-check');
  if(box){ box.classList.add('hide'); box.innerHTML=''; }
}
