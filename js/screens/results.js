import { MAP, EXISTING, STEPS, AFTER_MODES, DEMO_CATS } from '../data.js';
import { SVG, ICON, iconFor } from '../icons.js';
import { state, persistGuestDraft, isMetric, currentPlanInstance, planInstanceIsCurrent, householdAnswered } from '../state.js';
import { escapeHtml, toast } from '../ui.js';
import { safetySelection, SAFETY_NONE } from './wizard.js';
import { activeSafetyNotes, activeProductNeeds, activeGeometry, activeMapV2, renderZones, modelLabel } from '../plan.js';
import { wallViewFits } from '../wallView.js';
import { PART_LAYOUTS } from '../wallParts.js';
import { itemPicture } from '../itemPictures.js';
import { areaFor, fmtFt, fmtIn, optionsForHousehold, SPACE_CFG, midSentence } from '../wizard-data.js';
import { planFromPhotos, planIsSample } from '../planProvenance.js';
import { isMedicine } from '../../supabase/functions/_shared/hazards.js';
import { currentArchetype, loadCatalog, catalogFailed, catalogProducts, matchProducts, selectionFor, reconcileSelection, fitBadge, searchLinks, priceAsOf, fmtChecked, TYPE_LABEL, packsFor, lineCost, packNote, ILLUSTRATION_NOTE, isIllustration } from '../catalog.js';
import { productArt } from '../product-art.js';
import { withAffiliate, affiliateRel, affiliateDisclosure } from '../affiliates.js';
import { backendConfigured } from '../config.js';
import { renderAfter as renderAfterApi, renderAfterErrorMessage, analysisFailureCopy } from '../api.js';
import { fileToScaledB64, RENDER_MAX_EDGE } from '../media.js';
import { getSession } from '../auth.js';
import { updateSpacePatch, persistAnswers, coverUrl } from '../db.js';
import { classifyAction, motifForSpace, glyphForStep, mediaKeyFor, hydrateStepMedia } from '../stepMedia.js';
import { track } from '../telemetry.js';
import { applyCategoryEdits, includeSpotted } from '../personalize.js';
import { LEVELS_MAX } from '../three/viewerOptions.js';
import { placementFor, levelLabel, whereFor, headingGroups } from '../placement.js';
import { resolveLayout, eyeMarkFor } from '../layout.js';
import { go } from '../router.js';
import { runLoading } from './loading.js';
import { buildRate } from './feedback.js';

/* ---------- Results ---------- */
/* The plan's buttons into the drawing name the view they open: the wall
   view for a layout it draws (js/wallView.js), the 3D view for the rest.
   Each label carries its wall wording in data-plan-view-wall; the 3D wording
   is what the page was written with, kept aside the first time. */
export function syncPlanViewLabels(){
  let type='';
  try{
    type=resolveLayout({ ai:state.ai||{ map:activeMapV2() }, setup:state.setup, setupTouched:state.setupTouched,
      aiFromPhotos:planFromPhotos(), scenarioKey:state.space,
      override:(state.arrangement&&state.arrangement.layoutOverride)||null, map:activeMapV2() }).type;
  }catch{ type=''; }
  const wall=wallViewFits(state.space, type);
  /* The wall wording is written for shelves; a unit of drawers is arranged
     drawer by drawer, and one with a rod, a worktop and drawers together
     (js/wallParts.js) spot by spot. */
  const drawers=type==='drawer-bank'||type==='under-bed';
  const mixed=!drawers&&PART_LAYOUTS.includes(type);
  const worded=text=>drawers?text.replace(/shelves/g,'drawers').replace(/shelf/g,'drawer')
    :mixed?text.replace(/^Arrange( your)? shelves$/,'Arrange$1 things').replace(/shelves/g,'spots').replace(/shelf/g,'spot'):text;
  document.querySelectorAll('[data-plan-view-wall]').forEach(el=>{
    if(!el.dataset.planView3d) el.dataset.planView3d=el.textContent;
    el.textContent=wall?worded(el.dataset.planViewWall):el.dataset.planView3d;
  });
}

export function buildResults(){
  syncPlanViewLabels();
  const A=state.ai;
  // The contents step is authoritative when the user engaged with it;
  // otherwise the plan's own detected categories stand.
  if(!state.catsTouched || !state.cats.length){
    /* DEMO_CATS only when there is no plan at all. A real analysis that
       returned no categories used to print twelve pantry ones — "Snacks",
       "Canned goods", "Pasta & grains" — under a heading claiming they were
       detected, with the KPI reading "12 found". Same rule as the problems and
       opportunities lists below: a plan that exists speaks for itself, even
       when what it says is nothing. */
    state.cats=(A ? (A.cats||[]) : DEMO_CATS).slice();
  }
  const isRealAi = planFromPhotos();
  const model=(state.planMeta&&state.planMeta.model)||'';
  /* The badge is the credit: who read the photos, and with what. The byline
     underneath says what the plan is based on. Both used to open "Analyzed by
     Claude", so a photo plan announced it twice on one line, and neither said
     the thing a reader of that plan most wants told, that it came from their
     photos. One claim per element now. */
  const badge=document.getElementById('res-ai-badge');
  if(badge){
    badge.style.display = isRealAi ? 'inline-flex' : 'none';
    badge.textContent = 'Analyzed by Claude'+(modelLabel(model)?' · '+modelLabel(model):'');
  }

  // report masthead + byline
  // A shared plan carries its own space type; state.space is deliberately null
  // there, and areaFor(null) would illustrate a closet with a pantry.
  const resultArea=areaFor(state.space || state.sharedSpaceId);
  const spaceLabel = A ? A.spaceType : resultArea.label;
  const mastSpace=document.getElementById('mast-space');
  if(mastSpace) mastSpace.textContent = spaceLabel;
  const resTitle=document.getElementById('res-title');
  if(resTitle) resTitle.textContent = `The ${midSentence(spaceLabel)}, with a place for everything`;
  /* Which wall each row is on, worked out once here and read by the hero,
     the map, the steps and the after drawing below, so the four agree. */
  const mapData=(A&&A.map.length)?A.map:MAP;
  const placement=currentPlacement(mapData);
  const hero=document.getElementById('plan-hero-img');
  if(hero){
    /* The drawing goes in as an <img>, where the stylesheet's re-inking of
       the card art (css/components.css .card-art-svg) cannot reach it, so the
       same plate is applied to the markup before it is encoded. */
    const svg=planElevationSvg(mapData, placement);
    hero.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
    hero.alt=`Illustrated ${resultArea.label.toLowerCase()} organization plan`;
    hero.dataset.space=resultArea.id;
    // The figure carries the "Walk through it in 3D" button, so a failed load
    // earlier in the session must not keep it hidden once a good illustration
    // is in place — the onerror handler puts "hide" back if this one fails too.
    hero.closest('.plan-hero-photo').classList.remove('hide');
    hero.closest('.plan-hero-photo').classList.add('illustrated');
  }
  const mastDate=document.getElementById('mast-date');
  if(mastDate) mastDate.textContent = new Date().toLocaleString('en-US',{month:'long',year:'numeric'});
  const byline=document.getElementById('res-byline');
  /* "based on your selections" is true of a plan built from the wizard and
     false of the landing page's sample, which is opened by someone who has
     made no selections at all. The states are different claims and read as
     different lines. A share view is read by somebody who took none of the
     photos and gave none of the answers, so it says whose they were; the 3D
     view makes the same turn from "your" to "the plan's". */
  /* "Answered" means any answer, not the three that carry a touched flag; the
     rule is in planProvenance.js, where the 3D view reads the same one. */
  const isSample = planIsSample();
  if(byline) byline.textContent = state.shareView
    ? 'Shared plan · based on the owner\'s '+(isRealAi?'photos':'answers')
    : isRealAi ? 'Personalized plan · based on your photos and selections'
    : isSample ? 'Sample plan · not based on your space'
    : 'Personalized plan · based on your selections';

  // masthead answer chips: setup + measurements, household, effort — the
  // wizard's answers round-tripped onto the plan (design contract)
  const g=activeGeometry();
  const chipDims=document.getElementById('chip-dims');
  if(chipDims) chipDims.textContent=[state.setupLabel, fmtFt(g.width/12)+' × '+fmtFt(g.height/12)]
    .filter(Boolean).join(' · ');
  const chipHh=document.getElementById('chip-household');
  if(chipHh){
    const h=state.household;
    const parts=[];
    /* The counts start at two adults before anyone has touched the step, and
       a chip is a statement. Until the household step was answered there is
       nothing here to state; a reach need, listed below, counts as answering. */
    const answered=householdAnswered();
    const counted=answered && !state.householdQuick;
    if(counted && h.adults) parts.push(h.adults+(h.adults===1?' adult':' adults'));
    if(counted && h.kidCount) parts.push(h.kidCount+(h.kidCount===1?' kid':' kids'));
    if(counted && h.petCount) parts.push(h.petCount+(h.petCount===1?' pet':' pets'));
    // The photo step asked who, not how many, so the chip says who.
    if(state.householdQuick) parts.push(...safetySelection().filter(o=>o!==SAFETY_NONE));
    /* Mobility belongs here more than the counts do. A plan for a household
       with a reach limitation is built around it — the safety notes argue from
       it, the zones are placed for it — and the chip row listed "2 adults"
       while three safety notes cited reach the user had told us about. The
       answer that shaped the plan most was the one answer it did not show, so
       the plan read as though it had invented the constraint. */
    (h.mobility||[]).forEach(m=>parts.push(m));
    chipHh.textContent=parts.join(' · ');
    chipHh.style.display=parts.length?'':'none';
  }
  const chipEffort=document.getElementById('chip-effort');
  if(chipEffort){
    /* A chip is a statement, like the household chip above. "Weekend reset"
       was never said when the effort card was left as we set it, and the
       plan's own Why panels now say so; the time is a fact about the
       finished checklist and stands on its own. */
    const effortSaid=state.effortTouched?state.effort:null;
    chipEffort.textContent=[effortSaid, A?A.time:''].filter(Boolean).join(' · ');
    chipEffort.style.display=chipEffort.textContent?'':'none';
  }

  // product-click intent, delegated so it survives re-renders of the list
  // (property assignment keeps this idempotent across buildResults calls)
  /* A user who said they are open to buying, given a plan with $118 of
     recommendations, reported seeing "no product options to purchase" — the
     chapter renders collapsed, so the whole list sits behind a click nobody
     knows to make. A section with nothing in it stays folded; a section with
     something to buy opens itself. */
  const shopCh=document.getElementById('ch-shop');
  if(shopCh){
    const hasNeeds=(activeProductNeeds()||[]).length>0 && state.upgrades;
    shopCh.classList.toggle('collapsed', !hasNeeds);
    const head=shopCh.querySelector('.ch-head');
    if(head) head.setAttribute('aria-expanded', hasNeeds?'true':'false');
  }

  const upWrap=document.getElementById('res-upgrades');
  if(upWrap) upWrap.onclick=(e)=>{
    const a=e.target.closest('a[href]');
    if(!a) return;
    let retailer='unknown';
    try{ retailer=new URL(a.href).hostname.replace(/^www\./,''); }catch(_){}
    track('product_clicked', { retailer, productType:a.classList.contains('pname')?'pick':'search' });
  };

  // read-only share view: banner up top, owner-only actions hidden, and all
  // persistence already blocked (shareView guards the guest-draft writer;
  // activeSpaceId is null so server patches never fire)
  const shareNote=document.getElementById('res-share-note');
  if(shareNote){
    shareNote.classList.toggle('hide', !state.shareView);
    if(state.shareView){
      /* The second sentence is CONSTANT, and that is the point of it. A
         visitor reading a plan with no safety section would otherwise take it
         for a plan that needed none; saying so only when notes were removed
         would itself disclose that this household has some. It reads the same
         on every shared plan, so it says nothing about this one. */
      shareNote.textContent=`You’re viewing “${state.sharedName||'a shared plan'}”, a read-only plan someone shared with you. Checking off steps here won’t change their copy. Shared plans leave out everything about the owner’s household, including any safety notes written for it, so ask them if that matters here.`;
    }
  }
  document.querySelectorAll('#screen-results [data-owner-only]')
    .forEach(b=>b.classList.toggle('hide', !!state.shareView));

  // analysis-failed banner: their photo may be up top, but the plan used demo fallback
  const fb=document.getElementById('res-fallback-note');
  if(fb){
    const showFallback = state.aiError && state.planMeta && state.planMeta.source==='demo-fallback';
    fb.classList.toggle('hide', !showFallback);
    const copy = showFallback ? analysisFailureCopy(state.aiError, state.aiFailure) : null;
    if(copy) fb.innerHTML=`
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>
      <div><strong>${escapeHtml(copy.heading)}</strong> ${escapeHtml(copy.detail)}
      <a href="#" onclick="retryAnalysis();return false" style="text-decoration:underline;font-weight:600">Retry analysis</a>
      · <a href="#" onclick="restart();return false" style="text-decoration:underline">Start over</a></div>`;
  }

  // summary: first sentence as the lede, the rest as scannable bullets
  const sumText = A ? A.summary :
    'We detected snacks, canned goods, spices, baking supplies, breakfast items, paper goods, and overflow items. The main issue is that similar items are spread across multiple shelves, daily-use items are mixed with rarely used items, and vertical space is underused.';
  const sents=sumText.split(/(?<=[.!?])\s+/).map(s=>s.trim()).filter(Boolean);
  const sumPoints=document.getElementById('res-summary-points');
  /* The lede is the opening sentence, which is built from the measurements the
     user typed and is a statement of fact. The bullets after it describe the
     contents of the space — and with no photo, nothing looked at it, so they
     describe a space like theirs rather than theirs. Say which. */
  const unobserved = !!(A && A.observed === false);
  const sumTitle=document.getElementById('res-summary-points-title');
  if(sumTitle){
    sumTitle.textContent = unobserved ? 'What a space like this usually looks like' : '';
    sumTitle.classList.toggle('hide', !unobserved || sents.length<3);
  }
  if(sents.length>=3){
    document.getElementById('res-summary').textContent=sents[0];
    if(sumPoints) sumPoints.innerHTML=sents.slice(1).map(s=>`<li>${escapeHtml(s)}</li>`).join('');
  }else{
    document.getElementById('res-summary').textContent=sumText;
    if(sumPoints) sumPoints.innerHTML='';
  }
  /* "N found" and "Detected item categories" describe a photo being read. Two
     separate things can make that untrue, and only one of them was checked.

     `unobserved` covers "there was no photo". It does not cover "there was a
     photo, but this list is not what came back from it" — and on the real
     backend that is the normal case: buildResults above keeps the user's own
     taps whenever they engaged with the contents step, and discards the
     model's categories entirely. So a reader who ticked three chips saw
     "Categories 3 found" under "Detected item categories", with none of the
     model's actual detections anywhere on the page.

     Observation is only claimed when a photo was read AND the list is the
     photo's. */
  const catsAreTheirs = !!state.catsTouched;
  const catsObserved = !unobserved && !catsAreTheirs;
  /* Neither: no photo was read and the reader ticked nothing, so this list is
     the scenario's idea of what such a space holds. It was headed "categories
     you told us about" over nine things nobody had mentioned. */
  const catsTypical = unobserved && !catsAreTheirs;
  // kpis
  const kpis=[
    ['Space type', A?A.spaceType:'Pantry'],
    ['Categories', state.cats.length + (catsObserved ? ' found' : catsTypical ? ' typical' : ' listed')],
    ['Time', A?A.time:'45–90 min'],['Cost', costLabel()]
  ];
  document.getElementById('res-kpis').innerHTML=kpis.map(([k,v])=>`<div class="kpi"><div class="k">${escapeHtml(k)}</div><div class="v"${k==='Cost'?' id="kpi-cost"':''}>${escapeHtml(v)}</div></div>`).join('');
  const catTags=document.getElementById('res-cat-tags');
  catTags.innerHTML=state.cats.map(c=>`<span class="tag">${escapeHtml(c)}</span>`).join('');
  /* No categories is a real answer now that an empty list is no longer filled
     in. An empty chip row under a heading is worse than no section. */
  catTags.classList.toggle('hide', !state.cats.length);
  const catTitle=document.getElementById('res-cat-title');
  if(catTitle) catTitle.classList.toggle('hide', !state.cats.length);
  if(catTitle) catTitle.textContent = catsObserved ? 'Detected item categories'
    : catsTypical ? 'What a space like this usually holds' : 'Item categories you told us about';
  /* The sample lists below stand in for a plan that has not been built yet.
     On a SHARED plan they would be something else: sentences nobody wrote,
     rendered to a visitor as the owner's findings about their own space. The
     hole is reachable now that get-shared-space removes any line naming the
     household — a plan whose only opportunity was the household's note comes
     through with an empty list — but a plan that simply came back without
     problems always had it. Empty stays empty for a visitor. */
  /* `A ? [] : list` — a plan that EXISTS and returned nothing gets nothing.
     The guard used to be `A && A.problems.length`, so an empty list from a real
     analysis took the fallback: a garage plan that came back with no problems
     printed six invented pantry ones under "Main organization problems". The
     share view was protected by `sample()` and the owner's view was not, which
     is backwards — the owner is the one who can tell it is wrong, and the one
     being lied to about their own space.

     This is the rule activeProductNeeds() already applies in plan.js: only a
     MISSING plan gets the sample. */
  const sample = (list) => ((state.shareView || A) ? [] : list);
  const problems = (A&&A.problems.length)?A.problems:sample([
    'Similar items are spread across multiple shelves','Frequently used snacks are too high',
    'Canned goods are hard to see','Loose packets are creating clutter',
    'Bulk items are taking up prime shelf space','Heavy items should be moved lower']);
  document.getElementById('res-problems').innerHTML=problems.map(p=>`<li>${escapeHtml(p)}</li>`).join('');
  const opps = (A&&A.opportunities.length)?A.opportunities:sample([
    'Existing baskets are underused','Unused vertical space above the cans',
    'Right-side open shelf space is free','Lower shelf can safely hold heavy items']);
  document.getElementById('res-opps').innerHTML=opps.map(p=>`<li>${escapeHtml(p)}</li>`).join('');

  // household safety notes (only present when the plan carries them)
  const notesWrap=document.getElementById('res-safety-notes');
  if(notesWrap){
    const notes=activeSafetyNotes();
    notesWrap.innerHTML=notes.length?
      `<div class="sn-head">${SVG.shield}<div><strong>Safety notes for your household</strong>
        <span>${escapeHtml(safetyIntro())}</span></div></div>`
      + notes.map(n=>`<div class="safety-note">${SVG.shield}<span>${escapeHtml(n)}</span></div>`).join('')
      :'';
  }

  // map: v2 rows carry per-shelf safety flags; a room's rows sit under wall tabs
  renderMap(mapData, placement);
  // what the photo showed and the list left out, each one tap from the plan
  renderSpotted(A);

  /* Say whose space these problems belong to. Without a photo nothing looked at
     the user's room, so "Main organization problems" claims findings the app
     never made — the list is what typically goes wrong in a space of this kind.
     A plan built from a real photo keeps the original title. */
  const problemsTitle = document.getElementById('res-problems-title');
  if (problemsTitle) {
    problemsTitle.textContent = (A && A.observed === false)
      ? 'What usually goes wrong in a space like this'
      : 'Main organization problems';
  }

  /* Reuse section. These fell back to pantry copy — "two baskets, one deep
     bin… above the cans" and "your two baskets and deep bin already cover
     snacks, breakfast, and overflow". That fallback fires exactly when
     projectOntoArchetype has blanked the real lede for naming a surface the
     setup lacks, so a garage rack and a rolling tool chest were the two setups
     most likely to show it — and they did. A generic sentence is honest for
     every space; saying nothing is better than saying something about someone
     else's pantry. */
  const lede = (A && A.existingLede) || '';
  const ledeEl = document.getElementById('res-existing-lede');
  ledeEl.textContent = lede || 'Start with what is already in the space. The plan below puts it to work before it asks you to buy anything.';
  /* Same trap as the lede above, one level down: when every reuse card was
     filtered out for naming a fitting this setup lacks, the grid fell back to
     the pantry defaults — so a workbench plan advised reusing "2 baskets… for
     snacks and breakfast items". Show the real cards or show none; the section
     still has its lede either way. */
  const existingData = (A && A.existing && A.existing.length) ? A.existing
    : (A ? [] : EXISTING);
  const existingWrap = document.getElementById('res-existing');
  existingWrap.innerHTML=existingData.map(e=>`
    <div class="feat"><span class="fi">${iconFor(e.ico)}</span><div><span class="ft">${escapeHtml(e.ft)}</span><span class="fd">${escapeHtml(e.fd)}</span></div></div>`).join('');
  existingWrap.classList.toggle('hide', !existingData.length);
  const dontBuy = (A && A.dontBuy) || '';
  // No generic substitute here: "what not to buy yet" is only useful when it
  // names something. Hide the callout rather than invent advice.
  document.getElementById('res-dontbuy').textContent = dontBuy;
  const dbWrap = document.getElementById('res-dontbuy').closest('.callout');
  if (dbWrap) dbWrap.classList.toggle('hide', !dontBuy);

  // steps
  renderSteps((A&&A.steps.length)?A.steps:STEPS);

  // after tabs
  const at=document.getElementById('after-tabs'); at.innerHTML='';
  // "Kid-friendly setup" is meaningless for a household that told us it has no
  // kids, and offering it here undoes the answer they gave in the wizard.
  const afterModes=optionsForHousehold(AFTER_MODES, state.household);
  if(!afterModes.includes(state.afterMode)) state.afterMode=afterModes[0];
  afterModes.forEach(m=>{
    const b=document.createElement('button'); b.className='after-tab'+(m===state.afterMode?' sel':''); b.textContent=m;
    b.onclick=()=>{ state.afterMode=m; at.querySelectorAll('.after-tab').forEach(x=>x.classList.remove('sel')); b.classList.add('sel'); renderAfter(m); };
    at.appendChild(b);
  });
  renderAfter(state.afterMode);

  // upgrades / shopping — catalog-matched, dimension-aware.
  // The catalog is a separate fetch, so this section is empty until it lands
  // and then N product rows drop in at once. Reserve the space first, and give
  // the wait an end: a fetch that fails resolves to an empty catalog with
  // catalogFailed() set, which is "we could not load it", not "no match".
  setUpgrades(state.upgrades);
  showUpgradesSkeleton();
  loadCatalog()
    .then(()=>{
      const pending=uncheckAllPending; uncheckAllPending=false;
      if(catalogFailed()){ showUpgradesFailed(); return; }
      initShopping();
      // "Remove all upgrades" was tapped while the rows were still on their way.
      if(pending){ state.shopping.forEach(s=>{ s.checked=false; }); persistShopping(); toast('All upgrades removed. You’re on the $0 plan.'); }
      renderUpgrades();
    })
    .catch(()=>{ uncheckAllPending=false; showUpgradesFailed(); });

  // photorealistic before/after (only when we have the user's photo)
  setupAfterPhoto();

  // the pay-for-it question, asked here because nobody reaches the screen
  // that used to be its only home
  buildRate();

  initTocSpy();
}

/* The chapter nav has always had a styled "current chapter" state that nothing
   ever switched on. Four of the six chapters now start folded, so knowing where
   you are — and being able to open a chapter straight from the nav — is what
   makes the folding safe rather than hiding things. */
let tocSpy=null;
function initTocSpy(){
  const nav=document.querySelector('.report-toc');
  if(!nav) return;
  const links=[...nav.querySelectorAll('a[href^="#ch-"]')];
  if(!links.length) return;

  // Opening from the nav also unfolds the chapter, otherwise the link jumps to
  // a heading with nothing under it.
  nav.onclick=(e)=>{
    const a=e.target.closest('a[href^="#ch-"]');
    if(!a) return;
    const ch=document.querySelector(a.getAttribute('href'));
    if(!ch) return;
    if(ch.classList.contains('collapsed')){
      ch.classList.remove('collapsed');
      const head=ch.querySelector('.ch-head');
      if(head) head.setAttribute('aria-expanded','true');
    }
  };

  /* On a phone the list is a horizontal scroller with its scrollbar hidden,
     and at 390px only three of the six links fit; the rest gave no sign of
     being there. `.more` draws a fade on the trailing edge (css/report.css)
     only while something is past it, so the last link is never veiled. */
  const ol=/** @type {HTMLElement & {_more?: boolean}} */ (nav.querySelector('ol'));
  const syncMore=()=>{
    if(!ol) return;
    nav.classList.toggle('more', ol.scrollWidth - ol.clientWidth - ol.scrollLeft > 4);
  };
  if(ol && !ol._more){
    ol._more=true;
    ol.addEventListener('scroll', syncMore, { passive:true });
    addEventListener('resize', syncMore);
  }
  syncMore();

  if(tocSpy) tocSpy.disconnect();
  if(typeof IntersectionObserver!=='function') return;
  const mark=(id)=>links.forEach(a=>{
    const on=a.getAttribute('href')==='#'+id;
    const was=a.classList.contains('here');
    a.classList.toggle('here', on);
    if(on) a.setAttribute('aria-current','true'); else a.removeAttribute('aria-current');
    // On a phone the marked tab can be past the edge; the row brings it in.
    if(on&&!was&&ol&&ol.scrollWidth>ol.clientWidth){
      const r=a.getBoundingClientRect(), o=ol.getBoundingClientRect();
      ol.scrollLeft+=r.left-o.left-(o.width-r.width)/2;
    }
  });
  // A new plan opens at its top, whatever chapter the last one was left on.
  mark(links[0].getAttribute('href').slice(1));
  const seen=new Map();
  tocSpy=new IntersectionObserver((entries)=>{
    // the screen may not have been visible when these first ran
    syncMore();
    document.documentElement.style.setProperty('--toc-h', nav.offsetHeight+'px');
    entries.forEach(en=>seen.set(en.target.id, en));
    // the topmost chapter currently on screen wins
    const visible=[...seen.values()].filter(en=>en.isIntersecting)
      .sort((a,b)=>a.boundingClientRect.top-b.boundingClientRect.top);
    if(visible.length) mark(visible[0].target.id);
  }, { rootMargin:'-25% 0px -60% 0px', threshold:0 });
  links.forEach(a=>{
    const ch=document.querySelector(a.getAttribute('href'));
    if(ch) tocSpy.observe(ch);
  });
}

/* ---------- Photorealistic after-render (Gemini via edge function) ---------- */
function beforePhotoSrc(){
  if(state._beforeUrl){ try{ URL.revokeObjectURL(state._beforeUrl); }catch(_){} state._beforeUrl=null; }
  if(state.uploadedFiles && state.uploadedFiles.length) return URL.createObjectURL(state.uploadedFiles[0]);
  if(state.frames && state.frames.length) return 'data:image/jpeg;base64,'+state.frames[0].data;
  return state.beforePhotoUrl || null;
}

function setupAfterPhoto(){
  const wrap=document.getElementById('after-photo'); if(!wrap) return;
  const beforeUrl=beforePhotoSrc();
  state._beforeUrl=beforeUrl;
  const afterUrl=state.afterRenderB64 ? 'data:image/png;base64,'+state.afterRenderB64 : (state.afterRenderUrl||null);
  wrap.classList.toggle('hide', !beforeUrl);
  if(!beforeUrl){
    // No photo, nothing to advertise: the flag must not outlive the block.
    const noFlag=document.getElementById('after-chapter-flag');
    if(noFlag) noFlag.classList.add('hide');
    return;
  }
  const slider=document.getElementById('ba-slider');
  const genRow=document.getElementById('after-gen-row');
  const disclaimer=document.getElementById('ba-disclaimer');
  /* The chapter this lives in ships folded, and a folded chapter renders
     nothing but its h3 — .ch-sub is display:none while collapsed. So the only
     way a reader learns the photo preview exists is a flag in the head. It was
     reported twice as "I do not see the AI photo option": the button was
     there, un-hidden and 0px tall inside a collapsed section. */
  const flag=document.getElementById('after-chapter-flag');
  if(flag) flag.classList.toggle('hide', !(afterUrl || backendConfigured()));
  if(afterUrl){
    document.getElementById('ba-before-img').src=beforeUrl;
    document.getElementById('ba-after-img').src=afterUrl;
    slider.classList.remove('hide');
    disclaimer.classList.remove('hide');
    genRow.classList.add('hide');
  }else{
    slider.classList.add('hide');
    disclaimer.classList.add('hide');
    genRow.classList.toggle('hide', !backendConfigured());
  }
}

/* Which photo this render works from, decided synchronously. The encode is
   awaited; the CHOICE must not be, or a plan switch between the two picks the
   photo from one plan and everything around it from another. */
function beforePhotoSource(target=state){
  if(target.uploadedFiles && target.uploadedFiles.length) return { kind:'file', file:target.uploadedFiles[0] };
  if(target.frames && target.frames.length) return { kind:'frame', data:target.frames[0].data };
  if(target._beforeUrl) return { kind:'url', url:target._beforeUrl, spaceId:target.activeSpaceId||null };
  return null;
}

async function encodeBeforePhoto(src){
  if(!src) throw new Error('No photo to work from.');
  if(src.kind==='file') return { media_type:'image/jpeg', data: await fileToScaledB64(src.file, { maxEdge: RENDER_MAX_EDGE }) };
  if(src.kind==='frame') return { media_type:'image/jpeg', data: src.data };
  /* A saved photo's link is signed for an hour (db.js coverUrl). Opened
     longer ago than that, the fetch got the storage error as the "image" and
     the render failed (audit 11-24), so an expired link is signed again once. */
  let res=await fetch(src.url);
  if(!res.ok && src.spaceId){
    const fresh=await coverUrl(src.spaceId).catch(()=>null);
    if(fresh) res=await fetch(fresh);
  }
  if(!res.ok) throw new Error('Could not load your saved photo. Reopen the plan and try again.');
  const blob=await res.blob();
  const data=await new Promise((res,rej)=>{
    const fr=new FileReader();
    fr.onload=()=>res(String(fr.result).split(',')[1]);
    fr.onerror=rej;
    fr.readAsDataURL(blob);
  });
  return { media_type: blob.type||'image/jpeg', data };
}

export async function generateAfter(){
  const btn=document.getElementById('after-gen-btn');
  const note=document.getElementById('after-gen-note');
  btn.disabled=true;
  btn.innerHTML='Rendering&hellip; <span class="spin-ring" style="border-color:rgba(255,255,255,.5);border-right-color:transparent"></span>';
  note.textContent='This usually takes ten seconds or so.';
  /* Photo, instructions, space and plan id are all taken here, together,
     before the first await. The render used to await the encode and only then
     read buildGeminiBrief() and state.activeSpaceId, so opening another plan
     mid-encode sent one space's photo with another space's zone plan, billed
     it to the new space's row, and wrote the returned image onto whichever
     plan was on screen when it came back. Every one of those is a different
     plan's data crossing into this one. */
  const instance=currentPlanInstance();
  const source=beforePhotoSource();
  const zones=renderZones();
  const spaceId=state.activeSpaceId;
  const stillCurrent=()=>planInstanceIsCurrent(instance);
  try{
    const image=await encodeBeforePhoto(source);
    if(!stillCurrent()) return;
    const res=await renderAfterApi(image, zones, spaceId);
    // The preview belongs to the plan it was rendered for. A plan switch while
    // it was in flight means there is nothing here to write it to.
    if(!stillCurrent()) return;
    state.afterRenderB64=res.image.data;
    setupAfterPhoto();
    track('after_render_requested', { ok:true });
    toast('Photo preview ready. Drag the slider.');
  }catch(e){
    track('after_render_requested', { ok:false });
    // The note sits on the plan that failed. Another plan's screen must not
    // inherit its error message.
    if(stillCurrent()) note.textContent=renderAfterErrorMessage(e);
  }finally{
    /* The button is restored either way: it belongs to the report, and
       leaving it spinning would strand whichever plan is on screen now. */
    btn.disabled=false;
    btn.textContent='Generate photo preview';
  }
}

// Build (or keep a restored) shopping selection: one entry per product need
function initShopping(){
  const needs=activeProductNeeds();
  const valid=state.shopping && state.shopping.length===needs.length &&
    state.shopping.every(s=>s && typeof s.needIdx==='number');
  if(valid){
    /* Re-read each saved product from the catalog. A product that has gone,
       or been marked unavailable since the plan was saved, used to come back
       as a live link to a dead listing with its old price in the total. */
    state.shopping=state.shopping.map((selection,i)=>reconcileSelection(selection, needs[selection.needIdx]||needs[i], catalogProducts()));
    return;
  }
  state.shopping=needs.map((need,i)=>selectionFor(need,i));
}

/* Append a product need the user asked for, keeping state.shopping in step.

   initShopping treats a length mismatch between needs and selections as "this
   is stale, rebuild it", and a rebuild discards every product the user picked.
   So the selection for the new need is built here, the same way initShopping
   builds the rest, rather than left for the next render to notice. */
export function addProductNeed(need){
  if(!state.ai) return false;
  const needs=state.ai.productNeeds=state.ai.productNeeds||[];
  /* normalizeAi caps productNeeds at 10, and a saved plan is re-normalized on
     load — so an eleventh item would appear, persist, and then quietly vanish
     the next time the plan was opened. Refuse it out loud instead. */
  if(needs.length>=10){
    toast('Your shopping list is full at 10 items. Remove one to add another.');
    return false;
  }
  needs.push(need);
  state.shopping=state.shopping||[];
  state.shopping.push(selectionFor(need, needs.length-1));
  if(getSession()) updateSpacePatch({ plan: state.ai, shopping: state.shopping });
  else persistGuestDraft();
  // the cost tile and the list are both downstream of what just changed
  buildResults();
  return true;
}

function persistShopping(){
  if(getSession()) updateSpacePatch({shopping:state.shopping});
  else persistGuestDraft();
}

/* Placeholder rows shaped like the product rows that replace them, so the
   chapter does not grow under the reader while they are looking at it. Lives
   inside #res-upgrades itself: the shopping chapter's header sits in a wrapper
   rather than the chapter, so anything placed higher would not collapse with
   it. */
function showUpgradesSkeleton(){
  const wrap=document.getElementById('res-upgrades');
  if(!wrap) return;
  wrap.setAttribute('aria-busy','true');
  const row=`<li class="sk-prod">
      <span class="skeleton sk-thumb"></span>
      <span class="sk-lines">
        <span class="skeleton skeleton-text long"></span>
        <span class="skeleton skeleton-text short"></span>
      </span>
    </li>`;
  wrap.innerHTML=`<ul class="sk-list" aria-hidden="true">${row.repeat(3)}</ul>`;
}
function showUpgradesFailed(){
  const wrap=document.getElementById('res-upgrades');
  if(!wrap) return;
  wrap.removeAttribute('aria-busy');
  wrap.innerHTML='<p class="load-failed">We could not load the product list just now. '
    + 'The plan above is complete without it. Everything it asks you to do uses what you already own.</p>';
}

export function renderUpgrades(){
  /* "Remove all upgrades" sits outside this list and stays clickable after a
     catalog load failed, when state.shopping was never reconciled (a saved
     plan) or is still null (a fresh one). Rows built from a saved selection
     the catalog never confirmed are the claim this card exists not to make,
     so the failed state stays up until a load succeeds. Clicked while the
     catalog is still loading, there is nothing to remove yet: the skeleton
     stays, and the rows arrive when the load lands. */
  if(catalogFailed()){ showUpgradesFailed(); renderShopping(); return; }
  if(!Array.isArray(state.shopping)){ renderShopping(); return; }
  const needs=activeProductNeeds();
  document.getElementById('res-upgrades').removeAttribute('aria-busy');
  document.getElementById('res-upgrades').innerHTML=needs.map((need,i)=>{
    const sel=state.shopping[i];
    const options=matchProducts(need).filter(m=>m.fit!=='no-fit').slice(0,4);
    const badge=fitBadge(sel.fit, need.type, need);
    const links=searchLinks(need).map(l=>
      `<a href="${escapeHtml(l.url)}" target="_blank" rel="${affiliateRel(l.retailer)}" style="text-decoration:underline">${escapeHtml(l.retailer)}</a>`).join(' · ');
    const img=sel.img
      ?`<img src="${escapeHtml(sel.img)}" alt="" loading="lazy" onerror="this.parentElement.classList.add('noimg');this.remove()">`
      :'';
    /* The picker lives under "Details" while the pick is fine. When the saved
       product is no longer sold it is the first thing the row needs, so it
       moves up beside the notice. */
    const picker=(options.length>1 || (sel.unavailable && options.length))?`
      <label class="field" style="margin:10px 0 0"><span>${sel.unavailable?'Pick another product':'Swap for a different product'}</span>
      <select onchange="pickProduct(${i},this.value)">
        ${sel.unavailable?'<option value="" selected disabled>Choose one</option>':''}${options.map(o=>`<option value="${escapeHtml(o.product.id)}" ${o.product.id===sel.productId?'selected':''}>${escapeHtml(o.product.name.length>60?o.product.name.slice(0,57)+'…':o.product.name)} · $${o.product.price_usd}${o.product.pack>1?' for '+o.product.pack:''}</option>`).join('')}
      </select></label>`:'';
    /* "Listing", not a bare "Checked": the row's first control is the include
       checkbox, and a bare "Checked Jul 2026" two lines under it reads as the
       tick's state. */
    const checkedOn=sel.checkedOn?` <span class="pchecked">Listing checked ${escapeHtml(fmtChecked(sel.checkedOn))}</span>`:'';
    // A set of 2 for a need of 3 is two sets: say so beside the cost it explains.
    const pack=packNote(sel);
    const main=sel.productId?`
      <a class="pname" href="${escapeHtml(withAffiliate(sel.url, sel.retailer))}" target="_blank" rel="${affiliateRel(sel.retailer)}">${escapeHtml(sel.name)}</a>
      <div class="pretail">at ${escapeHtml(sel.retailer)}${badge.txt?` <span class="tag ${badge.cls}">${escapeHtml(badge.txt)}</span>`:''}${pack?` <span class="ppack">${escapeHtml(pack)}</span>`:''}${checkedOn}</div>`:
      /* Status first, then the name: a catalog name is up to 80 characters
         of commas and inch marks, and "…, 2 Pack, Clear is no longer sold"
         lands the verb on the wrong noun. */
      sel.unavailable?`
      <div class="pretail punavailable">No longer sold: <span class="pformer">${escapeHtml(sel.formerName||'the product we suggested')}</span>.${options.length?' Pick another below.':` Search instead: ${links}`}</div>${picker}`:
      `<div class="pretail">No exact match in our catalog. Search: ${links}</div>`;
    return `
    <div class="prod${sel.checked?'':' excluded'}">
      <label class="pcheck"><input type="checkbox" ${sel.checked?'checked':''} onchange="toggleUpgrade(${i})" aria-label="Include ${escapeHtml(TYPE_LABEL[need.type])} in shopping list"></label>
      <span class="pic${img?'':' noimg'}">${img}<span class="pic-ico">${productArt(need.type)}</span></span>
      <div>
        <h3>${need.qty>1?need.qty+' × ':''}${escapeHtml(TYPE_LABEL[need.type])}${
          /* Everything else in this list is what the model recommended from the
             photos. An item the user added in the 3D view must not wear the
             same badge — the plan would be taking credit for their idea, and
             they would have no way to tell the two apart later. */
          need.addedByUser?'<span class="tag">you added this</span>'
            :(need.priority==='high'?'<span class="tag green">recommended</span>':'')}</h3>
        <div class="pwhy">${escapeHtml(need.purpose)}</div>
        ${main}
        <details class="pmore">
          <summary>Details &amp; other options</summary>
          <div class="pmeta">
            <span>${SVG.mapPin} ${escapeHtml(need.targetZone||'Anywhere')}</span>
            ${need.maxDims?`<span>${SVG.ruler} Max ${fmtIn(need.maxDims.w_in, isMetric())}w × ${fmtIn(need.maxDims.h_in, isMetric())}h × ${fmtIn(need.maxDims.d_in, isMetric())}d</span>`:''}
          </div>
          ${sel.unavailable?'':picker}
          ${sel.unavailable&&!options.length?'':`<div class="small muted" style="margin-top:10px">Search instead: ${links}</div>`}
        </details>
      </div>
      <span class="cost">${sel.price_usd!=null?'$'+Math.round(lineCost(sel)):'–'}</span>
    </div>`;
  }).join('');
  renderShopping();
}

export function pickProduct(i, productId){
  const need=activeProductNeeds()[i];
  const m=matchProducts(need).find(x=>x.product.id===productId);
  if(!m) return;
  Object.assign(state.shopping[i],{
    type:need.type,
    productId:m.product.id, name:m.product.name, price_usd:m.product.price_usd, pack:m.product.pack||1,
    url:m.product.url, retailer:m.product.retailer, img:m.product.img||null,
    checkedOn:m.product.checked||null, fit:m.fit,
    dims_in:{...m.product.dims_in}, unavailable:false, formerName:null, formerProductId:null,
  });
  renderUpgrades();
  // The re-render dropped the select that had focus; put it on the row's
  // product link, or its checkbox, so a keyboard reader is not sent to the top.
  const row=document.querySelectorAll('#res-upgrades .prod')[i];
  const next=row&&(row.querySelector('.pname')||row.querySelector('input'));
  if(next) next.focus();
  persistShopping();
}

export function toggleUpgrade(i){
  state.shopping[i].checked=!state.shopping[i].checked;
  document.querySelectorAll('#res-upgrades .prod')[i].classList.toggle('excluded',!state.shopping[i].checked);
  renderShopping();
  persistShopping();
}
/* Tapped while the catalog is still loading, there is nothing to untick yet,
   and the rows that land a moment later would all arrive ticked, undoing the
   tap after a toast that said it was done. The tap is remembered instead and
   honoured when the load lands (or forgotten if the load fails). */
let uncheckAllPending=false;
export function uncheckAllUpgrades(){
  if(!Array.isArray(state.shopping) && !catalogFailed()){
    uncheckAllPending=true;
    toast('Removing all upgrades once the product list loads.');
    return;
  }
  (state.shopping||[]).forEach(s=>{ s.checked=false; });
  renderUpgrades();
  persistShopping();
  toast('All upgrades removed. You’re on the $0 plan.');
}
/* The Cost tile used to print the scenario's own constant — "$0 / $45–85" —
   over a shopping list the app had pre-selected and pre-ticked to $153, on the
   same screen, and adjusting the plan did not move it. The two numbers now come
   from the same place: the products actually ticked. */
export function costLabel(){
  const picked=(state.upgrades ? (state.shopping||[]) : []).filter(s=>s.checked);
  if(!picked.length) return '$0';
  const total=picked.reduce((sum,s)=>sum+(lineCost(s)??0),0);
  const unpriced=picked.some(s=>s.price_usd==null);
  // Both options stay visible: the plan works at $0, and this is what the
  // selected products add to it.
  return '$0 / $'+Math.round(total)+(unpriced?'+':'');
}

function syncCostKpi(){
  const el=document.getElementById('kpi-cost');
  if(el) el.textContent=costLabel();
}

export function renderShopping(){
  syncCostKpi();
  const picked=(state.shopping||[]).filter(s=>s.checked);
  const list=document.getElementById('res-shopping');
  // The count is what goes in the cart: 2 for a need of 3 met by a set of 2.
  list.innerHTML=picked.length?picked.map(s=>{
    const n=packsFor(s.qty, s.pack);
    return `<li><span>${n>1?n+' × ':''}${escapeHtml(s.name)}${s.unavailable?' <span class="muted">(no product yet)</span>':''}</span><span class="qcost">${s.price_usd!=null?'$'+Math.round(lineCost(s)):'–'}</span></li>`;
  }).join(''):
    '<li><span class="muted">No items selected. You’re on the $0 plan.</span></li>';
  const total=picked.reduce((sum,s)=>sum+(lineCost(s)??0),0);
  const unpriced=picked.some(s=>s.price_usd==null);
  document.getElementById('res-shop-total').textContent=(total?'$'+Math.round(total):'$0')+(unpriced?'+':'');
  const asOf=priceAsOf();
  const note=document.getElementById('res-price-asof');
  // Disclosure first, so it reads as conspicuous rather than a footnote.
  if(note) note.textContent=[
    affiliateDisclosure(),
    asOf?`Prices approximate, checked ${fmtChecked(asOf)}. Links open the retailer's page.`:'',
    (state.shopping||[]).some(s=>isIllustration(s.img))?ILLUSTRATION_NOTE:'',
  ].filter(Boolean).join(' ');
}
/* Practical, real tips matched to what each step asks the user to do */
const TIP_RULES=[
  [/expired|duplicate|donate|toss|purge|trash|edit/i,'Use three piles: keep, donate, trash. Set a 10 minute timer. Decisions get faster after the first few items.'],
  [/empty|pull everything|dump|unload|one wall at a time|one zone at a time/i,'Lay a towel or sheet on the floor first and unload onto it. The mess stays contained and easy to sort.'],
  [/group|sort|similar|categor/i,'Do not aim for perfect categories. If two things get used together, store them together. You can refine later.'],
  [/heavy/i,'Keep heavy items between knee and waist height, and slide them along the shelf instead of lifting when you can.'],
  [/label/i,'Masking tape and a marker work as well as a label maker. Label the shelf edge, not the container, so swaps stay easy.'],
  [/basket|bin|container|tray|caddy/i,'Measure shelf depth before assigning a bin, and leave a finger of space so it slides out easily.'],
  [/top shelf|bulk|overflow|up high|rarely/i,'Use the step stool rule: anything you need a stool for should be something you use less than once a month.'],
  [/rod|hang/i,'Hang items by length. Short items together free up the floor or shelf space underneath them.'],
  [/shoe/i,'Store one of each pair toe out and heel out. You see both the front and the size at a glance.'],
  [/fold/i,'Fold on a flat surface, not in the air. Stacks come out even and stay standing.'],
  [/photo/i,'Take it from the same angle as your before photo. The comparison is worth it, and it helps the system stick.'],
  [/coil|cable/i,'Coil each cable around your hand, then clip or tie it. Coiled cables take a quarter of the space.'],
  [/zone|assign|home/i,'Say each zone out loud as you finish it. Naming the spot helps the whole household remember it.'],
];
function tipFor(s){
  const hay=(s.t+' '+(s.w||''));
  for(const [re,tip] of TIP_RULES){ if(re.test(hay)) return tip; }
  return 'Finish one shelf completely before starting the next. Small finished wins keep you going.';
}

/* The things on this level, standing on it.

   They used to be word chips under a title that already said the same words,
   and a chip flagged heavy, chemical, sharp or fragile was shaded with the
   reason in a hover tooltip. Saawan, 12-24: "why is Mayonnaise/mustard jar a
   different look than eggs and bread?" It was glass. A look nobody can read
   is noise, so a hazard is now a word on the thing. Fragile is left out: in a
   fridge it marks half the jars and changes nothing the reader does.

   A row that names no items stands its zone's own words instead. */
const ITEM_FLAG_LABEL={heavy:'heavy',chemical:'chemical',sharp:'sharp'};
function rowThings(m){
  const items=(m.items||[]).filter(it=>it&&it.name);
  return items.length?items:parseZone(m.zone).map(name=>({ name }));
}
function itemsRow(m){
  const items=rowThings(m);
  if(!items.length) return '';
  const figs=items.map(it=>{
    // Medicine carries the chemical flag for the safety rules, but the word on it is its own.
    const flags=(it.flags||[]).filter(f=>ITEM_FLAG_LABEL[f]).map(f=>`<span class="mi-flag">${f==='chemical'&&isMedicine(it.name)?'medicine':ITEM_FLAG_LABEL[f]}</span>`).join('');
    return `<span class="mi" role="listitem"><span class="mi-pic">${itemPicture(it.name, m.surface)}</span><span class="mi-name">${escapeHtml(it.name)}${flags}</span></span>`;
  }).join('');
  /* "Items in this zone", not "identified here": applyCategoryEdits pushes the
     reader's own contents-step taps into these rows (personalize.js), so not
     every thing here was seen in a photo. aria-label needs the role. */
  return `<div class="map-items" role="list" aria-label="Items in this zone">${figs}</div>`;
}

/* ---------- Where things go ---------- */

/* Which wall each row is on, resolved the way the 3D view and the printed
   checklist resolve it, so the three never disagree about whether this plan
   is a room with walls or one unit. The setup card decides when the rows say
   nothing: a walk-in whose rows all came back "Top shelf" is still a walk-in,
   and the report still offers its walls. */
function currentPlacement(map){
  const A=state.ai;
  const archetype=resolveLayout({
    ai:A, setup:state.setup, setupTouched:state.setupTouched, aiFromPhotos:planFromPhotos(),
    scenarioKey:state.space, override:state.arrangement&&state.arrangement.layoutOverride, map,
  }).type;
  return placementFor(map, { layout:A&&A.layout, archetype });
}

/* The rows keyed the way placementFor keys them: a row's own shelfIndex when
   it has one, its position otherwise. The placement lists an index once even
   when two rows share it; both rows are drawn under that one entry, so a plan
   that doubled a shelf index does not lose a row off the report. */
function rowsByIndex(map){
  const by=new Map();
  map.forEach((m,i)=>{
    const idx=Number.isInteger(m.shelfIndex)?m.shelfIndex:i;
    if(!by.has(idx)) by.set(idx,[]);
    by.get(idx).push({ m, i, idx });
  });
  return by;
}

const SAFETY_LABEL={'kid-safe':'kid safe','keep-high':'keep high','lock-or-latch':'lock or latch'};

/* One row of the map, drawn as the shelf it is: its name, the things standing
   on it, and the board (or drawer front, door bin, rod: data-surface). The
   head is the tap target, with the reasons folded beneath, because six rows
   of "why" prose made the chapter a wall of text. The zone title is folded
   too: it repeated the things' own names. The eye row says "Eye level" as a
   tag, since a colour with no word beside it told nobody what it marked. `i`
   is the row's position, which keeps the fold ids unique across wall panels;
   `idx` is its shelf index, the number a step's `rows` points at. */
function shelfRow(m, i, idx, stripWall, part=''){
  const flag=m.safety&&m.safety.flag;
  /* The badge is its own line under the title, not a box inside it. Inline
     in the title, its padding sat outside the line box, so wherever the
     title wrapped (every phone) the badge was drawn over the line above:
     "Dog food bins · Dental chews" read through a "lock or latch" box. */
  const badge=flag?`<span class="tag safety-tag ${flag==='kid-safe'?'green':'warn'}">${SAFETY_LABEL[flag]}</span>`:'';
  const safetyWhy=(m.safety&&m.safety.why)?`<div class="why">${SVG.shield}<span>${escapeHtml(m.safety.why)}</span></div>`:'';
  // Under a wall tab the wall is said already, so "Back wall: eye level" reads "Eye level".
  // So is a unit's part: "Left door: top bin" under "Left door" reads "Top bin".
  const full=String(m.lv||'');
  const cut=part&&full.toLowerCase().startsWith(part.toLowerCase()+':');
  const rest=cut?full.slice(part.length+1).trim():'';
  const lv=rest?rest.charAt(0).toUpperCase()+rest.slice(1):stripWall?levelLabel(full):full;
  /* The eye row says "Eye level" once. Every template names that row's level
     "eye level" already, so there the level itself becomes the mark (icon and
     word); a model row called something else gets the mark beside its titles. */
  const eyeLevel=!!m.eye&&/^eye level$/i.test(lv);
  const eyeWords=eyeMarkFor(m)&&!eyeLevel;
  return `
    <div class="shelf${m.eye?' eye':''}" data-row="${idx}" data-surface="${escapeHtml(m.surface||'shelf')}">
      <button type="button" class="shelf-head" aria-expanded="false" aria-controls="shelf-why-${i}">
        <span class="shelf-titles">
          <span class="lv${eyeLevel?' eye-mark':''}">${eyeLevel?SVG.eye:''}${escapeHtml(lv)}</span>
          ${badge}
        </span>
        ${eyeWords?`<span class="eye-mark">${SVG.eye}Eye level</span>`:''}
        <span class="shelf-chev" aria-hidden="true"></span>
      </button>
      ${itemsRow(m)}
      <div class="shelf-why" id="shelf-why-${i}" hidden>
        <div class="zone">${escapeHtml(m.zone)}</div>
        <div class="why">${ICON.why}<span>${escapeHtml(m.why)}</span></div>${safetyWhy}
      </div>
    </div>`;
}

/* The outline beside the tabs is the room seen from above: the floor is the
   inner rect, each wall a stroke along its edge, the front wall broken where
   the door is. Only the walls the plan has are drawn, so an L-shaped run
   shows two strokes and a U three. The selected wall's stroke takes the
   accent; "Other" is not a wall and lights nothing. */
const OUTLINE_PATH={ left:'M12 40 V10', back:'M12 10 H52', right:'M52 10 V40', front:'M12 40 H24 M40 40 H52' };
function wallOutline(walls){
  const has=new Set(walls.map(w=>w.id));
  return `<svg class="wall-outline" viewBox="0 0 64 48" aria-hidden="true" focusable="false">`
    +`<rect class="wo-floor" data-wall="floor" x="12" y="10" width="40" height="30" rx="3"/>`
    +Object.keys(OUTLINE_PATH).filter(id=>has.has(id)).map(id=>`<path class="wo-wall" data-wall="${id}" d="${OUTLINE_PATH[id]}"/>`).join('')
    +'</svg>';
}

function selectWall(wrap, id, { focus=false }={}){
  wrap.querySelectorAll('.wall-tabs [role=tab]').forEach(t=>{
    const on=t.getAttribute('data-wall')===id;
    t.setAttribute('aria-selected', on?'true':'false');
    t.setAttribute('tabindex', on?'0':'-1');
    if(on&&focus) t.focus();
  });
  wrap.querySelectorAll('.wall-panel').forEach(p=>{ p.hidden=(p.id!=='map-wall-'+id); });
  wrap.querySelectorAll('.wall-outline [data-wall]').forEach(el=>el.classList.toggle('on', el.getAttribute('data-wall')===id));
}

/* The map. A unit's rows stack in map order. A room's rows sit under one tab
   per wall, every panel kept in the DOM with all but the selected one hidden,
   so the printed plan can unfold them all. The listeners are properties on
   the container: buildResults runs on every change to the plan, and a
   handler added each time would fire once per render. */
function renderMap(map, placement){
  const wrap=document.getElementById('res-map'); if(!wrap) return;
  wrap.dataset.space=state.space||state.sharedSpaceId||'';
  const walls=placement.walls;
  const tabbed=placement.kind==='room'&&walls.length>=2;
  const parts=!tabbed&&placement.parts&&placement.parts.length?placement.parts:null;
  if(parts){
    // A unit the plan divided into parts (a fridge's shelves, drawers, doors
    // and freezer) lists its rows under those names, in the plan's order.
    const by=rowsByIndex(map);
    /* Doors stand open either side of the body, the way the unit looks with
       its owner in front of it. The page keeps the plan's order; only the
       columns move, and a phone puts the doors under the body. */
    const isDoor=g=>g.rows.length>0&&g.rows.every(idx=>(by.get(idx)||[]).every(r=>r.m.surface==='door'));
    const side=g=>!isDoor(g)?'body':/right/i.test(g.id+' '+g.label)?'right':'left';
    const sides=new Set(parts.map(side));
    const col=(name)=>parts.filter(g=>side(g)===name).map(g=>`<section class="unit-part"><h3 class="map-part">${escapeHtml(g.label)}</h3><div class="unit">${
      g.rows.flatMap(idx=>(by.get(idx)||[]).map(r=>shelfRow(r.m, r.i, idx, false, g.label))).join('')}</div></section>`).join('');
    wrap.innerHTML=`<div class="open-unit${sides.has('left')?' has-left':''}${sides.has('right')?' has-right':''}">${
      ['body','left','right'].filter(n=>sides.has(n)).map(n=>`<div class="unit-${n}">${col(n)}</div>`).join('')}</div>`;
  }else if(!tabbed){
    wrap.innerHTML=`<div class="unit">${map.map((m,i)=>shelfRow(m, i, Number.isInteger(m.shelfIndex)?m.shelfIndex:i, false)).join('')}</div>`;
  }else{
    const by=rowsByIndex(map);
    const tabs=walls.map((w,k)=>`<button type="button" role="tab" id="wall-tab-${w.id}" data-wall="${w.id}" aria-selected="${k?'false':'true'}" aria-controls="map-wall-${w.id}" tabindex="${k?'-1':'0'}">${escapeHtml(w.label)}</button>`).join('');
    const panels=walls.map((w,k)=>`<div id="map-wall-${w.id}" class="wall-panel" role="tabpanel" aria-labelledby="wall-tab-${w.id}" data-label="${escapeHtml(w.label)}"${k?' hidden':''}><div class="unit">${
      w.rows.flatMap(idx=>(by.get(idx)||[]).map(r=>shelfRow(r.m, r.i, idx, true))).join('')}</div></div>`).join('');
    wrap.innerHTML=`<div class="wall-nav"><div id="res-wall-tabs" class="wall-tabs" role="tablist" aria-label="Walls">${tabs}</div>${wallOutline(walls)}</div>${panels}`;
    selectWall(wrap, walls[0].id);
  }
  wrap.onclick=(e)=>{
    // A tap on the things opens the shelf as well; the head is the button a
    // keyboard and a screen reader use.
    const stood=e.target.closest('.map-items');
    const head=e.target.closest('.shelf-head')||(stood&&stood.closest('.shelf').querySelector('.shelf-head'));
    if(head){
      const open=head.getAttribute('aria-expanded')!=='true';
      head.setAttribute('aria-expanded', open?'true':'false');
      const why=document.getElementById(head.getAttribute('aria-controls'));
      if(why) why.hidden=!open;
      return;
    }
    const tab=e.target.closest('.wall-tabs [role=tab]');
    if(tab) selectWall(wrap, tab.getAttribute('data-wall'));
  };
  // Arrow keys walk the tabs and wrap; Home and End jump. Focus follows the selection.
  wrap.onkeydown=(e)=>{
    const tab=e.target.closest('.wall-tabs [role=tab]');
    if(!tab) return;
    const tabs=[...wrap.querySelectorAll('.wall-tabs [role=tab]')];
    const i=tabs.indexOf(tab);
    let n=-1;
    if(e.key==='ArrowRight') n=(i+1)%tabs.length;
    else if(e.key==='ArrowLeft') n=(i-1+tabs.length)%tabs.length;
    else if(e.key==='Home') n=0;
    else if(e.key==='End') n=tabs.length-1;
    if(n<0) return;
    e.preventDefault();
    selectWall(wrap, tabs[n].getAttribute('data-wall'), { focus:true });
  };
}

/* The safety section said "based on what you told us about kids, pets, and
   reach" for a two-adult household whose only notes were about raw meat
   (audit 11-24). It names only what the user actually told us. */
export function safetyIntro(h=state.household, shared=!!state.shareView){
  const told=[];
  if(!shared && h){
    if((h.kids && h.kids.present==='yes') || h.kidCount>0) told.push('kids');
    if((h.pets && h.pets.present==='yes') || h.petCount>0) told.push('pets');
    if(Array.isArray(h.mobility) && h.mobility.length) told.push('reach');
  }
  const list=told.length>1 ? told.slice(0,-1).join(', ')+' and '+told[told.length-1] : told[0];
  return list
    ? `The notes below are placements chosen for safety, based on what you told us about ${list}. The plan already follows them.`
    : 'The notes below are placements chosen for safety. The plan already follows them.';
}

/* "Also in your photo". The analysis saw a stand mixer, the contents list
   never said appliances, and the plan went out without it and said nothing.
   Each entry here is a chip, one tap from a place on the map, and once some
   are in, the plan can be rebuilt around them. The block is the owner's to
   act on, so a share view never shows it. */
function renderSpotted(A){
  const wrap=document.getElementById('res-spotted'); if(!wrap) return;
  const chips=wrap.querySelector('.spotted-chips');
  const rebuild=wrap.querySelector('.spot-rebuild');
  const list=(!state.shareView&&A&&Array.isArray(A.spotted))?A.spotted:[];
  if(!list.length){
    wrap.classList.add('hide');
    if(chips) chips.innerHTML='';
    if(rebuild) rebuild.classList.add('hide');
    return;
  }
  const photos=planFromPhotos();
  const h=wrap.querySelector('.spotted-h');
  if(h) h.textContent=photos?'Also in your photo':'Not in your list';
  const sub=wrap.querySelector('.spotted-sub');
  if(sub) sub.textContent=photos
    ? 'We saw these, but your list left them out. Tap one to give it a place in the plan.'
    : 'Your answers left these out. Tap one to put it back in the plan.';
  if(chips) chips.innerHTML=list.map((e,i)=>
    `<button type="button" class="chip spot-chip${e.included?' sel':''}" aria-pressed="${e.included?'true':'false'}" data-spot="${i}">${e.included?'✓ ':'+ '}${escapeHtml(e.name)}</button>`).join('');
  // Rebuilding re-runs the analysis, which a demo plan never had.
  /* Rebuilding re-runs the analysis with the photos, and the photos live
     only in memory: after a reload or a reopened space there are none, and
     a rebuild would quietly replace this plan with the built-in fallback and
     save it. So the button needs a photo plan, an included item, and media. */
  const media=(state.uploadedFiles||[]).length>0||!!state.uploadedVideo;
  if(rebuild) rebuild.classList.toggle('hide', !(photos&&media&&listGrewFromSpotted&&list.some(e=>e.included)));
  wrap.classList.remove('hide');
  wrap.onclick=(e)=>{
    const chip=e.target.closest('.spot-chip');
    if(chip){
      // Including is one way; a pressed chip has nothing left to do.
      if(chip.getAttribute('aria-pressed')!=='true') includeSpottedItem(Number(chip.getAttribute('data-spot')));
      return;
    }
    if(e.target.closest('.spot-rebuild')) retryAnalysis();
  };
}

/* Put spotted[i] into the plan and redraw. includeSpotted (personalize.js)
   makes the plan edit; this adds the matching chip to the wizard's own list,
   which is the list the contents step and applyCategoryEdits read, keeps the
   checklist's ticks across the re-render, and saves the plan. */
/* Whether an included item has grown the contents list this session. The
   rebuild re-runs the analysis with that list as its scope, so until a chip
   has been added it would only repeat the plan it is offered on. */
let listGrewFromSpotted=false;
export function includeSpottedItem(i){
  if(!state.ai) return;
  const cfg=SPACE_CFG[state.space]||SPACE_CFG.pantry;
  const offered=optionsForHousehold(cfg.categories, state.household);
  const done=Array.isArray(state.stepDone)?state.stepDone.slice():null;
  includeSpotted(state.ai, i, offered, { archetype:currentArchetype() });
  for(const c of state.ai.cats||[]) if(!state.cats.includes(c)){ state.cats.push(c); listGrewFromSpotted=true; }
  state.catsTouched=true;
  /* The rebuild redraws the map and the chips, so the wall the reader had
     open and the chip they pressed are put back afterwards; without that,
     focus fell to the top of the page and the map jumped to the first wall
     while the item landed on a hidden one. */
  const mapWrap=document.getElementById('res-map');
  const openTab=mapWrap&&mapWrap.querySelector('.wall-tabs [role=tab][aria-selected="true"]');
  const wallId=openTab?openTab.getAttribute('data-wall'):null;
  buildResults();
  if(done) applySavedProgress(done);
  if(wallId&&mapWrap.querySelector(`.wall-tabs [role=tab][data-wall="${wallId}"]`)) selectWall(mapWrap, wallId);
  const chip=document.querySelector(`#res-spotted .spot-chip[data-spot="${i}"]`);
  if(chip) chip.focus();
  if(getSession()) updateSpacePatch({ plan: state.ai }); else persistGuestDraft();
}

/* The plan's own cupboard, drawn the way the landing page draws Figure 1: an
   inked elevation, one shelf per level of the map, the zone printed on the
   shelf and a few glyphs standing in for what lives there. It ships as an
   <img>, so the plate's colours are written in by hand rather than taken
   from the stylesheet. */
/* The plate's colours, read from the stylesheet at draw time so a change to
   css/tokens.css reaches this drawing too. The fallbacks only matter if the
   tokens are missing, which the design tests do not allow; those tests also
   hold each fallback to its token's sRGB hex. */
function plate(){
  const cs=getComputedStyle(document.documentElement);
  const v=(name,fb)=>(cs.getPropertyValue(name)||'').trim()||fb;
  return { ink:v('--draw','#4d473f'), spot:v('--spot','#23201c'), tint:v('--tint','#ece5db'), tint2:v('--tint-2','#e4e9d3'),
    sheet:v('--stock','#fbf9f5') };
}
const EL_GLYPHS={
  jar:'<path d="M6 8h20v34a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4Z"/><path d="M4 8h24M8 3h16v5H8z"/><path d="M11 20h10" class="l"/>',
  can:'<rect x="3" y="4" width="22" height="30"/><path d="M3 9h22M3 29h22"/>',
  box:'<rect x="3" y="3" width="40" height="66"/><path d="M3 14h40"/><path d="M10 30h26M10 40h18" class="l"/>',
  bottle:'<path d="M8 3h8v9l5 8v40a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V20l5-8Z"/><path d="M7 32h10M7 40h10" class="l"/>',
  bag:'<path d="M6 12l4-8h24l4 8v34a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4Z"/><path d="M6 12h32"/><path d="M14 26h16M14 34h10" class="l"/>',
  bin:'<path d="M4 8h108l-6 42H10Z"/><path d="M4 8h108"/><path d="M44 30h28" class="l"/>',
};
const EL_SIZE={jar:[32,46],can:[28,36],box:[46,72],bottle:[24,64],bag:[44,52],bin:[116,54]};
const EL_ROWS=[['bag','box','bottle','bag'],['jar','jar','can','can','bag','bottle'],['bin','jar','jar','bottle'],['bin','bin','bag'],['box','box','bag','can'],['bin','jar','bag']];
/* What stands on the drawing's shelves, by space. Every space used to get the
   pantry's bags and cans, so a fridge's freezer and a closet's shelf showed
   flour sacks. A fridge holds cartons, bottles, jars and bins; spaces of
   gear hold boxes and bins; a vanity holds bottles and jars. */
const EL_ROWS_BY_SPACE={
  fridge:[['box','bottle','jar','bottle'],['bin','jar','box'],['bottle','box','can','can'],['bin','bin'],['jar','jar','bottle','box'],['bin','box']],
  bathroom:[['bottle','jar','bottle'],['bin','bottle','jar'],['jar','bottle','bottle','jar'],['bin','bin']],
  closet:[['box','box','bin'],['bin','box'],['box','bin','box']],
  dresser:[['box','box','bin'],['bin','box'],['box','bin','box']],
  linen:[['box','box','bin'],['bin','box'],['box','bin','box']],
  garage:[['box','bin','box'],['bin','bin'],['box','box','bin']],
  workbench:[['box','jar','jar','box'],['bin','box'],['jar','box','bin']],
  drawers:[['bin','bin'],['bin','box','bin'],['bin','bin']],
};

/* Words wrapped to a width in characters, at most two lines: a long zone
   gets a second line rather than an ellipsis. Angle brackets and ampersands
   go, because the text is written straight into SVG markup. */
function zoneLines(text, max){
  const words=String(text||'').replace(/[<>&]/g,'').split(/\s+/);
  const lines=[]; let cur='';
  /* A line that wraps on a separator would start with "· Spare" or end
     with "bedding,"; the separators belong between words, not at the ends. */
  const tidy=l=>l.trim().replace(/^[·,;:\s]+|[·,;:\s]+$/g,'');
  words.forEach(w=>{ if((cur+' '+w).trim().length>max){ lines.push(tidy(cur)); cur=w; } else cur=(cur+' '+w); });
  if(tidy(cur)) lines.push(tidy(cur));
  const kept=lines.filter(Boolean);
  // Two lines is the room; what does not fit is marked cut rather than dropped in silence.
  if(kept.length>2) kept[1]=kept[1]+'…';
  return kept.slice(0,2);
}

/* The glyphs standing on one shelf, left to right until the shelf is full. */
function shelfGlyphs(rowI, x0, x1, base, scale, sets=EL_ROWS){
  let out='', x=x0;
  // A shelf too short for a legible glyph keeps its zone name and nothing else.
  if(scale<0.3) return out;
  sets[rowI%sets.length].forEach(k=>{
    const [w,h]=EL_SIZE[k]; const gw=w*scale, gh=h*scale;
    if(x+gw>x1) return;
    out+=`<g class="g" transform="translate(${x} ${base-gh-4}) scale(${scale})">${EL_GLYPHS[k]}</g>`;
    x+=gw+10;
  });
  return out;
}

function elevationStyle({ ink, spot, sheet }){
  return `<style>.c{fill:none;stroke:${ink};stroke-width:2.5;stroke-linejoin:round}.o{stroke-width:3}.g{fill:${sheet};stroke:${ink};stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}.g .l{stroke:${spot};stroke-width:2.6}`
    +`.z{font:700 18px Archivo,Helvetica,Arial,sans-serif;letter-spacing:0;fill:${ink}}.zs{font-size:16px}.cap{font:600 13px Archivo,Helvetica,Arial,sans-serif;fill:${ink}}.e{fill:${spot}}</style>`;
}

/* The hero. A unit is one case, one shelf per zone. A room is one case per
   wall, side by side, because a walk-in drawn as a single tall cupboard
   said nothing about which wall a zone was on. */
function planElevationSvg(map, placement){
  const P=plate();
  P.items=EL_ROWS_BY_SPACE[state.space||state.sharedSpaceId]||EL_ROWS;
  const rows=map||[];
  const cases=(placement&&placement.kind==='room')
    ? placement.walls.filter(w=>w.id!=='floor'&&w.id!=='other') : [];
  if(cases.length) return roomElevation(rows, placement, cases, P);
  /* A unit the plan divided into parts draws one case per part, so a
     twelve-zone fridge shows every zone under Fridge shelves, Drawers, Doors
     and Freezer instead of its first six in one tall cupboard. */
  const parts=placement&&placement.kind==='unit'&&Array.isArray(placement.parts)?placement.parts.slice(0,4):[];
  if(parts.length>=2) return roomElevation(rows, { walls:[] }, parts, P);
  return unitElevation(rows, P);
}

function unitElevation(map, P){
  const { tint2:EL_TINT2, sheet:EL_SHEET }=P;
  /* Every zone is drawn: a seven-shelf reach-in pantry lost its floor here
     when the drawing stopped at six. Past seven the plate grows taller
     instead of the shelves growing too thin to name. */
  const rows=(map||[]).slice(0,LEVELS_MAX); const n=Math.max(rows.length,2);
  const W=760, top=24, left=30, caseW=700, shelfH=Math.max(60,Math.round(440/n)), H=top+shelfH*n+26;
  let out=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="An elevation of the plan: one shelf per zone">`
    +elevationStyle(P);
  // Each shelf is the plain sheet clipped to the rounded case, and only the
  // eye-level shelf takes the faint olive; the shelf lines and zone names
  // separate the rest (pastel fields per shelf went with stage 3, 11-24).
  out+=`<defs><clipPath id="cx"><rect x="${left+1}" y="${top+1}" width="${caseW-2}" height="${shelfH*n-2}" rx="19"/></clipPath></defs><g clip-path="url(#cx)">`;
  rows.forEach((m,i)=>{ out+=`<rect x="${left}" y="${top+shelfH*i}" width="${caseW}" height="${shelfH}" fill="${m.eye?EL_TINT2:EL_SHEET}"/>`; });
  out+='</g>';
  out+=`<rect class="c o" x="${left}" y="${top}" width="${caseW}" height="${shelfH*n}" rx="20"/>`;
  rows.forEach((m,i)=>{
    const base=top+shelfH*(i+1);
    if(i<n-1) out+=`<line class="c" x1="${left}" y1="${base}" x2="${left+caseW}" y2="${base}"/>`;
    // The zone is printed along the top of its shelf, full width, so nothing
    // is cut off; a long name gets a second line rather than an ellipsis.
    const lines=zoneLines(m.zone||m.lv, 52);
    const scale=Math.min(1.2,(shelfH-34-(lines.length>1?16:0))/72);
    out+=shelfGlyphs(i, left+22, left+caseW-24, base, scale, P.items);
    lines.forEach((ln,li)=>{
      out+=`<text class="z${m.eye?' e':''}" x="${left+14}" y="${top+shelfH*i+24+li*18}">${ln}</text>`;
    });
  });
  return out+'</svg>';
}

/* A room: one case per wall in wall order, the back wall widest because it
   is the one you face walking in. Every case is the same height so the
   walls read as one room, and each case's rows share that height between
   them, stacked by tier. A floor zone runs under the cases as a strip. Rows
   the placement could not put on a wall are drawn in the back case after its
   own, since a row with no wall still has to be somewhere. */
function roomElevation(rows, placement, cases, P){
  const { tint:EL_TINT, tint2:EL_TINT2, sheet:EL_SHEET }=P;
  const by=rowsByIndex(rows);
  const rowFor=idx=>(by.get(idx)||[]).map(r=>r.m)[0];
  const host=cases.find(w=>w.id==='back')||cases[0];
  const other=placement.walls.find(w=>w.id==='other');
  const perCase=cases.map(w=>{
    const idxs=(w===host&&other)?w.rows.concat(other.rows):w.rows;
    return idxs.map(rowFor).filter(Boolean);
  });
  const maxRows=Math.max(1, ...perCase.map(r=>r.length));
  const shelfH=Math.max(50,Math.round(400/maxRows)), caseH=shelfH*maxRows;
  const W=760, top=24, left=30, bandW=700, gap=15;
  const n=cases.length;
  const backAt=cases.findIndex(w=>w.id==='back');
  const wideAt=backAt>=0?backAt:Math.min(1,n-1);
  const widths=n===1?[bandW]
    :n===2?cases.map((w,k)=>k===wideAt?385:300)
    :n===3?cases.map((w,k)=>k===wideAt?330:170)
    :cases.map(()=>Math.floor((bandW-gap*(n-1))/n));
  const floor=placement.walls.find(w=>w.id==='floor');
  const floorRow=floor?rowFor(floor.rows[0]):null;
  const captionY=top+caseH+20;
  const floorY=captionY+12;
  const H=(floorRow?floorY+34:captionY)+22;
  let out=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="An elevation of the plan: one case per wall">`
    +elevationStyle(P);
  let cx=left;
  cases.forEach((w,k)=>{
    const cw=widths[k], rs=perCase[k], rowH=caseH/rs.length;
    out+=`<defs><clipPath id="cx${k}"><rect x="${cx+1}" y="${top+1}" width="${cw-2}" height="${caseH-2}" rx="19"/></clipPath></defs><g clip-path="url(#cx${k})">`;
    rs.forEach((m,i)=>{ out+=`<rect x="${cx}" y="${top+rowH*i}" width="${cw}" height="${rowH}" fill="${m.eye?EL_TINT2:EL_SHEET}"/>`; });
    out+='</g>';
    out+=`<rect class="c o" x="${cx}" y="${top}" width="${cw}" height="${caseH}" rx="20"/>`;
    rs.forEach((m,i)=>{
      const y0=top+rowH*i, base=y0+rowH;
      if(i<rs.length-1) out+=`<line class="c" x1="${cx}" y1="${base}" x2="${cx+cw}" y2="${base}"/>`;
      // 16px type at about 8.8px a character: a line fills its case and no more.
      const max=Math.min(cw>200?44:26, Math.floor((cw-28)/8.8));
      const lines=zoneLines(m.zone||m.lv, max);
      const scale=Math.min(1.2,(rowH-30-(lines.length>1?14:0))/72);
      out+=shelfGlyphs(i, cx+16, cx+cw-16, base, scale, P.items);
      lines.forEach((ln,li)=>{ out+=`<text class="z zs${m.eye?' e':''}" x="${cx+12}" y="${y0+20+li*17}">${ln}</text>`; });
    });
    out+=`<text class="cap" x="${cx+cw/2}" y="${captionY}" text-anchor="middle">${String(w.label).replace(/[<>&]/g,'')}</text>`;
    cx+=cw+gap;
  });
  if(floorRow){
    out+=`<rect x="${left}" y="${floorY}" width="${bandW}" height="34" rx="10" fill="${EL_TINT}"/>`
      +`<rect class="c" x="${left}" y="${floorY}" width="${bandW}" height="34" rx="10"/>`
      +`<text class="z zs" x="${left+14}" y="${floorY+22}">${zoneLines('Floor · '+(floorRow.zone||floorRow.lv||''), 80)[0]||''}</text>`;
  }
  return out+'</svg>';
}

/* ---------- Animated step illustrations ----------
   Each step gets a small looping motion graphic matched to what the step asks
   for, so the checklist reads at a glance. Classification lives in
   stepMedia.js so the produced-clip pipeline and these fallback scenes can
   never disagree; these inline SVGs are the spec the real clips must match,
   and the runtime fallback whenever a clip isn't produced yet.

   A scene is three things, and it used to be one. stepMedia already derives a
   MOTIF from the space (shelves, drawers, a closet rail, a garage bench) and a
   GLYPH from the step's own words (a can, a jar, a hanger, a tool) — that
   triple is the media key the produced clips are named for. The SVG fallback
   threw two thirds of it away and keyed on the action alone, so "Sort items
   into categories" was the same four circles in a pantry and in a garage, and
   the two steps either side of it in one plan were the same picture with a
   different caption. The furniture and the item are what make a step look like
   YOUR step, and both were already computed.

   So: a motif backdrop, drawn quiet, and the moving pieces built from the
   step's glyph. Same 48-unit box, same class names on the animated parts, so
   the keyframes in components.css keep working. */
const A_WRAP=(cls,inner)=>`<svg class="sa sa-${cls}" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

/* Each glyph is drawn around its own bottom-centre so a scene can stand one on
   a surface by translating alone. 10 units tall: legible at 78px, still legible
   at the 68px the phone breakpoint uses. */
const GLYPH_ART={
  can:`<rect x="-4" y="-10" width="8" height="10" rx="1.5"/><path d="M-4 -7.2h8"/>`,
  jar:`<path d="M-4 -8v5.5a2.5 2.5 0 0 0 2.5 2.5h3a2.5 2.5 0 0 0 2.5-2.5V-8z"/><rect x="-3" y="-11" width="6" height="3" rx="1"/>`,
  bottle:`<path d="M-3 -7.5v5a2.5 2.5 0 0 0 2.5 2.5h1a2.5 2.5 0 0 0 2.5-2.5v-5z"/><path d="M-1.2 -7.5v-3.5h2.4v3.5"/>`,
  bag:`<path d="M-4.5 0l1.2-8h6.6l1.2 8z"/><path d="M-2 -8a2 2 0 0 1 4 0"/>`,
  plate:`<circle cx="0" cy="-5" r="5"/><circle cx="0" cy="-5" r="1.8"/>`,
  utensil:`<path d="M-2.5 0v-6.5"/><path d="M-2.5 -6.5v-4M-4.5 -10.5v3M-0.5 -10.5v3"/><path d="M2.5 0v-4"/><path d="M2.5 -4a2.2 2.2 0 0 0 0-6.5 2.2 2.2 0 0 0 0 6.5z"/>`,
  tool:`<path d="M0 0v-6"/><path d="M-4.5 -10.5h9v4h-9z"/>`,
  tote:`<rect x="-5" y="-8" width="10" height="8" rx="1.5"/><path d="M-2 -8v-2.5h4V-8"/>`,
  towel:`<rect x="-4" y="-9.5" width="8" height="9.5" rx="1.5"/><path d="M-4 -6h8"/>`,
  foldedclothes:`<rect x="-5" y="-4.5" width="10" height="4.5" rx="1.5"/><rect x="-5" y="-10" width="10" height="5" rx="1.5"/>`,
  shoe:`<path d="M-5.5 0v-2.5l3.5-1.5 2-3.5h1.6l.9 4 3 1.5V0z"/>`,
  hanger:`<path d="M0 -11.5v1.6"/><path d="M-5.5 -6l5.5-4.4 5.5 4.4z"/><rect x="-5" y="-5.5" width="10" height="5.5" rx="1.2"/>`,
  // fridge food: dairy and juice, produce, leftovers and meals, meat
  carton:`<path d="M-3.5 0v-6.5l1.7-2.5h3.6l1.7 2.5V0z"/><path d="M-3.5 -6.5h7M-1.2 -9v-1.5h2.4V-9"/>`,
  produce:`<path d="M0 -7.2c-1.5-1.2-5-1.2-5 2.4 0 2.7 2 4.8 3.5 4.8.6 0 1-.3 1.5-.3s.9.3 1.5.3c1.5 0 3.5-2.1 3.5-4.8 0-3.6-3.5-3.6-5-2.4z"/><path d="M0 -7.2v-2.3M.4 -8.8c1-1.5 2.6-1.7 3.5-1.2-.8 1.4-2.3 1.7-3.5 1.2z"/>`,
  leftovers:`<path d="M-5 -4.5l.6 3.4a1.3 1.3 0 0 0 1.3 1.1h6.2a1.3 1.3 0 0 0 1.3-1.1l.6-3.4"/><rect x="-6" y="-7" width="12" height="2.5" rx="1"/><path d="M-2 -8.5h4"/>`,
  meat:`<path d="M-1.1 -1.9c-2.3 1.2-5.3.3-5.4-2.3-.1-2.7 2.6-4.5 5-3.4 1.6.7 2.2 2.2 1.9 3.6z"/><path d="M.4 -4l3 2.8"/><circle cx="4.3" cy="-1.9" r="1.1"/><circle cx="3.3" cy="-.3" r="1.1"/>`,
};
/* Position and animation are separate elements on purpose: a CSS `transform`
   in a keyframe REPLACES the transform attribute, so animating the same node
   that carries translate(x y) would fling it to the origin mid-loop. */
const G=(glyph,x,y,cls='')=>`<g transform="translate(${x} ${y})"><g class="sa-it${cls?' '+cls:''}">${GLYPH_ART[glyph]||GLYPH_ART.tote}</g></g>`;
const GS=(glyph,x,y,scale)=>`<g transform="translate(${x} ${y}) scale(${scale})"><g class="sa-it">${GLYPH_ART[glyph]||GLYPH_ART.tote}</g></g>`;

/* The furniture. Every motif puts its working surface at y=41 so the scenes
   below can place an item the same way whatever space they are staged in;
   what differs is what stands above and behind it. */
/* A hanger drawn downward from the rod it hangs on, rather than upward from a
   surface it stands on — the one glyph whose anchor is its top. */
const HANGER_DOWN=`<path d="M0 3v2.2"/><path class="hg-bar" d="M-6.5 10l6.5-4.8 6.5 4.8z"/><rect class="hg-body" x="-5" y="11.5" width="10" height="11" rx="1.5"/>`;

/* A fridge, a kitchen cabinet and a vanity drew the open bookcase, and a
   drawer step drew things standing in front of closed drawers. The drawer
   bank's bottom drawer now stands open (its front is the line items stand
   on), and the other three have furniture of their own. */
const MOTIF_ART={
  shelves:`<g class="sa-fx"><path d="M5 41h38M5 22h38"/><path d="M7.5 41V12M40.5 41V12"/></g>`,
  drawers:`<g class="sa-fx"><path d="M3 4h42"/><rect x="8" y="7" width="32" height="8" rx="2"/><rect x="8" y="18" width="32" height="8" rx="2"/><path d="M20 11h8M20 22h8"/><path d="M9 33h30M9 33l-3.5 8M39 33l3.5 8"/><rect x="5" y="41" width="38" height="5.5" rx="1.5"/></g>`,
  fridge:`<g class="sa-fx"><rect x="5" y="3" width="36" height="43" rx="5"/><path d="M5 22h36M5 41h36"/><path d="M41 6l4 2v31l-4 2"/><path d="M42.5 17h2M42.5 30h2"/></g>`,
  cabinet:`<g class="sa-fx"><rect x="7" y="5" width="34" height="36" rx="2"/><path d="M7 22h34"/><rect x="2" y="5" width="3.5" height="36" rx="1"/><rect x="42.5" y="5" width="3.5" height="36" rx="1"/></g>`,
  undersink:`<g class="sa-fx"><path d="M3 6h42"/><path d="M6 6v38M42 6v38M6 41h36"/><path d="M24 6v6a3 3 0 0 0 6 0v-2"/><rect x="1.5" y="8" width="3" height="33" rx="1"/><rect x="43.5" y="8" width="3" height="33" rx="1"/></g>`,
  rail:`<g class="sa-fx"><path d="M5 41h38"/><path d="M7 13h34"/><path d="M9 13V9.5M39 13V9.5"/></g>`,
  bench:`<g class="sa-fx"><path d="M5 41h38"/><path d="M9 41v5M39 41v5"/><rect x="11" y="7" width="26" height="12" rx="1.5"/><path d="M16 11h1M22 11h1M28 11h1M34 11h1M16 15.5h1M22 15.5h1M28 15.5h1M34 15.5h1"/></g>`,
};

/* One entry per action in stepMedia's ACTIONS. Each returns the moving layer
   for that action, built from this step's glyph. */
const SCENES={
  // items leave the shelf and are gone — the inverse of `stock`
  purge:(g)=>`${G(g,13,40,'d1')}${G(g,24,40,'d2')}${G(g,35,40,'d3')}`,
  // everything comes off, all at once, before the work starts
  unload:(g)=>`${G(g,16,40,'u1')}${G(g,32,40,'u2')}`,
  wipe:()=>`<rect class="w-dust" x="9" y="34.5" width="30" height="6" rx="2"/><g class="w-pad"><rect x="7" y="26" width="12" height="7.5" rx="3"/></g>`,
  label:(g)=>`${G(g,24,40)}<g class="l-tag"><rect x="16" y="18" width="16" height="9.5" rx="2"/><path class="l-line" d="M20 22.8h8"/></g>`,
  // hang draws its own rod: a hanging step is about the rail even in a room
  // whose motif is shelves.
  hang:()=>`<g class="sa-fx"><path d="M5 12h38"/></g>
    <g transform="translate(17 12)"><g class="h1">${HANGER_DOWN}</g></g>
    <g transform="translate(32 12)"><g class="h2">${HANGER_DOWN}</g></g>`,
  fold:()=>`<rect x="14" y="30" width="20" height="10" rx="2"/><rect class="f-flap" x="14" y="19" width="20" height="11" rx="2"/>`,
  photo:()=>`<rect x="10" y="15" width="28" height="21" rx="4"/><circle cx="24" cy="26" r="6"/><path d="M19 15l2.2-3.5h5.6L29 15"/><circle class="p-flash" cx="24" cy="26" r="3"/>`,
  // things going INTO something that holds them
  contain:(g)=>`<path class="cn-bin" d="M12.5 28h23l-2.4 12.2a2.5 2.5 0 0 1-2.5 2H17.4a2.5 2.5 0 0 1-2.5-2z"/>${G(g,19,24,'c1')}${G(g,30,22,'c2')}`,
  moveUp:(g)=>`${G(g,20,40,'m-box')}<path class="m-arrow" d="M36 36V24M32 28l4-4 4 4"/>`,
  moveDown:(g)=>`${G(g,20,21,'m-box2')}<path class="m-arrow" d="M36 24v12M32 32l4 4 4-4"/>`,
  // one shelf, divided — each zone lights in turn with its own contents
  zones:(g)=>`<g class="z1"><rect x="7" y="29" width="11" height="11" rx="2"/></g>${GS(g,12.5,39,0.62)}
    <g class="z2"><rect x="18.5" y="29" width="11" height="11" rx="2"/></g>${GS(g,24,39,0.62)}
    <g class="z3"><rect x="30" y="29" width="11" height="11" rx="2"/></g>${GS(g,35.5,39,0.62)}`,
  group:(g)=>`${G(g,12,20,'g1')}${G(g,36,18,'g2')}${G(g,11,40,'g3')}${G(g,37,40,'g4')}`,
  // items arriving on the shelf and staying there
  stock:(g)=>`${G(g,16,40,'s1')}${G(g,32,40,'s2')}`,
  // the shelf as it will look when this is over, and a tick over it
  done:(g)=>`${G(g,12,40)}${G(g,22,40)}${G(g,32,40)}
    <circle class="dn-ring" cx="36" cy="14" r="9.5"/><path class="dn-check" d="M31.5 14.4l3.2 3.2 6.3-6.8"/>`,
};

/* The scene for one step: its action, staged on its space, holding its item. */
export function stepScene(step, spaceId){
  const action=classifyAction(step, spaceId);
  const motif=motifForSpace(spaceId);
  const glyph=glyphForStep(step, spaceId);
  const build=SCENES[action]||SCENES.done;
  return A_WRAP(`${action} sa-m-${motif} sa-g-${glyph}`,
    `${MOTIF_ART[motif]||MOTIF_ART.shelves}${build(glyph)}`);
}

/* The pictures a step is about: things on the rows it touches that its own
   words name, so "Move Modelo cans onto the bottle rack" shows the cans as
   they stand in "Where things go". A step that names none shows none; the
   words are what decide it, never a guess from the row. */
function stepThings(s, map){
  if(!Array.isArray(s.rows)||!s.rows.length) return [];
  const words=new Set(String(s.t||'').toLowerCase().match(/[a-z]{4,}/g)||[]);
  const seen=new Set();
  return map.filter((m,i)=>s.rows.includes(Number.isInteger(m.shelfIndex)?m.shelfIndex:i))
    .flatMap(rowThings)
    .filter(it=>(it.name.toLowerCase().match(/[a-z]{4,}/g)||[]).some(w=>words.has(w)))
    .filter(it=>!seen.has(it.name)&&seen.add(it.name)).slice(0,6);
}

export function renderSteps(rawList){
  const wrap=document.getElementById('res-steps'); wrap.innerHTML='';
  /* Steps normally arrive normalized ({t,m,w}), but a guest draft or a saved
     row written before the Adjust-screen shape fix can still carry raw
     {task,time,why} steps — which rendered as "undefined". Accept both. */
  const list=(rawList||[]).map(s=>(s && s.t!==undefined) ? s
    : {t:(s&&s.task)||'', m:((s&&s.time)||'–'), w:(s&&s.why)||'', ...(s&&Array.isArray(s.rows)?{rows:s.rows}:{})}).filter(s=>s.t);
  /* Where each step happens, beside its time. A step the plan tied to rows
     names the wall and the level in a room, the level in a unit; a step
     about the whole space says nothing, which is better than a blank line. */
  const map=activeMap();
  const placement=currentPlacement(map);
  state.stepDone=new Array(list.length).fill(false);
  state.stepSkipped=new Array(list.length).fill(false);
  list.forEach((s,i)=>{
    const t=document.createElement('div'); t.className='task'; t.id='task-'+i;
    const art=stepScene(s, state.space);
    const where=whereFor(s.rows, map, placement);
    const things=stepThings(s, map);
    t.innerHTML=`
      <span class="step-art" data-step-media="${mediaKeyFor(s, state.space)}">${art}</span>
      <div class="step-body">
        <div class="num">Step ${i+1}</div>
        <div class="step-top">
          <button type="button" class="check" data-n="${i+1}" onclick="toggleStep(${i})" aria-label="Mark step ${i+1} complete" aria-pressed="false">${ICON.check}</button>
          <div class="tname">${escapeHtml(s.t)}</div>
        </div>
        ${(s.cite && !state.shareView) ? `<div class="step-cite">${escapeHtml(s.cite)}</div>` : ''}
        <div class="meta"><span class="time">${SVG.clock} ${escapeHtml(s.m)}</span>${where?`<span class="step-where">${escapeHtml(where)}</span>`:''}</div>
        ${things.length?`<div class="step-things" aria-hidden="true">${things.map(it=>itemPicture(it.name)).join('')}</div>`:''}
        <div class="acts">
          <button class="mark" onclick="toggleStep(${i})">Mark complete</button>
          <button class="quiet" onclick="skipStep(${i})">Skip</button>
          <button class="quiet whybtn" onclick="toggleStepTip(${i})"
                  aria-expanded="false" aria-controls="step-tip-${i}">Why?</button>
        </div>
        <div class="step-tip hide" id="step-tip-${i}">
          <div class="why2"><strong>Why:</strong> ${escapeHtml(s.w)}</div>
          <div class="tip-how">${ICON.why}<span>${escapeHtml(tipFor(s))}</span></div>
        </div>
      </div>`;
    wrap.appendChild(t);
  });
  state.stepCount=list.length;
  updateProgress();
  setStepsView(state.stepsView||'all');
  // Upgrade scenes to produced clips where they exist (lazy, in-view only);
  // fire-and-forget — the inline SVGs above are already the full experience.
  hydrateStepMedia(wrap).catch(()=>{});
}
/* Holds both the "why" and the how-to hint. They used to be separate — the why
   as permanent prose on every card, the hint behind a button — which put a
   sentence of explanation on screen eight times over on a checklist someone
   reads standing up with their hands full. One disclosure, closed by default. */
export function toggleStepTip(i){
  const el=document.getElementById('step-tip-'+i);
  if(!el) return;
  const open=el.classList.toggle('hide')===false;
  const btn=document.querySelector('#task-'+i+' .whybtn');
  if(btn) btn.setAttribute('aria-expanded', String(open));
}

/* ---------- "One at a time" focus mode for the checklist ---------- */
let focusIdx=0;
function firstOpenStep(){
  const i=(state.stepDone||[]).findIndex(d=>!d);
  return i<0 ? Math.max(0,(state.stepCount||1)-1) : i;
}
function focusShow(i){
  focusIdx=Math.max(0, Math.min((state.stepCount||1)-1, i));
  document.querySelectorAll('#res-steps .task').forEach((t,k)=>t.classList.toggle('current', k===focusIdx));
  const pos=document.getElementById('focus-pos');
  if(pos) pos.textContent='Step '+(focusIdx+1)+' of '+state.stepCount;
  const prev=document.getElementById('focus-prev');
  if(prev) prev.disabled = focusIdx===0;
  const done=document.getElementById('focus-done');
  if(done){
    const last=focusIdx===state.stepCount-1;
    done.textContent = state.stepDone[focusIdx]
      ? (last ? 'All done' : 'Next step →')
      : (last ? 'Complete' : 'Complete and next →');
  }
}
export function setStepsView(v){
  state.stepsView=v;
  const ch=document.getElementById('ch-steps');
  if(ch) ch.classList.toggle('focus-mode', v==='focus');
  document.querySelectorAll('.steps-toggle button').forEach(b=>b.classList.toggle('sel', b.dataset.v===v));
  if(v==='focus') focusShow(firstOpenStep());
}
export function focusNav(d){ focusShow(focusIdx+d); }
export function focusDone(){
  if(!state.stepDone[focusIdx]) toggleStep(focusIdx);
  focusShow(focusIdx < state.stepCount-1 ? focusIdx+1 : focusIdx);
}
/* `restore` means "put the checklist back the way it was", not "the user just
   did this". Both go through here because the DOM work is identical, and that
   is how every restore came to be counted as fresh engagement: reopening a
   saved plan, following a ?space= link, restoring a guest draft, and — twice
   per visit — rendering the Adjust screen all call applySavedProgress, which
   calls this once per completed step.

   The event it fired is not a spare one. `checkedCount` is described in this
   file as the core engagement-depth signal, the "did they actually work the
   plan" number, and the handoff reads it per anon_id to decide what to build
   next. Someone with five steps done who opened Adjust twice produced fifteen
   step_checked events with the count climbing each time. The plan was worked
   once. */
export function toggleStep(i, { restore=false }={}){
  state.stepDone[i]=!state.stepDone[i];
  document.getElementById('task-'+i).classList.toggle('done',state.stepDone[i]);
  const check=document.querySelector('#task-'+i+' .check');
  check.setAttribute('aria-pressed', String(state.stepDone[i]));
  check.setAttribute('aria-label', state.stepDone[i]?`Mark step ${i+1} incomplete`:`Mark step ${i+1} complete`);
  document.querySelector('#task-'+i+' .mark').textContent=state.stepDone[i]?'Completed':'Mark complete';
  updateProgress();
  if(state.stepDone[i] && !restore){
    // checkedCount is the core engagement depth signal (>= 3 = worked the plan)
    track('step_checked', {
      index:i, total:state.stepCount||0,
      checkedCount:(state.stepDone||[]).filter(Boolean).length,
    });
  }
  /* The write stays on the restore path. It is the same value going back
     where it came from, so it costs one debounced PATCH and nothing else —
     but Adjust can change how many steps a plan has, and the restored
     checklist is then a genuinely new shape that has to be saved. */
  if(getSession()) updateSpacePatch({progress:{stepsDone:state.stepDone}});
  else persistGuestDraft();
}

// Re-apply a saved checklist (from a saved space or a guest draft) after renderSteps reset it
export function applySavedProgress(saved){
  (saved||[]).forEach((v,i)=>{
    // restore:true — this is a checklist coming back, not somebody ticking it.
    if(v && state.stepDone && i<state.stepDone.length && !state.stepDone[i]) toggleStep(i, { restore:true });
  });
}
/* Skipping is not doing. Skip used to call toggleStep, so the card flipped to
   "Completed", the progress bar moved, and the toast said "Step skipped" — the
   app recording work that was explicitly declined, in a checklist whose whole
   value is knowing what is left. The step is set aside instead: out of the way,
   still open, and not counted. */
export function skipStep(i){
  if(state.stepDone[i]) toggleStep(i);          // un-complete before setting aside
  state.stepSkipped=state.stepSkipped||[];
  state.stepSkipped[i]=!state.stepSkipped[i];
  const card=document.getElementById('task-'+i);
  if(card) card.classList.toggle('skipped', !!state.stepSkipped[i]);
  const btn=card && card.querySelector('.acts button:nth-of-type(2)');
  if(btn) btn.textContent=state.stepSkipped[i]?'Unskip':'Skip';
  updateProgress();
  toast(state.stepSkipped[i]?'Step set aside. It is still on the list.':'Step back on the list');
}
export function updateProgress(){
  const done=state.stepDone.filter(Boolean).length;
  const skipped=(state.stepSkipped||[]).filter(Boolean).length;
  const n=state.stepCount;
  const pct=Math.round(done/n*100);
  document.getElementById('prog-text').textContent=
    `Step ${done} of ${n} complete`+(skipped?` · ${skipped} set aside`:'');
  document.getElementById('prog-pct').textContent=pct+'%';
  document.getElementById('prog-bar').style.width=pct+'%';
}
export function activeMap(){ return (state.ai && state.ai.map && state.ai.map.length) ? state.ai.map : MAP; }
export function parseZone(z){ return String(z||'').split(/[·•,;]|\s\/\s/).map(s=>s.trim()).filter(Boolean); }
export function renderAfter(mode){
  /* Just the mode. It read "After · <mode>", which only meant anything while
     a "before" pane sat beside it; with that gone, "After" implied a
     comparison the section no longer makes. */
  document.getElementById('after-h').textContent=mode;
  const cab=document.getElementById('after-cabinet');
  const map=activeMap();
  // Cap chips per shelf and keep rows single-line so switching modes never
  // changes the drawing's size — only its contents.
  const MAXC=4;
  const shelf=(m,ri,underWall)=>{
    let items=parseZone(m.zone);
    const isLast=ri===map.length-1;
    /* Under a wall heading the row drops its own wall prefix, or every
       line under "Back wall" would start with "Back wall:" again. */
    const lv=underWall?levelLabel(m.lv):String(m.lv||'');
    let shelfCls='', tag='';
    // The eye tag marks a row whose level does not already say "eye level".
    if(m.eye){ shelfCls=' eye'; if(eyeMarkFor(m)&&!/^eye level$/i.test(lv)) tag='<span class="cab-tag eyet">eye level</span>'; }
    if(mode==='Minimal look') items=items.slice(0,2);
    if(mode==='Kid-friendly setup' && isLast){ shelfCls=' kid'; tag='<span class="cab-tag kidt">kid reach</span>'; }
    let row;
    if(mode==='Hidden storage'){
      const n=Math.min(MAXC, Math.max(1,Math.ceil(items.length/2)));
      row=Array.from({length:n}).map(()=>`<span class="cab-item bin">${SVG.shoppingBag}<span class="nm">Basket</span></span>`).join('');
    }else{
      const extra=Math.max(0, items.length-MAXC);
      row=items.slice(0,MAXC).map(it=>{
        const bin=(mode==='More bins');
        const label=(mode==='More labels')?`<span class="lbl">${escapeHtml(it).slice(0,10)}</span>`:'';
        /* No swatch on a plain chip. They used to cycle a palette, and a
           colour per chip that stood for nothing read as a legend nobody
           could find; one shared colour was a bullet that said nothing. */
        const lead=bin?SVG.archive:'';
        return `<span class="cab-item${bin?' bin':''}">${lead}<span class="nm">${escapeHtml(it)}</span>${label}</span>`;
      }).join('')+(extra?`<span class="cab-item more"><span class="nm">+${extra} more</span></span>`:'');
    }
    if(!row) row='<span class="cab-item"><span class="nm" style="color:var(--ink-3)">open</span></span>';
    return `<div class="cab-shelf${shelfCls}"><div class="cab-lv"><span>${escapeHtml(lv)}</span>${tag}</div><div class="cab-row">${row}</div></div>`;
  };
  /* A room's rows sit under their wall, in the order the map's tabs use, so
     this drawing and that one tell the same story about where things go. */
  const placement=currentPlacement(map);
  const groups=headingGroups(placement);
  if(groups){
    const by=rowsByIndex(map);
    const room=placement.kind==='room';
    cab.innerHTML=groups.map(w=>`<div class="cab-wall">${escapeHtml(w.label)}</div>`
      +w.rows.flatMap(idx=>(by.get(idx)||[]).map(r=>shelf(r.m, r.i, room))).join('')).join('');
  }else{
    cab.innerHTML=map.map((m,i)=>shelf(m, i, false)).join('');
  }
}
export function setUpgrades(on){
  /* Persist only on an actual change. buildResults calls this on every render
     to re-apply the current value, and writing the row each time a report is
     drawn would be a request per navigation for nothing. */
  const changed = state.upgrades!==on;
  state.upgrades=on;
  if(changed && getSession()) persistAnswers();
  document.getElementById('res-upgrades-wrap').classList.toggle('hide',!on);
  /* The subtitle used to state flatly that the reader had said they were open
     to buying storage. For anyone who left the preselected card alone that is
     a sentence about a decision they never made — the same false attribution
     the touched flags exist to prevent, printed above a list of things to buy.
     Suggestions are still worth showing when nobody said either way; claiming
     they were asked for is not. */
  const sub=document.getElementById('res-upgrades-sub');
  if(sub){
    sub.textContent = state.shoppingTouched
      ? 'Only because you said you’re open to buying storage products. The $0 plan above works without any of these.'
      : 'You didn’t tell us either way about buying storage, so these are suggestions only. The plan above works without any of them.';
  }
  const tocShop=document.getElementById('toc-shop');
  if(tocShop) tocShop.classList.toggle('hide',!on);
  // Turning the section off zeroes what the plan costs; the tile has to hear it.
  syncCostKpi();
}

/* Called after analysis (see loading.js). The contents step's category list
   is authoritative when the user engaged with it: unticked categories leave
   every zone, added ones get a home in exactly one zone — then the whole
   report renders from the edited plan. Works for both AI and demo plans.

   The edit is handed the chip list the wizard actually showed (the same
   expression renderContents in wizard.js draws from), because "unticked" is
   only meaningful against what was on offer. Given the user's list alone, it
   could remove only what the PLAN had listed, and the model does not list
   everything it writes about: "Move all appliances to the floor zone" stayed
   in a pantry plan whose owner never ticked Appliances. */
export function syncCategoriesToResults(){
  if(state.ai && state.catsTouched && state.cats.length){
    const cfg = SPACE_CFG[state.space] || SPACE_CFG.pantry;
    applyCategoryEdits(state.ai, state.cats, {
      offered: optionsForHousehold(cfg.categories, state.household),
      archetype: currentArchetype(),
    });
  }
  buildResults();
}

export function retryAnalysis(){
  state.aiError=null; state.aiFailure=null; state.planMeta=null;
  go('loading'); runLoading();
}
