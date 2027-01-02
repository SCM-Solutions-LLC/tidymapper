import { state, persistGuestDraft, isMetric } from '../state.js';
import { fmtIn, midSentence } from '../wizard-data.js';
import { toast, escapeHtml } from '../ui.js';
import { go, getCurrentScreen } from '../router.js';
import { activeGeometry, activeMapV2, activeProductNeeds, shelfSpace } from '../plan.js';
import { LEVEL_NOUN, SETUP_NOUN } from '../setupStructure.js';
import { PRODUCT_TYPES } from '../plan.js';
import { TYPE_LABEL, shelfDepthFor, setLiveLayoutOverride, loadCatalog, catalogProducts, inSpace, fitFor } from '../catalog.js';
import { addProductNeed, redrawShelves } from './results.js';
import { getSession } from '../auth.js';
import { updateSpacePatch } from '../db.js';
import { resolveLayout, chipArchetypesFor, ARCHETYPE_LABELS } from '../layout.js';
import { selectedProductNeeds, groupOrganizers, visualTypeFor, isMountedOrganizer, needKeyFor } from '../three/organizerKinds.js';
import { planFromPhotos, planIsSample } from '../planProvenance.js';
import { placementFor, wallGroups, levelLabel } from '../placement.js';
import { fridgeParts, fridgeRowRun } from '../three/fridgePlan.js';
import {
  normalizeViewerGeometry,geometryWithShelfCount,geometryWithShelfHeight,
  geometryWithoutShelf,geometryWithShelfBelow,
  shelfHeightInches,inferLSide,
} from '../three/viewerOptions.js';
import {
  isRoomLayout,roomPlanFor,roomBoardGeometry,roomRowRun,boardYsFor,
  boardYsFromFracs,gapsAboveFor,doorRowsOf,shelfRowsOf,cabinetShelfGeometry,shelfMapForBoards,boardRowIds,BOARD_UNIT_TYPES,hangsDoorRows,plainBoardClearance,arrangementGeometryFor,ARRANGEMENT_VERSION,
} from '../three/roomBoards.js';
import { buildWallView, attachWallDrag, wallViewFits, itemIdFor } from '../wallView.js';
import { PART_LAYOUTS } from '../wallParts.js';
import { libraryFor, cleanItemName, SIZE_ORDER, SIZE_WORD } from '../itemLibrary.js';
import { initApart, openApart, closeApart, isApart, apartAt, resizeApart, canLookInside } from './viewer3dApart.js';
import { initAround, followView, hideShelfName, showGuide, guideOpen, coveredByButtons } from './viewer3dAround.js';
import { insideLine } from '../contentsExamples.js';
import { cleanEdits, lineOf, moveEdits, addThing, addBin, removeThing, renameThing, addInside, removeInside, renameInside, clearInside } from '../arrangeEdits.js';
import { lowerRowFor, aboveEye, keepLowKind, keepLowWord } from '../keepLow.js';
import { plannedPlacements, zoneText } from '../depthPlan.js';

/* 3D screen wrapper. three.js (~680KB) loads only when this opens. */

let view=null, detach=null, resizeHandler=null, contextLostHandler=null;
let viewRows=[];     // the plan rows of the view on screen, for the keep-low check (keepLow.js)
let viewGeometry=null; // and its size, for a wall with no eye row
let layoutOverride=null;
let dimsPreview=null;
/* A unit's own levels (the count or heights the reader set, or a saved unit
   arrangement), kept aside while a room is shown so a chip back to a unit
   restores them. See currentSceneInput and initLayoutChips. */
let unitLevels=null;
let lSideChoice='auto';
let shelfPlacement='center';
let rebuildTimer=null;
let _buildScene=null, _attachDrag=null;
/* 'wall' draws the space front-on (js/wallView.js), the editing view for the
   layouts it fits; '3d' is the three.js scene, a preview from there and the
   only view for everything else. Both answer the same `view` interface. */
let mode='3d';
let lastMode='3d';

/* There used to be a webglAvailable() pre-flight here that probed a throwaway
   canvas and, if it got a context, called WEBGL_lose_context.loseContext() to
   "hand it straight back". It was a veto: answer no and the viewer showed
   hardware-acceleration advice without ever asking three.js for a real context.

   Two things were wrong with that. Browsers cap how many context losses one
   document may accumulate before they stop granting contexts at all, and the
   router disposes the viewer on every navigation away, so each plan → 3D → plan
   round trip deliberately burned one more. And the probe's verdict was final
   while createRenderer below it already walks from an antialiased context down
   to a bare one — so the fragile check could overrule the robust one and tell
   somebody with a working GPU that their browser could not do 3D.

   Now nothing decides but the renderer itself. The cost is downloading three.js
   before discovering a genuinely WebGL-less browser, which is a one-time cost on
   a click the user made on purpose; the benefit is that a browser which can run
   this never gets told it cannot. */

/* "Reloading usually fixes this" was wrong and it wasted people's time. A
   refused context is almost never transient: it is hardware acceleration
   switched off, a blocklisted driver, or a browser with WebGL disabled. Say
   what actually helps, and make clear the plan itself is unaffected.

   `reason` is the error the renderer actually threw. It is shown because the
   advice below is a guess about someone else's machine: when it is the wrong
   guess, the real message is the only thing that says so. */
function webglHelpMessage(reason){
  return 'This browser could not start the 3D view, which needs WebGL. '
    + 'In Chrome, check Settings &rsaquo; System &rsaquo; “Use graphics acceleration when available”, '
    + 'then reopen the browser. Everything in your plan is on the previous screen. '
    + '<button class="btn btn-ghost btn-sm" type="button" onclick="go(\'results\')" '
    + 'style="margin-left:4px">Back to the plan</button>'
    + (reason ? '<span class="small muted" style="display:block;margin-top:8px">Reported by the browser: '
        + escapeHtml(String(reason).slice(0,160)) + '</span>' : '');
}

/* A rod holds things that hang. itemYForSurface poses anything dropped on one
   below the rail, keyed off the target surface alone, so before this a bottle
   or a stack of cans could be left floating under the rod in its own geometry.
   Everything else is fair game — a shelf takes anything. */
const HANGABLE=new Set(['garment','linen']);

function dropAllowed(item, surface){
  if(!surface || surface.kind!=='rod') return true;
  return HANGABLE.has(item.userData.kind);
}

function rejectReason(item){
  const name=(item.userData&&item.userData.name)||'That item';
  return '“'+name+'” doesn’t hang on a rod, so it went back where it was.';
}

/* ---------- too full, and put there anyway ----------

   Saawan, 12-24: "if the user wants to override and add more than what should
   be allowed, then they should let it happen but ask them if they want to
   override". So room is never a refusal: the thing stands where it was put,
   at its own size, and this asks whether it stays. The measurements are
   rough, and the owner can see the shelf. */
let askDone=null;
function screenY(item){
  if(!item||!view) return 0;
  if(item.el) return item.el.getBoundingClientRect().bottom;
  if(!view.renderer||!item.position) return 0;
  const r=view.renderer.domElement.getBoundingClientRect(), p=item.position.clone().project(view.camera);
  return r.top+(1-p.y)/2*r.height;
}
function askAnyway({ title, text, yes='Put it here anyway', no='Put it back', about=null, keep, back }){
  const box=document.getElementById('v3d-ask');
  if(!box||!box.showModal){ keep(); return; }
  document.getElementById('v3d-ask-title').textContent=title;
  document.getElementById('v3d-ask-text').textContent=text;
  const yesBtn=document.getElementById('v3d-ask-yes'), noBtn=document.getElementById('v3d-ask-no');
  yesBtn.textContent=yes; noBtn.textContent=no;
  // At the foot of the screen, or the top when the thing itself is low on it.
  box.classList.toggle('v3d-ask-top', screenY(about)>innerHeight*0.6);
  const at=performance.now();
  askDone=answer=>{ askDone=null; box.close(); (answer?keep:back)(); };
  /* The finger that set the thing down is still sending its click, and a
     button of this may now be under it. */
  const press=answer=>e=>{ if(askDone&&!(e.detail&&performance.now()-at<350)) askDone(answer); };
  yesBtn.onclick=press(true); noBtn.onclick=press(false);
  box.oncancel=e=>{ e.preventDefault(); if(askDone) askDone(false); };
  box.showModal();
}
/* A shelf its owner has said yes to is not asked about again for its width. */
const filledAnyway=new Set();
const inchesOver=v=>fmtIn(Math.max(1,v), isMetric());
function askOver(item, surface, over, { keep, back }){
  const { name }=item.userData;
  const word=over.bin?'bin':mode==='wall'?wallWord().word:surface&&surface.kind==='drawer'?'drawer':'shelf';
  const key=surface?surface.index:-1;
  if(over.wide&&!over.tall&&!over.deep&&filledAnyway.has(key)) return false;
  const say=over.bin?(over.big?['Too big for this bin',`“${name}” is wider than “${over.bin}”.`]:['This bin is full',`“${over.bin}” has no room left for “${name}”.`])
    :over.behind?['No room behind',`“${name}” does not fit behind the others: this ${word} is ${fmtIn(over.behind, isMetric())} deep. The ones in front will stick out.`]
    :over.tall?['Too tall for this spot',`“${name}” is about ${inchesOver(over.tall)} taller than the space here.`]
    :over.deep?[`Too deep for this ${word}`,`“${name}” will stick out about ${inchesOver(over.deep)} past the front.`]
    :[`This ${word} is full`,`With “${name}” here it is about ${inchesOver(over.wide)} over.`];
  askAnyway({ title:say[0], text:say[1], about:item, keep:()=>{ if(over.wide) filledAnyway.add(key); keep(); }, back });
  return true;
}

/* What a keyboard move did, for the live region beside the drawing. Cleared
   first so the same sentence twice in a row is read twice. */
function announce3d(text){
  const live=document.getElementById('v3d-live');
  if(!live) return;
  live.textContent='';
  live.textContent=text;
}

function organizerPlan(){
  const existing=(state.ai&&state.ai.existing)||[];
  return {
    space:state.space,
    styles:(state.styles||[]).slice(),
    prefs:[...(state.prefs||[])],
    productNeeds:selectedProductNeeds(activeProductNeeds(),state.shopping),
    existingText:existing.map(entry=>`${entry.ft||''} ${entry.fd||''}`).join(' '),
    existingUses:existing.map(entry=>`${entry.ft||''} ${entry.fd||''}`),
  };
}

function currentLayout(map=activeMapV2()){
  const resolved=resolveLayout({
    ai: state.ai||{ map },
    setup: state.setup,
    setupTouched: state.setupTouched,
    aiFromPhotos: planFromPhotos(),
    scenarioKey: state.space,
    override: layoutOverride,
    map,
  });
  return {
    ...resolved,
    lSide:lSideChoice==='auto'?inferLSide(resolved, map):lSideChoice,
    lSideChoice,
    shelfPlacement,
  };
}

function restoreArrangementOptions(){
  const arrangement=state.arrangement;
  layoutOverride=arrangement&&arrangement.layoutOverride||null;
  setLiveLayoutOverride(layoutOverride);
  lSideChoice=arrangement&&arrangement.lSide||'auto';
  shelfPlacement=arrangement&&arrangement.shelfPlacement||'center';
  wallFace=arrangement&&typeof arrangement.faceWall==='string'?arrangement.faceWall:'';
  /* What the saved geometry means depends on the layout it was saved for,
     and the layout depends on the override set a few lines up, so it is
     resolved here and not before. A room's arrangement from before version 3
     keeps its sizes and loses its count: that count was tiers, one per plan
     row, and read as boards per wall it would stack twelve shelves on every
     wall (js/three/roomBoards.js arrangementGeometryFor). */
  unitLevels=null;
  dimsPreview=arrangementGeometryFor(arrangement, isRoomLayout(currentLayout().type));
}

function currentSceneInput(){
  let resolved=currentLayout();
  const sourceGeometry=dimsPreview||activeGeometry();
  let geometry=normalizeViewerGeometry(sourceGeometry,resolved.type);
  const map=BOARD_UNIT_TYPES.includes(resolved.type)
    ?shelfMapForBoards(activeMapV2(),geometry,resolved):activeMapV2();
  resolved=currentLayout(map);
  /* A room's shelfCount is boards per wall, not plan rows: the fullest wall
     sets it (js/three/roomBoards.js). A geometry that does not yet say so,
     the plan's own or a saved pre-version-3 one, is re-read here; one that
     does, a version 3 arrangement or the count the reader set on the slider,
     is kept as it is.

     The derived geometry is written back over an existing preview (a v2
     arrangement's sizes, or a width dragged on a cabinet before switching
     here), because the slider handlers build on the preview when there is
     one, and a preview without `levelsAre` would be re-derived on the next
     rebuild and swallow the count they set on top of it. The unit's own
     levels, if the preview carried any, are kept aside in unitLevels so a
     chip back to a unit restores them (initLayoutChips) rather than the
     plan's. With no preview the handlers build on the geometry they were
     handed, which is this one, and leaving the preview empty keeps a look at
     the walk-in from fixing the cabinet's shelf count when the reader
     switches back to compare. */
  /* A cabinet or reach-in with rows on its door counts its shelves without
     them, the same once-only conversion (roomBoards.cabinetShelfGeometry). */
  if(hangsDoorRows(resolved)&&geometry.levelsAre!=='shelves'){
    const shelves=cabinetShelfGeometry(geometry,map,resolved);
    if(shelves.levelsAre==='shelves'){
      geometry=shelves;
      if(dimsPreview) dimsPreview=geometry;
    }
  }
  if(isRoomLayout(resolved.type)&&geometry.levelsAre!=='boards'){
    geometry=roomBoardGeometry(geometry,map,resolved);
    if(dimsPreview){
      if(Number.isInteger(dimsPreview.shelfCount)) unitLevels={ shelfCount:dimsPreview.shelfCount, shelfYFracs:dimsPreview.shelfYFracs };
      dimsPreview=geometry;
    }
  }
  return {geometry,map,resolved,sourceGeometry};
}

/* One set of drop rules for every attach: the first open and each rebuild
   used to carry a copy apiece. onSelect drives the move bar (initMoveBar). */
function dragOptions(kids){
  return {
    canDrop: dropAllowed,
    announce: announce3d,
    onRejectDrop(item, shelf){ toast(rejectReason(item, shelf)); },
    onDrop(item, shelf){
      const flags=item.userData.flags||[];
      const hazardous=flags.some(f=>['chemical','sharp','heavy','fragile'].includes(f));
      const kidShelf=shelf.row && shelf.row.safety && shelf.row.safety.flag==='kid-safe';
      if(kids && hazardous && kidShelf){
        toast('Heads up: “'+item.userData.name+'” is within kids’ reach. We recommend a higher shelf.');
      }else if(keepLowKind(item.userData) && aboveEye(viewRows, shelf.row, viewGeometry)){
        toast(`Heads up: “${item.userData.name}” is above eye level. ${keepLowWord(item.userData)} are safer at eye level or lower.`);
      }
      markDirty();
    },
    onSelect(item, where){
      if(item) closeShelfBar();
      showMoveBar(item, where);
      clearOfMoveBar(item);
      showBinPanel(item&&item.userData&&item.userData.container?item.userData.id:null);
    },
    onOver(item, surface, over, answers){ return askOver(item, surface, over, answers); },
    onTop(surface){
      wallTop=surface?surface.key:null;
      closeShelfBar();
      moveBarWords(!!surface);
    },
    /* Two quick presses on a box in the 3D view look inside it. Later, not
       now: taking the drawing apart takes these rules off mid-press. */
    onOpen(item){ if(mode==='3d'&&canLookInside(item)) setTimeout(()=>takeApart(item.userData.itemId)); },
    onSurfaceTap(surface){
      if(!surface||!openShelfBar(surface)) closeShelfBar();
    },
    /* A walk-in or an L, one wall at a time: a tab faces another wall. */
    onWall(id){
      wallFace=id;
      wallTop=null;
      rebuildScene();
      const w=view&&view.walls&&view.walls.find(q=>q.id===id);
      if(w) announce3d(`Facing the ${w.label.toLowerCase()}.`);
    },
    onWallRefused(item, w){
      toast(`Nothing on the ${w?w.label.toLowerCase():'other wall'} takes “${item.userData.name}”, so it stays here.`);
    },
  };
}

/* One shelf of the wall view open from above (js/wallView.js, the top
   view): which one, kept past a rebuild. There, up and down on the move bar
   are toward the back and the front of that shelf, not another shelf. */
let wallTop=null;
/* The wall of a walk-in or an L the wall view faces, kept past a rebuild. */
let wallFace='';
/* What the wall view's levels are called: a shelf, or a drawer where the
   unit is drawers (js/wallParts.js). A bed's drawers lie side by side, so
   the arrows that change level go to the one before and the next. */
function wallWord(){
  let type='';
  try{ type=currentLayout().type; }catch{ type=''; }
  const parts=PART_LAYOUTS.includes(type);
  /* A closet, a counter, a sink cabinet, a bench: a rod, a worktop, drawers
     and shelves together, so neither word fits and each place is a spot. */
  const word=type==='drawer-bank'||type==='under-bed'?'drawer':parts?'spot':'shelf';
  return { word, abreast:type==='under-bed', parts };
}
function moveBarWords(fromAbove){
  const { word, abreast }=mode==='wall'?wallWord():{ word:'shelf', abreast:false };
  const words=fromAbove?(word==='spot'?{ up:'Toward the back', down:'Toward the front' }
      :{ up:`Toward the back of the ${word}`, down:`Toward the front of the ${word}` })
    :abreast?{ up:`To the ${word} before`, down:`To the next ${word}` }:{ up:`Up a ${word}`, down:`Down a ${word}` };
  Object.keys(words).forEach(k=>{
    const btn=document.querySelector(`#v3d-move [data-move="${k}"]`);
    if(btn) btn.setAttribute('aria-label', words[k]);
  });
}

/* What the chosen thing's organizer is, in one line: its size, and the
   plan's own reason for it. A chosen product has a size of its own; a
   recommendation has only the largest that fits, and says so. Text, never
   markup: the reason is the model's. */
const ORGANIZER_ONE={
  'clear-bin':'Clear bin','tray':'Tray','basket':'Basket','divider':'Drawer divider',
  'turntable':'Turntable','riser':'Shelf riser','door-rack':'Door rack','hook-rack':'Hook rack',
};
const organizerKind=spec=>spec.needType==='can-riser'?'Can rack':spec.needType==='airtight-container'?'Airtight container':ORGANIZER_ONE[spec.type]||'';
export function organizerDetail(spec){
  if(!spec||!ORGANIZER_ONE[spec.type]) return '';
  if(spec.source==='own') return 'A bin you packed.';
  const inches=v=>String(Math.round(Number(v)*10)/10);
  const p=spec.productDims, m=spec.maxDims;
  const name=spec.productName||organizerKind(spec);
  const size=p&&Number(p.w)&&Number(p.d)&&Number(p.h)?`${inches(p.w)} in wide, ${inches(p.d)} in deep, ${inches(p.h)} in high`
    :m&&Number(m.w_in)?`up to ${inches(m.w_in)} in wide${Number(m.d_in)?`, ${inches(m.d_in)} in deep`:''}`:'';
  const why=spec.source==='plan'?String(spec.label||'').trim()
    :spec.source==='reuse'?'Already yours, nothing to buy':'Shown as an example, not on the list';
  const qty=spec.source==='plan'&&Number(spec.qty)>1?`${spec.qty} × `:'';
  return `${qty}${name}${size?`: ${size}`:''}.${why?` ${why.replace(/[.\s]+$/,'')}.`:''}`;
}
function showOrganizerDetail(item){
  const line=document.getElementById('v3d-move-detail');
  if(!line) return;
  const d=mode==='3d'&&item?item.userData:null, org=d&&d.organizer;
  // What is in it first: that is what a box gets chosen for.
  const inside=d&&(org||(d.things||[]).length>1)?insideLine(d.things,d.example):'';
  const text=org?organizerDetail(org.userData.spec):'';
  const b=document.createElement('b');
  b.textContent=inside?`${inside}.`:'';
  const about=document.createElement('span');
  about.textContent=text;
  line.replaceChildren(b,inside&&text?' ':'',about);
  line.classList.toggle('hide',!text&&!inside);
}

/* The bar of move buttons under a chosen item. A share-link visitor is
   looking at someone else's plan and gets no bar, as they get no Save. */
/* Which end of a phone's 3D drawing a bar goes at: the one away from what it is
   about. It keeps its side while that thing is clear of it, so the arrows do
   not jump from under a thumb. `item` left out, the bar is about a shelf still
   to be tapped, and the buttons at the top are what it may cover. */
function barSide(bar, item){
  const canvas=document.getElementById('v3d-canvas'), r=canvas&&canvas.getBoundingClientRect();
  if(mode==='wall'||!r||!r.width||r.width>600||!view||!view.camera){ bar.classList.remove('at-top'); return; }
  if(!item||!item.position){ bar.classList.add('at-top'); return; }
  const y=r.top+(1-item.position.clone().project(view.camera).y)/2*r.height;
  const b=bar.getBoundingClientRect();
  if(y>b.top-24&&y<b.bottom+24) bar.classList.toggle('at-top', y>r.top+r.height/2);
}

/* The bar rides the bottom of the window in the wall view, so it could open on
   top of the very thing just tapped. The page moves up by what it covers, once
   the finger is off the drawing. */
function clearOfMoveBar(item){
  if(mode!=='wall'||!item||!item.el) return;
  setTimeout(()=>{
    const bar=document.getElementById('v3d-move');
    if(!bar||bar.classList.contains('hide')||!item.el.isConnected||document.querySelector('.wv-dragging')) return;
    const over=item.el.getBoundingClientRect().bottom+10-bar.getBoundingClientRect().top;
    if(over>0) window.scrollBy({ top:over, behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth' });
  },180);
}

function showMoveBar(item, where){
  const bar=document.getElementById('v3d-move');
  const name=document.getElementById('v3d-move-name');
  if(!bar||!name) return;
  const show=!!item&&!state.shareView;
  bar.classList.toggle('hide',!show);
  hideShelfName(show);
  if(!show) return;
  const remove=bar.querySelector('[data-move="remove"]');
  // In the wall view a bin is named and removed in the panel under it.
  const elsewhere=!!item.userData.container;
  if(remove) remove.classList.toggle('hide', elsewhere);
  const rename=bar.querySelector('[data-move="rename"]');
  if(rename) rename.classList.toggle('hide', elsewhere);
  closeRename();
  undoTo=null; showUndo();
  const at=detach&&detach.depthOf?detach.depthOf():null, deep=bar.querySelector('[data-move="depth"]');
  if(deep){
    deep.classList.toggle('hide', !at);
    if(at){
      deep.textContent=at.back?'To front':'To back';
      deep.setAttribute('aria-label', at.back?'Bring to the front of the shelf':'Move to the back of the shelf');
      deep.classList.toggle('is-full', !at.back&&!at.can);
    }
    if(at&&at.back&&where) where+=', back';
  }
  const pile=detach&&detach.stackOf?detach.stackOf():null, stack=bar.querySelector('[data-move="stack"]');
  if(stack){
    stack.classList.toggle('hide', !pile);
    if(pile){
      stack.textContent=pile.on?'Take down':'Stack';
      stack.setAttribute('aria-label', pile.on?`Take it off ${pile.on}`:`Put it on top of ${pile.onto}`);
      stack.title=stack.getAttribute('aria-label');
    }
  }
  showOrganizerDetail(item);
  const look=bar.querySelector('[data-move="look"]');
  if(look) look.classList.toggle('hide', !(mode==='3d'&&canLookInside(item)));
  sizeButton(item);
  const toWall=bar.querySelector('[data-move="wall"]');
  if(toWall) toWall.classList.toggle('hide', !(mode==='wall'&&view&&view.walls&&view.walls.length>1));
  const editable=shelfEditAllowed(currentLayout());
  name.innerHTML=`${escapeHtml(item.userData.name||'Item')}`+(editable
    ?`<button type="button" class="v3d-move-shelf" aria-label="Edit ${escapeHtml(where||'this level')}">${escapeHtml(where||'')}</button>`
    :`<span>${escapeHtml(where||'')}</span>`);
  barSide(bar, item);
}

/* A thing someone added is drawn at about the size its name says
   (itemLibrary.js roughSize); this button says theirs is smaller or bigger,
   a tap at a time: small, medium, large, and round again. */
function sizeButton(item){
  const btn=document.getElementById('v3d-move')?.querySelector('[data-move="size"]');
  if(!btn) return;
  const own=!!(item&&item.userData.own&&view&&view.own&&view.own.resize);
  btn.classList.toggle('hide', !own);
  if(!own) return;
  const size=item.userData.size||'m';
  btn.textContent=`Size ${size.toUpperCase()}`;
  btn.setAttribute('aria-label', `Size: ${SIZE_WORD[size].toLowerCase()}. Change its size`);
}

/* ---------- bins ----------

   Saawan, 12-18: put small things into a container, label it, and see it in
   the space. A bin is added from the bar over the drawing and a tap on a
   shelf; things are dragged onto it, or tapped in and out on this panel,
   which shows while the bin is the chosen thing. Its label is what the
   owner types, or else a name offered from what is inside. The bins are
   saved in the arrangement beside the placements (`containers`), and the
   things in one carry `spot:'in:<bin id>'`. The 3D view draws each bin with
   its things in it, to be moved whole; packing one is done here. */
let wallOwn=null;           // the things added by name in the wall view last on screen, kept the same way
let wallBins=null;          // the bins of the wall view last on screen, kept past a rebuild or the 3D view
let openBin=null;
function binsCarried(){
  return wallBins||((state.arrangement&&state.arrangement.containers)||[]);
}
function keepBins(){
  if(!view) return;
  if(view.containers) wallBins=view.containers();
  if(view.extras) wallOwn=view.extras();
}
let wallEdits=null;         // new names, box lists and what was taken off (js/arrangeEdits.js), kept the same way
function editsCarried(){
  return wallEdits||cleanEdits(state.arrangement&&state.arrangement.contents);
}

/* ---------- changing the things themselves ----------

   Every add, remove and rename is made on the arrangement as data and the
   drawing is built again from it, so the wall view, the 3D view, a save and a
   reopening all show the same thing. The last removal can be taken back. */
let redrawing=false;        // the lists below are already right: a rebuild must not read them off the old drawing
let undoTo=null;            // { work, text }
function work(){
  const placements=placementsWithSpots();
  return { placements, extras:ownCarried(), containers:binsCarried(), edits:editsCarried() };
}
function redrawFrom(w){
  wallOwn=w.extras; wallBins=w.containers; wallEdits=w.edits;
  wallSpots=new Map(w.placements.filter(p=>p.spot||p.lane).map(p=>[p.itemId,p]));
  wallUnits=unitsOf(w.placements, w.containers);
  placementsCarried=w.placements;
  redrawing=true;
  try{ rebuildScene(); } finally{ redrawing=false; placementsCarried=null; }
  markDirty();
}
/* Something new, put on a shelf: asked about when there is no room for it. */
function addAndAsk(next, id, after){
  const was=work();
  if(!change(next,{ select:id })) return;
  const item=view.items.find(m=>m.userData.itemId===id), over=item&&view.overOf&&view.overOf(item);
  const keep=()=>{ if(after) after(); }, surface=over&&view.surfaces.find(s=>s.index===item.userData.shelfIndex);
  if(!over||!askOver(item, surface, over, { keep, back:()=>change(was) })) keep();
}
/* `undo` is what to say beside the Undo button; `select` the thing to choose
   after. Taken apart, the same box is in front again. */
function change(next,{ select=null, undo='' }={}){
  if(!next||!view||state.shareView) return false;
  const was=undo?work():null;
  const at=apartAt(), y=window.scrollY;
  redrawFrom(next);
  undoTo=was?{ work:was, text:undo }:null;
  if(at){
    takeApart(at.id&&view.items.some(m=>m.userData.itemId===at.id)?at.id:null,{ now:true });
    window.scrollTo(0,y);
  }else{
    const item=select&&view.items.find(m=>m.userData.itemId===select);
    if(item&&detach&&detach.choose) detach.choose(item);
    showUndo();
  }
  if(undo) announce3d(undo);
  return true;
}
function undoChange(){
  if(!undoTo) return;
  const back=undoTo.work;
  undoTo=null;
  change(back);
  announce3d('Put back.');
}
function showUndo(){
  const bar=document.getElementById('v3d-undo');
  if(!bar) return;
  const show=!!undoTo&&!isApart();
  bar.classList.toggle('hide',!show);
  if(show) document.getElementById('v3d-undo-text').textContent=undoTo.text;
}
/* What the look-inside card may do (viewer3dApart.js); nothing for a visitor. */
function boxEdits(){
  if(state.shareView) return null;
  const of=item=>[item.userData.itemId, item.userData.things];
  return {
    rename:(item,text)=>change(renameThing(work(),item.userData.itemId,item.userData.planName,text)),
    add(item,text){
      const next=addInside(work(),...of(item),text);
      if(next||!cleanItemName(text)) return change(next);
      askAnyway({ title:'This box is full', text:`It already lists ${item.userData.things.length} things. “${cleanItemName(text)}” would be piled on top.`,
        yes:'Add it anyway', no:'Leave it out', back(){},
        keep(){ change(addInside(work(),...of(item),text,{ anyway:true })); document.getElementById('v3d-apart-add')?.focus({ preventScroll:true }); } });
      return false;
    },
    renameInside:(item,at,text)=>change(renameInside(work(),...of(item),at,text)),
    removeInside(item,at){
      const next=removeInside(work(),...of(item),at), name=item.userData.things[at].name;
      return change(next,{ undo:next&&next.stays?`“${name}” is out of the bin and on the shelf.`:`“${name}” removed.` });
    },
    clear:item=>change(clearInside(work(),item.userData.itemId),{ undo:'List cleared.' }),
    remove:item=>removeItem(item),
    undo:undoChange,
    undoText:()=>undoTo?undoTo.text:'',
  };
}
function removeItem(item){
  const { itemId, name }=item.userData, id=itemId||item.id;
  // The wall view stands each of "3 beers" on its own, and takes off that one.
  const one=mode==='wall'&&view.items.some(m=>m!==item&&lineOf(m.itemId)===lineOf(id));
  return change(removeThing(work(),id,{ one }),{ undo:`“${name}” removed.` });
}
function ownCarried(){
  return wallOwn||((state.arrangement&&state.arrangement.extras)||[]);
}

/* ---------- adding an item by name ----------

   Saawan, 12-18: things come from the photo scan, from a ready-made library,
   or typed in. The scan's are the plan's own. This is the other two: a name
   picked or typed, then a tap on the shelf it goes on. It is saved in the
   arrangement (`extras`), is moved, binned and saved like any other thing,
   and can be removed from its move bar. It does not change the plan or the
   shopping list. */
let ownReturnFocus=null;
function closeOwn(){
  const modal=document.getElementById('v3d-own');
  if(modal) modal.classList.add('hide');
  if(ownReturnFocus&&ownReturnFocus.focus) ownReturnFocus.focus();
  ownReturnFocus=null;
}
function openOwn(){
  const modal=document.getElementById('v3d-own');
  const list=document.getElementById('v3d-own-list');
  if(!modal||!list) return;
  ownReturnFocus=document.activeElement;
  // The wall view has a button of its own for a bin.
  list.innerHTML=(mode==='3d'?'<h3 class="v3d-inv-h">Something to put things in</h3><div class="v3d-own-chips"><button type="button" class="v3d-bin-chip" data-own-bin>An empty bin</button></div>':'')
    +libraryFor(state.space).map(g=>`<h3 class="v3d-inv-h">${escapeHtml(g.label)}</h3><div class="v3d-own-chips">`
    +g.items.map(n=>`<button type="button" class="v3d-bin-chip" data-own-name="${escapeHtml(n)}">${escapeHtml(n)}</button>`).join('')+'</div>').join('');
  modal.classList.remove('hide');
  const input=document.getElementById('v3d-own-name');
  if(input){ input.value=''; if(!noHover()) input.focus(); }
}
function placeOwn(raw){
  const name=cleanItemName(raw);
  if(!name||!view||!detach||!detach.pickSurface) return;
  closeOwn();
  if(detach.clearSelection) detach.clearSelection();
  showPlaceBar(`${noHover()?'Tap':'Click'} the shelf for “${name}”.`);
  announce3d(`Choose where ${name} goes: tap a shelf in the drawing.`);
  const add3d=(to)=>setTimeout(()=>{ const next=addThing(work(),name,to.index); addAndAsk(next,next.id); });
  detach.pickSurface(surface=>{
    showPlaceBar('');
    /* Heavy things and glass go at eye level or lower: a tap above the eye
       puts them on the eye row of that wall instead, and says so. */
    const low=surface&&lowerRowFor({ name }, viewRows, surface.row, viewGeometry);
    const to=(low&&(view.surfaces||[]).find(s=>s.index===low.shelfIndex&&s.rack==null&&!s.off))||surface;
    if(view.own){
      const item=view.own.add({ name }, to);
      if(!item) return;
      markDirty();
      view._select(item);
      const over=view.overOf(item);
      if(over) askOver(item, to, over, { keep(){}, back(){ view.own.remove(item.id); } });
    }else add3d(to);
    if(to!==surface){
      const where=low.eye?'the eye-level shelf':'a lower shelf';
      toast(`${keepLowWord({ name })} are safer at eye level or lower, so “${name}” went on ${where}.`);
      announce3d(`${name} went on ${where}, not overhead.`);
    }
  });
}
function initOwn(){
  const btn=document.getElementById('v3d-own-btn');
  if(!btn) return;
  btn.classList.toggle('hide', !!state.shareView||!view);
  const modal=document.getElementById('v3d-own');
  if(!modal||btn.dataset.wired) return;
  btn.dataset.wired='1';
  btn.addEventListener('click', openOwn);
  modal.addEventListener('click',e=>{
    if(e.target===modal||e.target.closest('.modal-x')){ closeOwn(); return; }
    if(e.target.closest('[data-own-bin]')){ closeOwn(); placeBin(); return; }
    const chip=e.target.closest('[data-own-name]');
    if(chip) placeOwn(chip.dataset.ownName);
  });
  modal.addEventListener('keydown',e=>{ if(e.key==='Escape') closeOwn(); });
  const form=document.getElementById('v3d-own-form');
  if(form) form.addEventListener('submit',e=>{ e.preventDefault(); placeOwn(document.getElementById('v3d-own-name').value); });
}
function showBinPanel(id){
  const panel=document.getElementById('v3d-bin');
  if(!panel) return;
  const info=id&&view&&view.bin&&!state.shareView?view.bin.info(id):null;
  openBin=info?id:null;
  panel.classList.toggle('hide',!info);
  if(!info) return;
  const input=document.getElementById('v3d-bin-name');
  if(input&&document.activeElement!==input){ input.value=info.label; input.placeholder=info.suggestions[0]||'Name this bin'; }
  const chip=(cls,data,text,off)=>`<button type="button" class="v3d-bin-chip" ${data}${off?' disabled':''}>${escapeHtml(text)}</button>`;
  document.getElementById('v3d-bin-sugg').innerHTML=info.suggestions.filter(t=>t!==info.label)
    .map(t=>chip('',`data-bin-label="${escapeHtml(t)}"`,`Call it “${t}”`)).join('');
  document.getElementById('v3d-bin-in').innerHTML=info.inside.map(i=>chip('',`data-bin-take="${escapeHtml(i.id)}" aria-label="Take ${escapeHtml(i.name)} out"`,`${i.name} ×`)).join('');
  document.getElementById('v3d-bin-near').innerHTML=info.nearby.map(i=>chip('',`data-bin-put="${escapeHtml(i.id)}" aria-label="Put ${escapeHtml(i.name)} in${i.fits?'':' (no room)'}"`,`+ ${i.name}`)).join('');
}
function initBins(){
  const btn=document.getElementById('v3d-bin-btn');
  if(!btn) return;
  btn.classList.toggle('hide', mode!=='wall'||!!state.shareView||!view||!view.bin);
  const panel=document.getElementById('v3d-bin');
  if(!panel||btn.dataset.wired) return;
  btn.dataset.wired='1';
  btn.addEventListener('click', placeBin);
  const again=()=>{ markDirty(); if(openBin) showBinPanel(openBin); };
  panel.addEventListener('click',e=>{ binPanelPress(e, again); });
  const input=document.getElementById('v3d-bin-name');
  if(input) input.addEventListener('input',()=>{ if(view&&view.bin&&openBin){ view.bin.label(openBin, input.value); again(); } });
}
function placeBin(){
  if(!view||!detach||!detach.pickSurface) return;
  if(detach.clearSelection) detach.clearSelection();
  const { word }=mode==='wall'?wallWord():{ word:'shelf' };
  showPlaceBar(`${noHover()?'Tap':'Click'} the ${word} for the bin.`);
  announce3d(`Choose where the bin goes: tap a ${word} in the drawing.`);
  detach.pickSurface(surface=>{
    /* A bin does not hang. From the front the choice stays open for a
       tap on a shelf; with the rod open from above there is none here. */
    if(surface&&surface.kind==='rod'){
      toast('A bin stands on a shelf or the floor, not on the rod.');
      if(view.top&&view.top.current()){ showPlaceBar(''); return; }
      return false;
    }
    showPlaceBar('');
    if(!view.bin){
      // In 3D the new bin comes forward, ready for its first thing.
      setTimeout(()=>{ const next=addBin(work(),surface.index); addAndAsk(next,next.id,()=>takeApart(next.id)); });
      return;
    }
    const bin=view.bin.add(surface);
    if(!bin) return;
    markDirty();
    view._select(bin);
    const over=view.overOf(bin);
    if(over) askOver(bin, surface, over, { keep(){}, back(){ showBinPanel(null); view.bin.remove(bin.id); } });
    announce3d('Bin added. Drag things onto it, or use the list under the drawing.');
  });
}
function binPanelPress(e, again){
  if(!view||!view.bin||!openBin) return;
  const t=e.target.closest('button');
  if(!t) return;
  if(t.dataset.binTake){ view.bin.take(t.dataset.binTake); again(); }
  else if(t.dataset.binPut){
    const id=t.dataset.binPut, into=openBin, info=view.bin.info(into), one=info&&info.nearby.find(i=>i.id===id);
    const put=()=>{ view.bin.put(id, into, true); again(); };
    if(!one||one.fits) put();
    else askOver(view.items.find(i=>i.id===one.id), null, { bin:info.name, big:one.big }, { keep:put, back(){} });
  }
  else if(t.dataset.binLabel){
    view.bin.label(openBin, t.dataset.binLabel);
    const input=document.getElementById('v3d-bin-name');
    if(input) input.value=t.dataset.binLabel;
    again();
  }
  else if(t.id==='v3d-bin-remove'){ const id=openBin; showBinPanel(null); view.bin.remove(id); markDirty(); announce3d('Bin removed. What was in it is on the shelf.'); }
}

/* A new name for the chosen thing, typed where its name is. */
function closeRename(){ document.getElementById('v3d-rename')?.classList.add('hide'); }
function openRename(){
  const item=detach&&detach.selected&&detach.selected(), form=document.getElementById('v3d-rename'), input=document.getElementById('v3d-rename-name');
  if(!item||!form||!input) return;
  if(!form.classList.contains('hide')){ closeRename(); return; }
  form.classList.remove('hide');
  input.value=item.userData.name;
  input.focus(); input.select();
}
function renameChosen(){
  const item=detach&&detach.selected&&detach.selected(), text=document.getElementById('v3d-rename-name').value;
  closeRename();
  if(!item||!cleanItemName(text)||cleanItemName(text)===item.userData.name) return;
  const { itemId, planName }=item.userData;
  if(change(renameThing(work(),itemId,planName,text),{ select:itemId })) announce3d(`Now called ${cleanItemName(text)}.`);
}

function initMoveBar(){
  const bar=document.getElementById('v3d-move');
  if(!bar||bar.dataset.wired) return;
  bar.dataset.wired='1';
  document.getElementById('v3d-rename').addEventListener('submit',e=>{ e.preventDefault(); renameChosen(); });
  bar.addEventListener('keydown',e=>{ if(e.key==='Escape'&&e.target.id==='v3d-rename-name'){ e.stopPropagation(); closeRename(); bar.querySelector('[data-move="rename"]').focus(); } });
  document.getElementById('v3d-undo-btn').addEventListener('click',undoChange);
  /* A tap on the drawing chooses a thing as the finger lifts, and the bar
     comes up under that finger. The browser then sends the tap's own click to
     whatever is there now: "Look inside" was pressed by a tap that only meant
     to choose the box. The drawing works on pointer events and has no use for
     that click, so it is never sent. */
  const canvas=document.getElementById('v3d-canvas');
  if(canvas) canvas.addEventListener('touchend',e=>{ if(e.cancelable) e.preventDefault(); },{ passive:false });
  const steps={ up:[-1,0], down:[1,0], left:[0,-1], right:[0,1] };
  /* The bar can come up under the pointer, and the second press of a
     double-click on a low box then landed on whichever button was there. So
     a press on the bar, at once and on the spot of the first, is that one. */
  let last=null;
  const mark=e=>{ last={ x:e.clientX, y:e.clientY, at:e.timeStamp }; };
  if(canvas) canvas.addEventListener('pointerdown',mark);
  /* The wall view has buttons of its own, so its clicks are sent; one that
     lands on the bar as the finger lifts pressed Rename. */
  const wall=document.getElementById('v3d-wall');
  if(wall) wall.addEventListener('pointerup',mark,{ capture:true });
  bar.addEventListener('click',e=>{
    if(!last||e.detail<1||e.timeStamp-last.at>400||Math.hypot(e.clientX-last.x,e.clientY-last.y)>10) return;
    e.stopImmediatePropagation();
    const item=detach&&detach.selected&&detach.selected();
    if(mode==='3d'&&item&&canLookInside(item)) takeApart(item.userData.itemId);
  },{ capture:true });
  bar.addEventListener('click',e=>{
    const btn=e.target.closest('[data-move]');
    if(!btn||!detach) return;
    const move=btn.dataset.move;
    if(move==='done'){ detach.clearSelection&&detach.clearSelection(); return; }
    if(move==='look'){
      const item=detach.selected&&detach.selected();
      if(item) takeApart(item.userData.itemId);
      return;
    }
    if(move==='wall'){
      const item=detach.selected&&detach.selected();
      if(item&&detach.toWall&&detach.toWall()) markDirty();
      return;
    }
    if(move==='size'){
      const item=detach.selected&&detach.selected();
      if(!item||!item.userData.own||!view||!view.own||!view.own.resize) return;
      const next=SIZE_ORDER[(SIZE_ORDER.indexOf(item.userData.size||'m')+1)%SIZE_ORDER.length];
      if(view.own.resize(item.userData.id, next)){ markDirty(); sizeButton(item); announce3d(`${item.userData.name}: ${SIZE_WORD[next].toLowerCase()}.`); }
      return;
    }
    if(move==='remove'){
      const item=detach.selected&&detach.selected();
      if(item) removeItem(item);
      return;
    }
    if(move==='rename'){ openRename(); return; }
    if(move==='stack'){ if(detach.toStack) detach.toStack(); return; }
    if(move==='depth'){
      const at=detach.depthOf&&detach.depthOf();
      if(!at) return;
      // Only a bin as deep as the shelf has no back to go to.
      if(detach.toDepth(!at.back)) return;
      const word=mode==='wall'?wallWord().word:'shelf';
      toast(`No room behind the others: this ${word} is ${fmtIn(at.inches,isMetric())} deep.`);
      return;
    }
    if(steps[move]&&detach.moveSelected) detach.moveSelected(...steps[move]);
  });
}

/* ---------- editing a shelf on the drawing ----------

   Adding, removing and resizing shelves lived only under Adjust: a count
   slider and one height slider per level, below the drawing on a phone
   (Saawan, 12-11: "what about adding/removing shelves, changing the height
   of it"). This is the same geometry change, made on the shelf itself: tap
   a shelf (or the shelf's name on an item's move bar) and a bar offers
   raise, lower, add one below, remove. Every layout whose levels the Adjust
   sliders change gets it, under that layout's own noun (drawer, bay, zone).

   A surface names its level by where it stands: the board in the geometry
   nearest its height. A door bin and a hanging rod are not boards and have
   no height of their own to change. */
const SHELF_STEP_IN=1;
let shelfEdit=null;   // { board } while the bar is open
let shelfKeep=false;  // true across the rebuild the bar itself asked for

/* Which of the geometry's levels a surface is. In a unit the plan's rows and
   the geometry's levels are one list (door rows aside), so a surface is the
   level at its place in that list: the number the Adjust tab's height sliders
   give it, and a hanging rod or a worktop counts like any other. A room's
   count is boards per wall, not rows, so there a shelf row is the board
   nearest its height, and a rod, the floor and the door are no board at all. */
function shelfBoardFor(surface, geometry, resolved){
  if(!surface||!view||surface.kind==='door') return -1;
  if(!isRoomLayout(resolved.type)){
    const levels=(view.surfaces||view.shelves).filter(s=>s.kind!=='door').sort((a,b)=>a.index-b.index);
    if(levels.length===geometry.shelfCount) return levels.indexOf(surface);
  }
  if(surface.kind!=='shelf') return -1;
  const ys=boardYsFor(geometry);
  const y=Number(surface.y);
  if(!Number.isFinite(y)||!ys.length) return -1;
  let best=-1, bestD=Infinity;
  ys.forEach((by,k)=>{ const d=Math.abs(by-y); if(d<bestD){ bestD=d; best=k; } });
  return best;
}

/* Everything the scene draws, as one number, so a change that the layout
   did not answer (a bay under a bed has no height to raise) can be told
   from one it did, and taken back. */
function drawnSignature(){
  if(!view) return '';
  if(view.signature) return view.signature();
  let n=0, sum=0;
  view.scene.traverse(o=>{
    if(!o.isMesh) return;
    n++;
    const g=(o.geometry&&o.geometry.parameters)||{};
    sum+=o.position.x*1.3+o.position.y*1.7+o.position.z*0.7+o.scale.y
      +(Number(g.height)||0)*0.9+(Number(g.width)||0)*0.4+(Number(g.depth)||0)*0.2;
  });
  return `${n}:${sum.toFixed(1)}`;
}

function shelfEditAllowed(resolved){
  return !state.shareView&&resolved.type!=='fridge';
}

function renderShelfBar(){
  const bar=document.getElementById('v3d-shelf');
  if(!bar) return;
  if(!shelfEdit){ bar.classList.add('hide'); return; }
  const {geometry,resolved}=currentSceneInput();
  if(!shelfEditAllowed(resolved)||shelfEdit.board>=geometry.shelfCount){ shelfEdit=null; bar.classList.add('hide'); return; }
  const room=isRoomLayout(resolved.type);
  const many=room?'shelves':(LEVEL_NOUN[resolved.type]||'shelves');
  const one=singularLevel(many);
  const One=one.charAt(0).toUpperCase()+one.slice(1);
  const name=document.getElementById('v3d-shelf-name');
  const numbered=`${One} ${shelfEdit.board+1} of ${geometry.shelfCount}`;
  // The level's own name, read off the drawing so it is right after a board
  // is added or taken out. A room's board runs round every wall and has none.
  const levels=room||!view?[]:(view.surfaces||view.shelves).filter(s=>s.kind!=='door').sort((a,b)=>a.index-b.index);
  const at=levels.length===geometry.shelfCount?levels[shelfEdit.board]:null;
  const own=String((at&&at.row&&at.row.lv)||'');
  if(name) name.innerHTML=`${escapeHtml(own||numbered)}`
    +`<span>${own?escapeHtml(numbered)+', ':''}${fmtDim(shelfHeightInches(geometry,shelfEdit.board))} high${room?', on every wall':''}</span>`;
  const label={ up:`Raise this ${one}`, down:`Lower this ${one}`, add:`Add a ${one} below`, remove:`Remove this ${one}` };
  bar.querySelectorAll('[data-shelf]').forEach(btn=>{
    if(label[btn.dataset.shelf]) btn.setAttribute('aria-label', label[btn.dataset.shelf]);
  });
  const count=document.getElementById('v3d-shelf-count');
  const min=count?Number(count.min)||1:1;
  const boards=room||BOARD_UNIT_TYPES.includes(resolved.type);
  const remove=bar.querySelector('[data-shelf="remove"]');
  if(remove){ remove.disabled=geometry.shelfCount<=min; remove.classList.toggle('hide',!boards); }
  const add=bar.querySelector('[data-shelf="add"]');
  if(add){ add.disabled=geometry.shelfCount>=12; add.classList.toggle('hide',!boards); }
  bar.classList.remove('hide');
}

function openShelfBar(surface){
  const {geometry,resolved}=currentSceneInput();
  if(!shelfEditAllowed(resolved)) return false;
  const board=shelfBoardFor(surface, geometry, resolved);
  if(board<0) return false;
  if(detach&&detach.clearSelection) detach.clearSelection();
  shelfEdit={ board };
  renderShelfBar();
  return true;
}

function closeShelfBar(){
  shelfEdit=null;
  renderShelfBar();
}

/* Where each item is, renumbered for a board put in or taken out. A board
   is a surface index and the first part of an item's id (scene.js
   itemIdFor), so both move with the boards under them: an item dragged to
   the bottom shelf is still on the bottom shelf after one is added above
   it. What stood on a board that was taken out is left to its row, which
   the map has already moved to the board beside it. */
function placementsAfterBoardChange(placements,{ added, removed }){
  const shift=n=>(Number.isInteger(added)?(n>=added?n+1:n):(n>removed?n-1:n));
  return placements.map(p=>{
    const m=/^(\d+)-(.*)$/.exec(String(p.itemId||''));
    if(!m) return null;
    const row=Number(m[1]);
    if(Number.isInteger(removed)&&(row===removed||row===(removed>0?removed-1:1)||p.shelfIndex===removed)) return null;
    return { ...p, itemId:`${shift(row)}-${m[2]}`, shelfIndex:shift(p.shelfIndex) };
  }).filter(Boolean);
}
let placementsCarried=null;

function shelfAction(kind){
  if(!shelfEdit) return;
  if(kind==='done'){ closeShelfBar(); return; }
  const {geometry,resolved}=currentSceneInput();
  const base=dimsPreview||geometry;
  const board=shelfEdit.board;
  const moving=kind==='up'||kind==='down';
  const unit=BOARD_UNIT_TYPES.includes(resolved.type);
  if(!moving&&!unit&&!isRoomLayout(resolved.type)) return;
  // In a board unit the rows stay on their own boards (geometry.levelRows).
  const rowIds=unit?boardRowIds(activeMapV2(),resolved):undefined;
  let next=null, edit=shelfEdit, carried=null;
  if(moving){
    /* One inch a press, but always a press the drawing answers: a level
       within a few inches of the floor is drawn on it (roomBoards
       boardYsFromFracs), so the step grows until the board itself moves,
       or the neighbours stop it. */
    const dir=kind==='up'?1:-1;
    const was=shelfHeightInches(base,board);
    const drawn=boardYsFor(base)[board];
    for(let step=1;step<=24;step++){
      const tried=geometryWithShelfHeight(base,board,was+dir*step*SHELF_STEP_IN);
      if(shelfHeightInches(tried,board)===shelfHeightInches(next||base,board)) break;
      next=tried;
      if(Math.abs(boardYsFor(next)[board]-drawn)>0.05) break;
    }
    if(!next){
      toast(kind==='up'?'It is as high as it can go here.':'It is as low as it can go here.');
      return;
    }
  }else if(kind==='add'){
    next=geometryWithShelfBelow(base,board,rowIds);
    if(next.shelfCount===geometry.shelfCount){ toast('There is no room for another one there.'); return; }
    edit={ board:next.insertedAt };
    if(unit) carried=placementsAfterBoardChange(view.placements(),{ added:next.insertedAt });
    delete next.insertedAt;
  }else if(kind==='remove'){
    next=geometryWithoutShelf(base,board,rowIds);
    if(next.shelfCount===geometry.shelfCount) return;
    edit={ board:Math.min(board,next.shelfCount-1) };
    if(unit) carried=placementsAfterBoardChange(view.placements(),{ removed:board });
  }else return;

  const before={ preview:dimsPreview, drawn:drawnSignature(), edit:shelfEdit };
  const rebuild=()=>{ shelfKeep=true; try{ rebuildScene(); } finally{ shelfKeep=false; placementsCarried=null; } };
  dimsPreview=next;
  shelfEdit=edit;
  placementsCarried=carried;
  rebuild();
  if(drawnSignature()===before.drawn){
    // The layout draws this level where it is whatever the number says.
    dimsPreview=before.preview;
    shelfEdit=before.edit;
    rebuild();
    toast(moving?'This one stays where it is in this layout.':'This layout keeps the levels it has.');
    return;
  }
  markDirty();
}

function initShelfBar(){
  const bar=document.getElementById('v3d-shelf');
  if(bar&&!bar.dataset.wired){
    bar.dataset.wired='1';
    bar.addEventListener('click',e=>{
      const btn=e.target.closest('[data-shelf]');
      if(btn&&!btn.disabled) shelfAction(btn.dataset.shelf);
    });
  }
  // The shelf's name on an item's move bar opens the bar for that shelf.
  const name=document.getElementById('v3d-move-name');
  if(name&&!name.dataset.wired){
    name.dataset.wired='1';
    name.addEventListener('click',e=>{
      if(!e.target.closest('.v3d-move-shelf')||!view||!detach||!detach.selected) return;
      const item=detach.selected();
      const surface=item&&(view.surfaces||view.shelves).find(s=>s.index===item.userData.shelfIndex);
      if(surface) openShelfBar(surface);
    });
  }
}

function queueRebuild(){
  clearTimeout(rebuildTimer);
  rebuildTimer=setTimeout(rebuildScene,180);
}

/* Whether the plan on screen can be drawn front-on (js/wallView.js). */
export function wallViewAvailable(){
  return wallViewFits(state.space, currentLayout().type);
}

/* Build whichever view the mode asks for, into its own surface, and hand it
   the same drop rules. The canvas's data-layout says a 3D scene assembled
   and the wall's says the wall did; the other one is cleared. */
function buildView({ geometry, map, resolved, placements }){
  // Nobody has arranged it yet: front and back as the plan page says.
  if(!placements||!placements.length) placements=plannedPlacements(map, shelfSpace(), itemIdFor);
  const canvas=document.getElementById('v3d-canvas');
  const wallHost=document.getElementById('v3d-wall');
  const wall=mode==='wall';
  if(canvas) canvas.classList.toggle('hide', wall);
  if(wallHost) wallHost.classList.toggle('hide', !wall);
  const kids=state.household.kids.present==='yes';
  viewRows=Array.isArray(map)?map:[];
  viewGeometry=geometry||null;
  if(wall){
    if(canvas) delete canvas.dataset.layout;
    view=buildWallView({ geometry, map, placements, containers:binsCarried(), extras:ownCarried(), edits:editsCarried(), host:wallHost, layout:resolved, organizerPlan:organizerPlan(), readOnly:!!state.shareView, flashNeedKey, wall:wallFace });
    flashNeedKey='';
    wallFace=view.wall||'';
    wallHost.dataset.layout=resolved.type;
    detach=attachWallDrag(view, dragOptions(kids));
    if(wallTop&&!(view.top&&view.top.open(wallTop))) wallTop=null;
    // The move bar names this unit's levels: shelves, or drawers.
    if(!wallTop) moveBarWords(false);
  }else{
    wallTop=null; moveBarWords(false);
    if(wallHost) delete wallHost.dataset.layout;
    view=_buildScene({ geometry, map, placements, containers:binsCarried(), extras:ownCarried(), edits:editsCarried(), canvas, layout:resolved, organizerPlan:organizerPlan(), insets:coveredByButtons });
    canvas.dataset.layout=resolved.type;
    detach=_attachDrag(view, dragOptions(kids));
  }
  updateModeButton();
  initApart(takeApart, !wall);
  initAround(noHover());
  followView(wall?null:view);
  // The drawing fits below the buttons, which settle into their rows only once
  // the screen around this has been put in order.
  const built=view;
  if(!wall&&built.setSize){ built.setSize(); requestAnimationFrame(()=>{ if(view===built) built.setSize(); }); }
}

/* Take the 3D drawing apart (viewer3dApart.js), or go straight to one box of
   it. Nothing can be dragged meanwhile, so the drag rules come off and go
   back on after. */
function takeApart(id,{ now=false }={}){
  if(mode!=='3d'||!view||!view.apart||isApart()) return;
  closeShelfBar();
  cancelPlacing();
  const drawn=view;
  openApart({
    view:drawn, kindOf:organizerKind, announce:announce3d, edit:boxEdits(),
    release(){
      if(!detach) return;
      if(detach.clearSelection) detach.clearSelection();
      detach(); detach=null; showMoveBar(null);
    },
    attach(){ if(view===drawn&&!detach) detach=_attachDrag(view, dragOptions(state.household.kids.present==='yes')); },
  }, typeof id==='string'?id:null, { now });
  showUndo();
}

function updateModeButton(){
  const btn=document.getElementById('v3d-mode-btn');
  if(!btn) return;
  const fits=wallViewAvailable();
  btn.classList.toggle('hide', !fits);
  btn.textContent=mode==='wall'?'See it in 3D':'Back to wall view';
  btn.dataset.mode=mode==='wall'?'3d':'wall';
}

async function loadScene(){
  if(_buildScene) return;
  const [{ buildScene }, { attachDrag }]=await Promise.all([
    import('../three/scene.js'),
    import('../three/interact.js'),
  ]);
  _buildScene=buildScene;
  _attachDrag=attachDrag;
}

/* Where the wall view put things that the 3D view does not draw: in an added
   door rack. The 3D view keeps an item's shelf and slot, so the spot rides
   along while the shelf is the same one. */
let wallSpots=new Map();
let wallUnits=[];
const isUnitId=id=>/~\d+$/.test(String(id||''));
/* The wall view moves each bottle of "Beer bottles" on its own, as entries
   named `<itemId>~<n>`. The 3D view draws the line as one thing and does not
   report those, so they are carried past it: each remembers what stood
   before it on its shelf, nearest first, and goes back in after the first of
   those still there. (What is in a bin, and a thing added by name, the 3D
   view does draw and report.) */
function unitsOf(list, bins){
  const all=list.filter(p=>!String(p.spot||'').startsWith('in:')).map(p=>({ id:p.itemId, shelfIndex:p.shelfIndex, slot:p.slot }))
    .concat((bins||[]).map(b=>({ id:b.id, shelfIndex:b.shelfIndex, slot:b.slot })));
  return list.filter(p=>isUnitId(p.itemId)).map(u=>({ p:u,
    before:all.filter(q=>q.id!==u.itemId&&q.shelfIndex===u.shelfIndex&&q.slot<u.slot).sort((x,y)=>y.slot-x.slot).map(q=>q.id) }));
}
function placementsWithSpots(){
  const list=view.placements();
  keepBins();
  if(view.kind==='wall'){
    wallSpots=new Map(list.filter(p=>p.spot||p.lane).map(p=>[p.itemId,p]));
    wallUnits=unitsOf(list, wallBins);
    return list;
  }
  const arrangement=state.arrangement||{}, kept=(arrangement.placements||[]).filter(Boolean);
  const saved=new Map(kept.filter(p=>p.spot||p.lane).map(p=>[p.itemId,p]));
  const units=wallUnits.length?wallUnits:unitsOf(kept, arrangement.containers);
  const seen=new Map(list.concat((wallBins||[]).map(b=>({ ...b, itemId:b.id }))).map(p=>[p.itemId,p]));
  return list.map(p=>{
    const w=wallSpots.get(p.itemId)||saved.get(p.itemId);
    /* The 3D view draws what is under a riser, in a bin or at the back of a
       shelf itself and says so; one it no longer reports there was moved out
       by hand. An added door rack is the one place it does not draw. */
    if(!w||p.spot||w.shelfIndex!==p.shelfIndex||!String(w.spot||'').startsWith('rack:')) return p;
    return { ...p, spot:w.spot };
  }).concat(units.filter(u=>!seen.has(u.p.itemId)).map((u,k)=>{
    const by=u.before.map(id=>seen.get(id)).find(q=>q&&q.shelfIndex===u.p.shelfIndex);
    return { ...u.p, slot:(by?by.slot:-1)+0.5+k*0.001 };
  }));
}

/* Wall view to 3D and back. What was moved is carried across, saved or not,
   so the preview shows the arrangement being worked on. */
async function switchMode(next){
  if(next===mode||!view) return;
  closeApart({ now:true });
  const carried=placementsWithSpots();
  closeShelfBar();
  if(detach){ detach(); detach=null; showMoveBar(null); showPlaceBar(''); showBinPanel(null); }
  view.dispose(); view=null;
  mode=next; lastMode=next;
  const canvas=document.getElementById('v3d-canvas');
  const wallHost=document.getElementById('v3d-wall');
  if(canvas) canvas.classList.toggle('hide', next==='wall');
  if(wallHost) wallHost.classList.toggle('hide', next!=='wall');
  if(next==='3d'){
    const status=document.getElementById('v3d-status');
    if(status) status.textContent='Loading 3D view…';
    try{ await loadScene(); }
    catch(e){
      if(status) status.textContent='The 3D view could not load. The wall view has everything you need.';
      mode='wall'; lastMode='wall';
      placementsCarried=carried;
      try{ rebuildScene(); } finally{ placementsCarried=null; }
      return;
    }
    const hasWidth=()=>!!(canvas&&canvas.clientWidth);
    for(let i=0;i<20 && !hasWidth();i++) await new Promise(r=>requestAnimationFrame(r));
    if(getCurrentScreen()!=='viewer3d') return;
  }
  placementsCarried=carried;
  try{ rebuildScene(); } finally{ placementsCarried=null; }
  updateHeading();
}

function initModeButton(){
  const btn=document.getElementById('v3d-mode-btn');
  if(!btn||btn.dataset.wired) return;
  btn.dataset.wired='1';
  btn.addEventListener('click', ()=>{ switchMode(btn.dataset.mode); });
}

function rebuildScene(){
  if(mode==='3d'&&!_buildScene) return;
  const canvas=document.getElementById('v3d-canvas');
  if(!canvas) return;
  closeApart({ now:true });
  const placements=placementsCarried||(view?view.placements():
    (state.arrangement&&state.arrangement.placements)||[]);
  if(!redrawing){ keepBins(); undoTo=null; showUndo(); }
  if(detach){ detach(); detach=null; showMoveBar(null); showPlaceBar(''); showBinPanel(null); }
  // The new drawing is seen from where the reader had turned the old one to.
  const pose=view&&view.cameraPose?view.cameraPose():null;
  if(view){ view.dispose(); view=null; }

  const {geometry,map,resolved,sourceGeometry}=currentSceneInput();
  if(!redrawing) wallEdits=moveEdits(editsCarried(), viewRows, map, itemIdFor);
  buildView({ geometry, map, resolved, placements });
  view.setSize();
  if(pose&&view.setCameraPose) view.setCameraPose(pose);
  exposeView();
  populateZones(map, resolved, geometry);
  initZoneLabelToggle();
  applyZoneLabelPref();
  populateOrganizers();
  populateAddOrganizer();
  initInventory();
  initBins();
  initOwn();
  initDimSliders(geometry, resolved);
  initShelfBar();
  // A rebuild the bar did not ask for (a chip, a slider) may have renumbered
  // the levels under it, so it closes; its own rebuild keeps it on its level.
  if(!shelfKeep) shelfEdit=null;
  renderShelfBar();
  initStructureControls(geometry,resolved);
  updateStatus(geometry, resolved, sourceGeometry);
}

/* Each open takes a ticket. Leaving while the scene module loads used to
   build anyway, against the hidden canvas (0 wide, so the buffer took the
   640px fallback), and the next open reused that view at the wrong size.
   An open that is no longer the latest, or whose screen was left, stops
   before it builds, so the next open builds at the real size. */
let openTicket=0;
export async function openViewer3d(opts={}){
  const asked=opts&&typeof opts==='object'?opts:{};
  if(!asked.resume){ wallSpots=new Map(); wallUnits=[]; wallBins=null; wallOwn=null; wallEdits=null; undoTo=null; wallTop=null; wallFace=''; filledAnyway.clear(); }
  go('viewer3d');
  /* A share-link visitor can look but not write. The report already hides its
     owner-only controls this way; the viewer had no equivalent, so Save
     arrangement was live for someone whose writes are blocked further down —
     it reported "Arrangement saved" and stored nothing at all. */
  document.querySelectorAll('#screen-viewer3d [data-owner-only]')
    .forEach(b=>b.classList.toggle('hide', !!state.shareView));
  const status=document.getElementById('v3d-status');
  if(view) return;
  restoreArrangementOptions();
  /* The wall view where it fits and was asked for (openPlanView, the plan's
     own buttons); 3D otherwise, which is also what a bare openViewer3d()
     gets. Back or Forward onto the screen reopens the view last shown. */
  const wanted=asked.resume?lastMode:(asked.mode||'3d');
  mode=wanted==='wall'&&wallViewAvailable()?'wall':'3d';
  lastMode=mode;
  initModeButton();
  // Every fresh open lands on View, whatever panel was up when the screen
  // was last left; a rebuild (rebuildScene) never touches the tabs.
  initPanelTabs();
  initKeysButton();
  selectPanel('view');
  const canvas=document.getElementById('v3d-canvas');
  status.textContent=mode==='wall'?'':'Loading 3D view…';
  const ticket=++openTicket;
  const abandoned=()=>ticket!==openTicket || getCurrentScreen()!=='viewer3d';
  try{
    canvas.classList.toggle('hide', mode==='wall');
    const wallHost=document.getElementById('v3d-wall');
    if(wallHost) wallHost.classList.toggle('hide', mode!=='wall');
    if(mode==='3d'){
      await loadScene();
      for(let i=0;i<20 && !canvas.clientWidth;i++){
        await new Promise(r=>requestAnimationFrame(r));
      }
    }
    if(abandoned()) return;
    const {geometry,map,resolved,sourceGeometry}=currentSceneInput();
    const placements=(state.arrangement && state.arrangement.placements)||[];
    buildView({ geometry, map, resolved, placements });
    if(mode==='wall') view.setSize();
    initMoveBar();
    initShelfBar();
    resizeHandler=()=>{ if(view) view.setSize(); resizeApart(); };
    addEventListener('resize', resizeHandler);
    openViewer3d._retried=false;
    /* The canvas is a permanent DOM node — go() only toggles .active — and
       {once:true} only removes a handler that actually fires. Every open and
       every "reset arrangement" used to add one more, so a session that
       revisited the 3D view accumulated them. Keep a reference and take it off
       in disposeViewer3d instead. */
    contextLostHandler=()=>{ disposeViewer3d(); };
    canvas.addEventListener('webglcontextlost', contextLostHandler, { once:true });

    updateHeading();

    exposeView();
    populateZones(map, resolved, geometry);
    initZoneLabelToggle();
    applyZoneLabelPref();
    populateOrganizers();
    populateAddOrganizer();
    initInventory();
    initBins();
    initOwn();
    initLayoutChips(resolved);
    initDimSliders(geometry, resolved);
    initStructureControls(geometry,resolved);
    updateStatus(geometry, resolved, sourceGeometry);
  }catch(e){
    console.error('3D viewer failed', e);
    if(!openViewer3d._retried){
      openViewer3d._retried=true;
      disposeViewer3d();
      await new Promise(r=>setTimeout(r, 700));
      return openViewer3d();
    }
    openViewer3d._retried=false;
    // A context failure is its own thing and has real advice; anything else
    // still shows the underlying reason.
    if((e&&e.code==='webgl-unavailable')||/webgl|context/i.test(String((e&&e.message)||e))){
      // e.cause is the last thing WebGLRenderer threw; e.message is our own
      // label, which tells the user nothing they can act on.
      status.innerHTML=webglHelpMessage((e&&e.cause&&e.cause.message)||(e&&e.message));
      return;
    }
    const why=String((e&&e.message)||e).slice(0,140);
    status.innerHTML='The 3D view could not load ('+escapeHtml(why)+'). The plan above has everything you need.';
  }
}

/* Whose space this is, said the same way by the heading, the intro and the
   status line. "Your space, standing up" over "the model matches your space's
   layout and size" was printed over the landing page's sample pantry, to a
   visitor who had answered nothing, and over a shared plan, to a visitor
   looking at somebody else's. Three readers, and it was true for one. */
function provenance(){
  if(state.shareView) return 'shared';
  if(planFromPhotos()) return 'photos';
  if(planIsSample()) return 'sample';
  return 'answers';
}

function updateHeading(){
  const kind=provenance();
  const name=midSentence((state.ai&&state.ai.spaceType)||state.space||'space');
  const title=document.getElementById('v3d-title');
  const ww=wallWord();
  const tail=mode==='wall'?`${ww.word} by ${ww.word}`:'standing up';
  if(title) title.textContent = kind==='shared' ? `The ${name}, ${tail}`
    : kind==='sample' ? `The sample ${name}, ${tail}`
    : `Your ${name}, ${tail}`;
  // The drawing's accessible name says whose space it is, the way the title does.
  const canvas=document.getElementById('v3d-canvas');
  if(canvas) canvas.setAttribute('aria-label', 'Three-dimensional drawing of '
    + (kind==='shared' ? `the ${name}` : kind==='sample' ? `the sample ${name}` : `your ${name}`));
  const intro=document.getElementById('v3d-intro');
  if(intro) intro.textContent = (mode==='wall'
    ? (noHover()
      ? `Drag things from ${ww.word} to ${ww.word}, or tap one for more. `
      : `Drag things from ${ww.word} to ${ww.word}, or click one for more. `)
    : noHover()
    ? 'Drag to turn it, pinch to zoom, tap anything for more. '
    : 'Drag to turn it, scroll to zoom, click anything for more. ')
    + {
    shared: 'Drawn from this plan\'s layout and size.',
    photos: 'Drawn from your photos and answers.',
    sample: `This is our sample ${name}, not your space.`,
    answers: 'No photos were added, so it follows your answers.',
  }[kind];
}

function updateStatus(geometry, resolved, sourceGeometry=geometry){
  const status=document.getElementById('v3d-status');
  if(!status) return;
  const label=ARCHETYPE_LABELS[resolved.type]||resolved.type;
  const kind=provenance();
  const photos=planFromPhotos();
  // A visitor on a share link is reading somebody else's tape measure.
  const whose = kind==='shared' ? 'the plan\'s' : 'your';
  /* `geometry.estimated` is true of every demo scenario as well as of a real
     analysis without measurements, so on its own it does not say a photo was
     read. Only a plan that came from one gets to say so; the sample says
     whose size it is drawn at, and a share view drops the advice to add
     measurements, which the visitor cannot do. */
  let note = !geometry.estimated
    ? `Built from ${whose} measurements: ${fmtIn(sourceGeometry.width, isMetric())}w × ${fmtIn(sourceGeometry.height, isMetric())}h × ${fmtIn(sourceGeometry.depth, isMetric())}d.`
    : kind==='sample' ? 'Dimensions are the sample\'s, not yours. Plan your own space to see it at your size.'
    : kind==='shared' ? (photos ? 'Dimensions are estimated from the plan\'s photos.' : 'Dimensions are a typical size for this kind of space.')
    : photos ? 'Dimensions are estimated from your photos. Add measurements in the wizard for exact scale.'
    : 'Dimensions are a typical size for this setup. Add measurements in the wizard for exact scale.';
  const sourceDesc={
    override:'your selection.',
    /* resolveLayout also answers 'ai' for a plan that carries a layout and no
       setup at all, which is every shared plan, whatever the plan came from. */
    ai: photos ? `matched from ${whose} photos.` : 'from the plan\'s layout.',
    setup: kind==='sample' ? 'the sample\'s layout.' : 'from your setup choice.',
    scenario:'from the space type.',
    default:'default layout.',
  };
  /* When the shape came from the setup the user picked, name their choice.
     "Shown as Shelves — from your setup choice" printed the archetype instead,
     so someone who chose "Reach-in" was told it was Shelves, and a Butler's
     pantry was labelled "Counter + uppers" — the name of a card in a different
     room they never saw. It reads as though the answer was lost. */
  const chosen = resolved.source==='setup' && state.setupLabel && kind!=='sample';
  /* When the setup the user picked and the archetype it draws as are the same
     word, naming both produced "Shown as your cabinet, drawn as Cabinet" — a
     sentence that says one thing twice and reads like a bug. */
  const sameWord = chosen && state.setupLabel.toLowerCase()===String(label).toLowerCase();
  /* A fridge is drawn as the card itself (js/three/fridgePlan.js), so it
     is named once, by the card's full noun: "your French-door fridge", not
     "your french door, drawn as Fridge". */
  const cardNoun = chosen && resolved.type==='fridge' && SETUP_NOUN[state.setup] ? SETUP_NOUN[state.setup][0] : null;
  note += cardNoun
    ? ` Shown as your ${midSentence(cardNoun)}.`
    : chosen
    ? (sameWord
        ? ` Shown as your ${midSentence(state.setupLabel)}.`
        : ` Shown as your ${midSentence(state.setupLabel)}, drawn as ${label}.`)
    : ' Shown as '+label+': '+(sourceDesc[resolved.source]||sourceDesc.default);
  if(resolved.type==='under-sink') note+=sourceGeometry.height!==geometry.height
    ?` Vanity shown at ${geometry.height} inches so the fixture stays realistic.`
    :' Vanity height is limited to a realistic 28–42 inches.';
  note+=' Item and organizer quantity adjust to measured capacity. Checked shopping products use catalog dimensions.';
  if(dirty) note+=' Save arrangement to keep these changes.';
  status.textContent=note;
}

let dirty=false;
function markDirty(){
  dirty=true;
  const btn=document.getElementById('v3d-save');
  if(btn) btn.disabled=false;
}

const risersShown=()=>view.items.filter(i=>view.kind==='wall'?i.riserKind:i.userData.organizer&&i.userData.organizer.userData.type==='riser')
  .map(i=>String(i.userData.itemId));

/* Saving and resetting both change what fits. Resolve the cart first so
   saved rows and local drafts pair that geometry with the same selections. */
function persistArrangement(){
  const previous=state.shopping;
  redrawShelves();
  if(getSession()) updateSpacePatch({ arrangement:state.arrangement, shopping:state.shopping });
  else persistGuestDraft();
  return state.shopping?.some((s,i)=>s.checked!==previous?.[i]?.checked);
}

export function saveArrangement(){
  if(!view) return;
  /* Defence in depth behind the hidden button: persistGuestDraft early-returns
     in a share view and updateSpacePatch no-ops without an activeSpaceId, so
     reaching here would have toasted success over two silent no-ops. */
  if(state.shareView){ toast('This is a shared plan. Start your own to save changes.'); return; }
  const {geometry,resolved,sourceGeometry}=currentSceneInput();
  state.arrangement={
    version:ARRANGEMENT_VERSION,geometry,placements:placementsWithSpots(),containers:binsCarried(),extras:ownCarried(),
    // Names, box lists and removals made here, when there are any.
    ...(Object.keys(editsCarried()).length?{ contents:editsCarried() }:{}),
    // Which things stand on a riser, for the plan's own drawing.
    risers:risersShown(),
    layoutOverride,lSide:lSideChoice,shelfPlacement,
    // The wall of a walk-in or an L last faced in the wall view, to open on next time.
    ...(wallFace?{ faceWall:wallFace }:{}),
  };
  const selectionChanged=persistArrangement();
  dirty=false;
  const btn=document.getElementById('v3d-save');
  if(btn) btn.disabled=true;
  if(selectionChanged){
    clearTimeout(rebuildTimer);
    rebuildScene();
  }else updateStatus(geometry,resolved,sourceGeometry);
  toast(selectionChanged?'Arrangement saved. Shopping list updated for fit.':'Arrangement saved');
}

export function resetArrangement(){
  if(state.shareView) return;
  state.arrangement=null;
  filledAnyway.clear();
  wallBins=null; wallOwn=null; wallEdits=null; undoTo=null;
  layoutOverride=null;
  setLiveLayoutOverride(null);
  dimsPreview=null;
  unitLevels=null;
  lSideChoice='auto';
  shelfPlacement='center';
  disposeViewer3d();
  persistArrangement();
  openViewer3d({ mode:lastMode });
  toast('Back to the recommended arrangement');
}

export function disposeViewer3d(){
  clearTimeout(rebuildTimer);
  setLiveLayoutOverride(null);
  const btn=document.getElementById('v3d-save');
  if(btn) btn.disabled=true;
  closeApart({ now:true });
  closeShelfBar();
  if(detach){ detach(); detach=null; showMoveBar(null); showPlaceBar(''); }
  if(resizeHandler){ removeEventListener('resize', resizeHandler); resizeHandler=null; }
  if(contextLostHandler){
    const canvas=document.getElementById('v3d-canvas');
    if(canvas) canvas.removeEventListener('webglcontextlost', contextLostHandler);
    contextLostHandler=null;
  }
  if(view){ view.dispose(); view=null; }
  dirty=false;
}

/* The plan's own way in: the wall view for a layout it draws, 3D for the
   rest (main.js exposes it to the buttons). */
export function openPlanView(){
  if(!view) restoreArrangementOptions();
  return openViewer3d({ mode:wallViewAvailable()?'wall':'3d' });
}

export function openViewer3dResume(){
  return openViewer3d({ resume:true });
}

const ZONE_COLORS=['var(--honey)','var(--primary-bg)','var(--sage-bg)','var(--surface-3)','var(--primary-line)'];
// The two organizers that hang rather than sit, singular and plural, for the
// sentence that says they are not in the drawing.
const MOUNTED_NOUNS={'door-rack':['a door rack','door racks'],'hook-rack':['a hook rack','hook racks']};

const ORGANIZER_LABELS={
  'clear-bin':'Clear bins','tray':'Trays','basket':'Woven baskets','divider':'Drawer dividers',
  'turntable':'Turntables','riser':'Shelf risers','door-rack':'Door racks','hook-rack':'Hook racks',
};

/* Adding an organizer here is a PURCHASE. It appends a productNeed to the
   plan, so it shows up on the shopping list and in the cost, and it is marked
   addedByUser so the report can say who asked for it — the rest of that list is
   what the model recommended from the photos, and a plan that quietly mixes the
   two is claiming credit for the user's own idea.

   maxDims comes from the level it is going on, so the fit badge and the
   "does not fit" warning mean the same thing for an added item as for a
   recommended one. Depth is the shelf's, by the same rule fitFor applies
   (js/catalog.js shelfDepthFor): for a walk-in, geometry.depth is the room,
   and an item added here used to be capped at 72 inches under a badge that
   said the shelves were 14.

   The headroom is the gap from the row's board up to the next one, or to
   the top panel, as the scene draws it (the same clamps and floor snap,
   and the gap the card's row check reads). This read the gap to the board
   BELOW, so the sample plan's top shelf, 5 inches under the top panel,
   printed "Max 17h" on an added organizer's card and in the exported list.

   In a room the level is a row on one wall's board, not a tier of the whole
   room: its width is that wall's run and its headroom that board's gap, read
   from the same room plan the builders draw from. A floor row, one the
   plan files under the floor or one whose surface is the floor wherever it
   is filed, is the room's floor run (roomFloorRun), the length and headroom
   the builders draw it with. It used to fall through to the unit rule, or
   take its wall's board, so a walk-in's floor was given a limit that
   neither the scene (a fixed 10 inches then) nor the card used. Both are
   roomRowRun's (js/three/roomBoards.js), which the card's row check reads
   too. A row the plan cannot place still falls through. */
function shelfMaxDims(geometry, levelIndex, archetype, layout=null){
  const rows=Math.max(1,geometry.shelfCount||1);
  const usableDepth=Math.max(4,shelfDepthFor({w_in:geometry.width, d_in:geometry.depth}, archetype)||(geometry.depth||14));
  const usableWidth=Math.max(4,(geometry.width||30)-1);
  const map=activeMapV2();
  const row=map[levelIndex];
  const idx=row&&Number.isInteger(row.shelfIndex)?row.shelfIndex:levelIndex;
  const g=normalizeViewerGeometry(geometry, archetype);
  const gaps=gapsAboveFor(boardYsFromFracs(g.shelfYFracs, g.height), g.height);
  /* The height is the tallest whole inch the scene passes under that gap
     (its clearance, the gap less the board over it). round(gap - 1) could
     print up to a quarter inch over it: "Max 21h" on a walk-in floor the
     scene clears to 20.9, when the card had no row check for a room to
     catch it. */
  const size=(width,gap)=>({
    w_in:Math.round(Math.max(4,width)),
    h_in:Math.max(3,Math.floor(plainBoardClearance(gap)+1e-9)),
    d_in:Math.round(usableDepth),
  });
  if(isRoomLayout(archetype)){
    const run=roomRowRun({ type:archetype, geometry, map, layout:layout||currentLayout(map), index:idx });
    if(run) return size(run.length-1, run.gap);
  }
  /* A cabinet's or reach-in's door rack rows are not boards (layouts/
     cabinet.js, shelves.js): a shelf row sits on the board its place among
     the shelf rows gives it. */
  const resolved=layout||currentLayout(map);
  if(hangsDoorRows({ ...resolved, type:archetype })){
    if(doorRowsOf(map, resolved).size){
      const c=cabinetShelfGeometry(geometry, map, resolved);
      const board=shelfRowsOf(map, resolved).indexOf(idx);
      const cGaps=gapsAboveFor(boardYsFromFracs(c.shelfYFracs, c.height), c.height);
      if(board>=0&&board<cGaps.length) return size(usableWidth, cGaps[board]);
    }
  }
  if(archetype==='fridge'){
    const resolved=layout||currentLayout(map);
    const run=fridgeRowRun({ setup:resolved&&resolved.setup, map, layout:resolved, geometry:g, index:idx });
    if(run) return size(run.length, run.gap);
  }
  return size(usableWidth, gaps[idx]??g.height/rows);
}

function populateAddOrganizer(){
  const wrap=document.getElementById('v3d-add-organizer');
  if(!wrap) return;
  // Same gate as the panel above: someone using only what they own is not shown
  // a way to add a purchase.
  wrap.classList.toggle('hide',!state.upgrades||!!state.shareView);
  if(!state.upgrades||state.shareView) return;
  const typeSel=document.getElementById('v3d-add-type');
  const levelSel=document.getElementById('v3d-add-level');
  const btn=document.getElementById('v3d-add-btn');
  if(!typeSel||!levelSel||!btn) return;
  if(!typeSel.options.length){
    typeSel.innerHTML=PRODUCT_TYPES.map(t=>`<option value="${t}">${escapeHtml(TYPE_LABEL[t]||t)}</option>`).join('');
  }
  const rows=activeMapV2();
  levelSel.innerHTML=rows.map((m,i)=>`<option value="${i}">${escapeHtml(m.lv||('Level '+(i+1)))}</option>`).join('');
  btn.onclick=()=>{
    const type=typeSel.value;
    const idx=Math.max(0,Math.min(rows.length-1,Number(levelSel.value)||0));
    const level=rows[idx];
    const {geometry,resolved}=currentSceneInput();
    const need={
      type, qty:1,
      purpose:`You added this from the 3D view for the ${(level.lv||'shelf').toLowerCase()}.`,
      targetZone:level.lv||`Level ${idx+1}`,
      maxDims:shelfMaxDims(geometry,idx,resolved.type,resolved),
      priority:'nice',
      addedByUser:true,
    };
    if(addProductNeed(need)){
      markDirty();
      queueRebuild();
      populateAddOrganizer();
      toast(`${TYPE_LABEL[type]||type} added to your shopping list.`);
    }
  };
}

/* ---------- the inventory: pick a product, then tap where it goes ----------

   The add control above offers eleven types from two dropdowns. This is the
   same purchase (addProductNeed, addedByUser) chosen the way a shelf is
   stocked: a tray of the catalog's real products for this space, each with
   its picture, size and price, and then a tap on the shelf it is for.

   A type is listed as a bare type only where the catalog has no product of
   it for this space (Saawan, 12-11: the products "along with the generics,
   as long as they're not duplicates"), so nothing appears twice. */
export function inventoryEntries(products, space){
  const live=(products||[]).filter(p=>p.available!==false&&inSpace(p, space)&&PRODUCT_TYPES.includes(p.type));
  const listedHere=p=>Array.isArray(p.library_spaces)&&p.library_spaces.includes(space)?0:1;
  return PRODUCT_TYPES.map(type=>{
    const ofType=live.filter(p=>p.type===type)
      .sort((a,b)=>listedHere(a)-listedHere(b)||a.price_usd-b.price_usd);
    return { type, label:TYPE_LABEL[type]||type,
      items:ofType.length?ofType.map(product=>({ type, product })):[{ type, product:null }] };
  });
}

const dimsText=d=>d?`${d.w} w × ${d.d} d × ${d.h} h in`:'';

function inventoryCard(entry){
  const p=entry.product;
  const label=TYPE_LABEL[entry.type]||entry.type;
  if(!p){
    return `<button type="button" class="v3d-inv-card" data-type="${entry.type}">
      <span class="v3d-inv-thumb v3d-inv-generic" aria-hidden="true">+</span>
      <span class="v3d-inv-text"><strong>${escapeHtml(label)}, any make</strong>
      <span>No listed product for this space yet. Added as a type you can shop for.</span></span></button>`;
  }
  const img=p.img?`<img class="v3d-inv-thumb" src="${escapeHtml(p.img)}" alt="" loading="lazy" width="64" height="64">`
    :'<span class="v3d-inv-thumb v3d-inv-generic" aria-hidden="true">+</span>';
  const price=p.price_usd==null?'':`$${Number(p.price_usd).toFixed(2)}`;
  return `<button type="button" class="v3d-inv-card" data-type="${entry.type}" data-product="${escapeHtml(p.id)}">
    ${img}<span class="v3d-inv-text"><strong>${escapeHtml(p.name)}</strong>
    <span>${escapeHtml([dimsText(p.dims_in), price, p.retailer].filter(Boolean).join(' · '))}</span></span></button>`;
}

let invReturnFocus=null;
function closeInventory(){
  const modal=document.getElementById('v3d-inv');
  if(modal) modal.classList.add('hide');
  if(invReturnFocus&&invReturnFocus.focus) invReturnFocus.focus();
  invReturnFocus=null;
}

async function openInventory(){
  const modal=document.getElementById('v3d-inv');
  const list=document.getElementById('v3d-inv-list');
  if(!modal||!list) return;
  invReturnFocus=document.activeElement;
  await loadCatalog();
  const groups=inventoryEntries(catalogProducts(), state.space);
  const illustrated=groups.some(g=>g.items.some(e=>e.product&&e.product.img_kind==='illustrative'));
  list.innerHTML=groups.map(g=>`<h3 class="v3d-inv-h">${escapeHtml(g.label)}</h3>${g.items.map(inventoryCard).join('')}`).join('');
  const note=document.getElementById('v3d-inv-note');
  if(note) note.classList.toggle('hide',!illustrated);
  modal.classList.remove('hide');
  const close=modal.querySelector('.modal-x');
  if(close) close.focus();
}

function showPlaceBar(text){
  const bar=document.getElementById('v3d-place');
  const label=document.getElementById('v3d-place-text');
  if(!bar||!label) return;
  bar.classList.toggle('hide',!text);
  if(text) barSide(bar);
  if(text){ label.textContent=text; undoTo=null; showUndo(); }
}
function cancelPlacing(){
  showPlaceBar('');
  if(detach&&detach.pickSurface) detach.pickSurface(null);
}

function needFor(entry, level, idx){
  const {geometry,resolved}=currentSceneInput();
  const where=level?(level.lv||`Level ${idx+1}`):'';
  return {
    type:entry.type, qty:1,
    purpose:level?`You added this from the 3D view for the ${where.toLowerCase()}.`:'You added this from the 3D view.',
    targetZone:where,
    maxDims:level?shelfMaxDims(geometry,idx,resolved.type,resolved):null,
    priority:'nice',
    addedByUser:true,
    ...(entry.product?{ pickedProductId:entry.product.id }:{}),
  };
}

let flashNeedKey='';
function commitInventoryNeed(entry, need){
  if(!addProductNeed(need)) return false;
  flashNeedKey=need.pickedProductId||needKeyFor(need);
  markDirty();
  queueRebuild();
  populateAddOrganizer();
  const name=entry.product?entry.product.name:(TYPE_LABEL[entry.type]||entry.type);
  toast(`${name.length>48?name.slice(0,47)+'…':name} added to your shopping list.`);
  return true;
}

function chooseInventoryEntry(entry){
  closeInventory();
  const visual=visualTypeFor({ type:entry.type });
  /* Labels and latches are not drawn, and a door or hook rack hangs where
     most drawings have no surface for it: nothing to tap, so they go
     straight on the list. */
  /* In the wall view a door rack hangs on the drawn door, in a bin of its
     own the reader can fill. */
  if(visual==='door-rack'&&mode==='wall'&&view&&Array.isArray(view.surfaces)){
    const door=view.surfaces.find(sf=>sf.kind==='door'&&sf.row&&sf.rack==null);
    if(door){
      const rows=activeMapV2();
      const idx=rows.indexOf(door.row);
      commitInventoryNeed(entry, needFor(entry, door.row, idx<0?door.index:idx));
      return;
    }
  }
  if(!visual||isMountedOrganizer(visual)||!detach||!detach.pickSurface){
    commitInventoryNeed(entry, needFor(entry, null, 0));
    return;
  }
  const kind=(TYPE_LABEL[entry.type]||entry.type).toLowerCase();
  showPlaceBar(`${noHover()?"Tap":"Click"} the shelf for the ${kind}.`);
  announce3d(`Choose where the ${kind} goes: tap a shelf in the drawing.`);
  detach.pickSurface(surface=>{
    const rows=activeMapV2();
    let idx=rows.findIndex(r=>r===surface.row);
    if(idx<0) idx=rows.findIndex(r=>r.shelfIndex===surface.index);
    if(idx<0) idx=Math.max(0, Math.min(rows.length-1, surface.index));
    const level=rows[idx];
    const need=needFor(entry, level, idx);
    if(entry.product&&fitFor(entry.product, need)==='no-fit'){
      const m=need.maxDims;
      showPlaceBar('');
      setTimeout(()=>askAnyway({ title:'That one does not fit', text:`The ${(level.lv||'shelf').toLowerCase()} has room for ${m?`${m.w_in} w × ${m.d_in} d × ${m.h_in} h in`:'less than that'}.`,
        yes:'Add it anyway', no:'Pick another shelf', keep:()=>commitInventoryNeed(entry, need), back:()=>chooseInventoryEntry(entry) }));
      return;
    }
    showPlaceBar('');
    return commitInventoryNeed(entry, need);
  });
}

function initInventory(){
  const btn=document.getElementById('v3d-inv-btn');
  if(!btn) return;
  // The add control's gate: no purchases for "use what I have", none for a share link.
  btn.classList.toggle('hide',!state.upgrades||!!state.shareView);
  if(btn.dataset.wired) return;
  btn.dataset.wired='1';
  btn.addEventListener('click', openInventory);
  const modal=document.getElementById('v3d-inv');
  if(modal){
    modal.addEventListener('click',e=>{
      if(e.target===modal||e.target.closest('.modal-x')){ closeInventory(); return; }
      const card=e.target.closest('.v3d-inv-card');
      if(!card) return;
      const product=card.dataset.product?catalogProducts().find(p=>p.id===card.dataset.product)||null:null;
      chooseInventoryEntry({ type:card.dataset.type, product });
    });
    modal.addEventListener('keydown',e=>{ if(e.key==='Escape') closeInventory(); });
  }
  const cancel=document.getElementById('v3d-place-cancel');
  if(cancel) cancel.addEventListener('click', cancelPlacing);
}

function populateOrganizers(){
  const wrap=document.getElementById('v3d-organizer-list');
  const section=document.getElementById('v3d-organizers');
  const fitNote=document.getElementById('v3d-fit-note');
  if(!wrap||!section||!view) return;
  /* Someone who answered "Use what I have" was still shown "12 × Clear bins"
     under "These match your plan", with an amber warning that nine groups did
     not fit — products they never asked for and cannot act on. The organizers
     are derived from the scene regardless of the shopping answer, so gate the
     panel on the upsell actually being on. */
  if(!state.upgrades){
    section.classList.add('hide');
    if(fitNote) fitNote.classList.add('hide');
    return;
  }
  const organizers=view.organizers||[];
  /* The products named and the fit of each type are read off the scene
     objects as before; which group a type lands in is groupOrganizers
     (js/three/organizerKinds.js), shared with its unit test. */
  const byType=new Map();
  organizers.forEach(organizer=>{
    const type=organizer.userData.type;
    const current=byType.get(type)||{products:new Set(),issues:0};
    const spec=organizer.userData.spec||{};
    if(spec.productName) current.products.add(spec.productName);
    /* Only a PURCHASE can fail to fit in a way worth warning about. Style- and
       reuse-sourced organizers are drawn because the plan's vocabulary implies
       them, not because anyone bought them, and counting those made the note
       say "selected organizer groups do not fully fit" about objects nobody
       selected — including on a plan whose only purchase was a label set. */
    if(organizer.userData.fits===false&&spec.source==='plan') current.issues++;
    byType.set(type,current);
  });
  /* Three groups, because "These match your plan" was true of one of them.
     What is on the shopping list is counted by quantity, since each is a
     thing to buy. What the plan says is already owned, and what is drawn
     only to match the style picked, is counted by the zones it appears in:
     those are drawn once per zone, and "32 × Woven baskets" over a look
     nobody is buying read as a bill. */
  const groups=groupOrganizers(organizers);
  const any=groups.list.length+groups.reuse.length+groups.style.length>0;
  section.classList.toggle('hide',!any);
  const label=type=>escapeHtml(ORGANIZER_LABELS[type]||type);
  const chip=(entry,text)=>{
    const seen=byType.get(entry.type);
    const title=seen?[...seen.products].join(' · '):'';
    return `<span class="v3d-organizer-chip" data-type="${entry.type}"${title?` title="${escapeHtml(title)}"`:''}><i></i>${text}</span>`;
  };
  const zones=n=>`in ${n} zone${n===1?'':'s'}`;
  const group=(heading,chips,note)=>chips.length
    ?`<h3 class="v3d-org-h">${heading}</h3><div class="v3d-org-chips">${chips.join('')}</div>${note?`<p class="small muted v3d-org-note">${note}</p>`:''}`
    :'';
  // A share-link visitor is reading somebody else's plan: not their list,
  // not their additions, not their style.
  const shared=!!state.shareView;
  const added=shared?' (added by hand)':' (you added)';
  wrap.innerHTML=
    group(shared?'On the shopping list':'On your shopping list',
      groups.list.map(entry=>chip(entry,`${entry.qty} × ${label(entry.type)}${entry.addedByUser?added:''}`)),'')
    +group(shared?'Using what is already there':'Using what you already have',
      groups.reuse.map(entry=>chip(entry,`${label(entry.type)} ${zones(entry.zones)}`)),
      shared?'Drawn from what the plan says is already owned; nothing to buy.':'Drawn from what your plan says you own; nothing to buy.')
    +(groups.styleChosen
      ? group(shared?'Shown to match the style':'Shown to match your style',
        groups.style.map(entry=>chip(entry,`${label(entry.type)} ${zones(entry.zones)}`)),
        shared?'A look, not a purchase: these are drawn to match the style the plan picked.':'A look, not a purchase: these are drawn to match the style you picked.')
      : group('Shown as an example',
        groups.style.map(entry=>chip(entry,`${label(entry.type)} ${zones(entry.zones)}`)),
        'A look, not a purchase: one way these zones could be organized.'));
  const issueCount=[...byType.values()].reduce((sum,entry)=>sum+entry.issues,0);
  const unplaced=Math.max(0,Number(view.unplacedOrganizerQty)||0);
  /* A door rack or a hook rack hangs on a door or a wall, and most layouts
     draw neither. Those used to be counted with the leftovers, under a note
     that said the levels they were meant for were full and offered to add a
     shelf, which is not where a hook rack goes. Say what they are and where
     they go instead. */
  const mounted=document.getElementById('v3d-mounted-note');
  if(mounted){
    const racks=(view.mountedElsewhere||[]);
    const total=racks.reduce((sum,rack)=>sum+(Number(rack.qty)||0),0);
    mounted.classList.toggle('hide',!total);
    const noun=(type,qty)=>qty===1?MOUNTED_NOUNS[type][0]:`${qty} ${MOUNTED_NOUNS[type][1]}`;
    mounted.textContent=total
      ?`Not drawn: ${racks.map(rack=>noun(rack.type,rack.qty)).join(', ')}. ${total===1?'It mounts':'They mount'} on a door or wall, outside this view.`
      :'';
  }
  if(fitNote){
    fitNote.classList.toggle('hide',!issueCount&&!unplaced);
    /* "Does not fit" asserted a cause the view cannot know. Most of these are
       not too big — the plan simply ran out of levels matching their target
       zone to put them on, and telling someone to buy something smaller sends
       them at a problem they do not have. Say what happened, and offer the two
       moves that actually change it. */
    fitNote.textContent=unplaced
      ?`${unplaced} organizer${unplaced===1?'' : 's'} from your list ${unplaced===1?'has':'have'} no spot in this view yet. The levels they were meant for are full. Add a level above, change the heights under Adjust, or untick ${unplaced===1?'it':'them'} on the plan.`
      :issueCount?`${issueCount} selected organizer group${issueCount===1?' does':'s do'} not fully fit. Check shelf depth and height.`:'';
  }
}

/* A phone has no hover and no scroll wheel: telling a watched user on their
   own phone to "hover a zone" names a gesture they cannot make. A tap fires
   the same mouseenter there, so only the words change. */
const noHover=()=>typeof matchMedia==='function' && matchMedia('(hover: none)').matches;
const spotlightHint=()=>noHover()?'Tap a zone to spotlight it.':'Hover a zone to spotlight it.';

/* Zone labels are on by default now, so hover can no longer be the thing that
   decides whether one is visible — leaving a row would switch off a label the
   user had asked to see. Hover spotlights instead: the item labels on that
   shelf come up, and the zone's own label is left to the toggle. */
function spotlightShelf(shelfIndex, on){
  if(!view) return;
  if(view.spotlight){ view.spotlight(shelfIndex, on); return; }
  view.items.filter(item=>item.userData.shelfIndex===shelfIndex).forEach(item=>{
    [item,...(item.userData.displayCopies||[])].forEach(o=>{ if(o.material&&o.material.emissive) o.material.emissive.setHex(on?0x26372c:0x000000); });
    if(item.userData.label) item.userData.label.visible=on;
  });
  // The render loop is on-demand (js/three/scene.js): nothing repaints
  // itself, so a hover highlight has to ask for the frame it just changed.
  view.requestRender();
}

/* The switch outlives the scene. Rebuilding (a shelf-count change, a layout
   swap) throws the old scene away and the new one starts with its labels on,
   so the user's choice has to be re-applied to whatever is current rather than
   stored inside it. */
/* A test seam, and the only one the 3D screen has.

   Everything else about this screen is assertable through the DOM, but the
   drawing is a canvas: whether a zone label is on screen, what it says, and
   whether the camera-facing cull dropped it are decisions made on sprite
   objects that leave no mark in the document. `data-layout` is already stamped
   on the canvas for the same reason — to make "the scene assembled" observable
   — and this is that idea carried as far as the labels.

   Read-only by intent: nothing in the app reads it back. */
function exposeView(){
  if(typeof window!=='undefined') window.__v3dView=view;
}

function applyZoneLabelPref(){
  const box=document.getElementById('v3d-show-labels');
  const on=!box || box.checked;
  if(view && view.setZoneLabels) view.setZoneLabels(on);
  const btn=document.getElementById('v3d-labels-btn');
  if(btn){
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent=on?'Hide labels':'Show labels';
  }
}

/* Two controls, one setting: the sidebar switch and the button on the
   drawing. The button flips the switch, so the switch stays the record. */
function initZoneLabelToggle(){
  const box=document.getElementById('v3d-show-labels');
  if(!box || box.dataset.wired) return;
  box.dataset.wired='1';
  box.addEventListener('change', applyZoneLabelPref);
  const btn=document.getElementById('v3d-labels-btn');
  if(btn) btn.addEventListener('click', ()=>{
    box.checked=!box.checked;
    applyZoneLabelPref();
  });
}

/* One zone row. The dot is decoration: its colour is by position and matches
   nothing drawn. In a room the level comes off the wall it names ("Back
   wall: eye level" reads "Eye level" under a "Back wall" heading) and goes
   above the zone name; a zone with no name of its own takes the level as its
   name, as before, and then says it once. */
function zoneItem(row, i, { room=false }={}){
  const lv=room?levelLabel(row.lv):(row.lv||'');
  const zone=zoneText(row)||lv||'Zone '+(i+1);
  const level=room&&row.zone&&lv&&lv!==row.zone?`<span class="v3d-zone-lv">${escapeHtml(lv)}</span>`:'';
  const desc=row.why||'';
  const color=ZONE_COLORS[i%ZONE_COLORS.length];
  const el=document.createElement('div');
  el.className='v3d-zone-item';
  el.innerHTML=`<span class="vz-dot" style="background:${color}"></span><div>${level}<h3>${escapeHtml(zone)}</h3>${desc?'<p>'+escapeHtml(desc.slice(0,80))+'</p>':''}</div>`;
  el.onmouseenter=()=>spotlightShelf(row.shelfIndex, true);
  el.onmouseleave=()=>spotlightShelf(row.shelfIndex, false);
  return el;
}

/* The zones list. A unit's rows stack in map order, one per level. A room's
   rows sit under one heading per wall, in the order the report's wall tabs
   use (js/placement.js placementFor): the same wall for the same row there,
   here and in the drawing. Rows the plan put on no wall go under "Other",
   because the drawing has to put them somewhere (the emptiest wall) and the
   list should not claim the plan said where. A room whose rows name no wall
   at all gets the flat list: one "Other" heading over everything says
   nothing. */
/* The wall groups the list shows for a room. The report's groups, except
   that an L has one side run, drawn on whichever side the layout says: a
   plan's left and right rows are both on it (roomBoards drawnWallFor), so
   they list under one heading named for that side, before the back wall
   when the run is on the left and after it when on the right, the way the
   drawing reads from the doorway. A plan with no wall on any row has no
   groups, and the list stays flat. */
function roomZoneGroups(groups, drawn, lSide){
  if(!groups||drawn!=='l-run') return groups;
  const sideGroups=groups.filter(g=>g.id==='left'||g.id==='right');
  if(!sideGroups.length) return groups;
  const side=lSide==='left'?'left':'right';
  const merged={ id:'side', label:side==='left'?'Left wall':'Right wall', rows:sideGroups.flatMap(g=>g.rows) };
  const rest=groups.filter(g=>g.id!=='left'&&g.id!=='right');
  const back=rest.findIndex(g=>g.id==='back');
  rest.splice(back<0?0:side==='left'?back:back+1,0,merged);
  return rest;
}

/* The sub-line under a grouped list. Two of the report's groups have no
   wall of their own in the drawing: "Other" is the rows that named none,
   drawn on the emptiest wall, and the front (the door) is the wall a room
   drawing leaves open, so its rows sit on a drawn wall too. Said here, so
   the heading's wall count and the headings below it are not left to
   disagree in silence. */
function roomSubLine(groups){
  const notes=[];
  if(groups.some(g=>g.id==='other')) notes.push('The plan did not say which wall the zones under Other are on, so the drawing spreads them.');
  const front=groups.find(g=>g.id==='front');
  if(front) notes.push(`The ${front.label.toLowerCase()} is not drawn, so its zones sit where there is room.`);
  return ['Grouped by wall.',...notes,spotlightHint()].join(' ');
}

function populateZones(map, resolved=currentLayout(), geometry=null){
  const list=document.getElementById('v3d-zone-list');
  if(!list || !map) return;
  list.innerHTML='';
  const rows=(map.rows||map||[]);
  const heading=document.getElementById('v3d-zones-h');
  const sub=document.getElementById('v3d-zones-sub');
  const canvas=document.getElementById('v3d-canvas');
  const drawn=(canvas&&canvas.dataset.layout)||resolved.type||'';
  const room=isRoomLayout(drawn);
  const placement=room?placementFor(rows, { layout:resolved, archetype:drawn }):null;
  const groups=room?roomZoneGroups(wallGroups(placement), drawn, resolved.lSide):null;
  if(heading){
    if(room){
      /* Counted from the room plan: the walls that carry zones in the
         drawing. An L draws its left and right as one side run, and rows
         the plan left unplaced (listed under "Other" below) land on a wall
         all the same; the sub-line says so, so the heading can describe the
         drawing and the list can say what the plan knew. */
      const N=geometry?geometry.shelfCount:rows.length;
      const plan=roomPlanFor({ map:rows, layout:resolved, N, boardYs:geometry?boardYsFor(geometry):[] });
      const wallCount=plan?plan.wallCount:0;
      heading.textContent=`${rows.length} zone${rows.length===1?'':'s'} on ${wallCount} wall${wallCount===1?'':'s'}`;
    }else{
      /* Named against the layout's own level noun, so the sidebar and the
         controls describe one thing: "6 zones, one per shelf", not "Zones"
         beside "Number of shelves" with nothing connecting them. */
      const nouns=LEVEL_NOUN[drawn]||'shelves';
      const noun=singularLevel(nouns);
      /* A fridge's rows are not one kind of level, so it is counted by
         part. Every other "zones" noun said "12 zones, one per zone". */
      const onDoor=hangsDoorRows({ ...resolved, type:drawn })?doorRowsOf(rows, resolved).size:0;
      heading.textContent=drawn==='fridge'
        ? fridgeZoneHeading(rows, resolved)
        : onDoor
          ? `${rows.length} zones: ${rows.length-onDoor} ${nouns==='shelves'?(rows.length-onDoor===1?'shelf':'shelves'):'inside'}, ${onDoor} on the door`
        : rows.length===1
          ? `1 zone: the ${noun.toLowerCase()}`
          : nouns==='zones'
            ? `${rows.length} zones`
            : `${rows.length} zones, one per ${noun.toLowerCase()}`;
    }
  }
  if(sub){
    const nouns=LEVEL_NOUN[drawn]||'shelves';
    sub.textContent=groups
      ?roomSubLine(groups)
      :room
        ?'The plan does not say which wall each zone is on, so the drawing spreads them. '+spotlightHint()
        :drawn==='fridge'
          ?'What each shelf, drawer and door bin is for. '+spotlightHint()
          :nouns==='zones'
            ?'What each zone is for. '+spotlightHint()
            :`One per ${singularLevel(nouns)}: what that ${singularLevel(nouns)} is for. ${spotlightHint()}`;
  }
  if(!groups){
    rows.forEach((row,i)=>list.appendChild(zoneItem(row,i,{ room })));
    return;
  }
  // Every row with a given shelfIndex, so two rows on one shelf both list.
  const byIndex=new Map();
  rows.forEach((row,i)=>{
    const idx=Number.isInteger(row.shelfIndex)?row.shelfIndex:i;
    if(!byIndex.has(idx)) byIndex.set(idx,[]);
    byIndex.get(idx).push({ row, i });
  });
  for(const wall of groups){
    const h=document.createElement('h3');
    h.className='v3d-wall-h';
    h.textContent=wall.label;
    list.appendChild(h);
    for(const idx of wall.rows){
      for(const entry of (byIndex.get(idx)||[])) list.appendChild(zoneItem(entry.row,entry.i,{ room:true }));
    }
  }
}

/* The sidebar's two panels. View is what the drawing shows; Adjust is what
   changes it. One tablist, the roving-tabindex pattern the report's wall tabs
   use (results.js selectWall): the selected tab is the only one in the tab
   order, the arrows move between them and wrap, Home and End jump, and the
   panel not selected is hidden rather than removed so its controls keep
   their state and their ids. Exported so a test can land on a panel without
   finding the tab. */
const PANELS=['view','adjust'];

export function selectPanel(id, { focus=false }={}){
  const key=String(id||'').replace(/^v3d-(panel|tab)-/,'');
  if(!PANELS.includes(key)) return;
  for(const name of PANELS){
    const tab=document.getElementById('v3d-tab-'+name);
    const panel=document.getElementById('v3d-panel-'+name);
    const on=name===key;
    if(tab){
      tab.setAttribute('aria-selected', on?'true':'false');
      tab.setAttribute('tabindex', on?'0':'-1');
      if(on&&focus) tab.focus();
    }
    if(panel) panel.hidden=!on;
  }
}

function initPanelTabs(){
  const list=document.querySelector('#v3d-zone-sidebar .v3d-tabs');
  if(!list||list.dataset.wired) return;
  list.dataset.wired='1';
  list.addEventListener('click', e=>{
    const tab=e.target.closest('[role=tab]');
    if(tab) selectPanel(tab.id);
  });
  list.addEventListener('keydown', e=>{
    const tab=e.target.closest('[role=tab]');
    if(!tab) return;
    const i=PANELS.indexOf(tab.id.replace(/^v3d-tab-/,''));
    let n=-1;
    if(e.key==='ArrowRight') n=(i+1)%PANELS.length;
    else if(e.key==='ArrowLeft') n=(i-1+PANELS.length)%PANELS.length;
    else if(e.key==='Home') n=0;
    else if(e.key==='End') n=PANELS.length-1;
    if(n<0) return;
    e.preventDefault();
    selectPanel(PANELS[n], { focus:true });
  });
}

/* The keyboard help is folded behind a button beside the drawing. The
   paragraph stays the canvas's description while hidden (aria-describedby
   reads hidden elements), so a screen reader hears the keys on focus and a
   sighted reader opens them when they want them. */
function initKeysButton(){
  const btn=document.getElementById('v3d-keys-btn');
  const keys=document.getElementById('v3d-keys');
  if(!btn||!keys||btn.dataset.wired) return;
  btn.dataset.wired='1';
  btn.addEventListener('click', ()=>{
    /* In 3D it is the guide for this device, with the keys under the drawing
       where there is likely to be a keyboard. */
    const open=mode==='3d'?!guideOpen():keys.hidden;
    showGuide(open&&mode==='3d');
    keys.hidden=!open||(mode==='3d'&&noHover());
    btn.setAttribute('aria-expanded', open?'true':'false');
  });
}

function initLayoutChips(resolved){
  const wrap=document.getElementById('v3d-layouts');
  if(!wrap) return;
  wrap.innerHTML='';
  const archetypes=chipArchetypesFor(state.space);
  for(const arch of archetypes){
    const btn=document.createElement('button');
    btn.className='v3d-chip'+(arch===resolved.type?' sel':'');
    btn.dataset.layout=arch;
    btn.textContent=ARCHETYPE_LABELS[arch]||arch;
    btn.onclick=()=>{
      const from=currentLayout().type;
      layoutOverride=arch;
      setLiveLayoutOverride(arch);
      /* A preview carries the sizes the reader dragged, and for a room the
         board count currentSceneInput derived (so the slider could build on
         it). That count belongs to the room it was derived for. Carried into
         a cabinet, a walk-in's five boards drew a five-shelf cabinet over the
         plan's twelve rows; carried into an L, whose one side run holds the
         walk-in's left and right rows together, five boards put two rows on
         one board. So a stamped preview crossing to a different layout keeps
         its sizes only: into a room, the count is derived again for that
         room; back to a unit, the unit's own levels return (kept aside in
         unitLevels when the room took over), else the plan's. */
      if(dimsPreview&&dimsPreview.levelsAre==='boards'&&arch!==from){
        const { width, depth, height, estimated }=dimsPreview;
        if(isRoomLayout(arch)){
          dimsPreview={ width, depth, height, estimated };
        }else{
          dimsPreview={ ...normalizeViewerGeometry({ ...activeGeometry(), ...unitLevels }, arch), width, depth, height, estimated };
          unitLevels=null;
        }
      }
      wrap.querySelectorAll('.v3d-chip').forEach(b=>b.classList.remove('sel'));
      btn.classList.add('sel');
      markDirty();
      rebuildScene();
    };
    wrap.appendChild(btn);
  }
}

/* The viewer had its own feet-and-inches formatter, so a reader who chose
   metric in the wizard got "6′6″" on every slider in the 3D view — the one
   screen that never asked which units they wanted. */
/* "Shelves" minus its s is "Shelve", and the heights heading has been saying
   so. Plural level nouns here are shelves/drawers/zones/baskets, so one rule
   for the -ves case and one for the rest covers the vocabulary. */
/* "12 zones: 3 shelves, 3 drawers, 2 door bins, 4 in the freezer", counted
   by the same reading the drawing places them with (js/three/fridgePlan.js). */
function fridgeZoneHeading(rows, resolved){
  const count={ shelf:0, drawer:0, door:0, freezer:0 };
  for(const { part } of fridgeParts(rows, resolved)) count[part]++;
  const bits=[
    count.shelf&&`${count.shelf} shel${count.shelf===1?'f':'ves'}`,
    count.drawer&&`${count.drawer} drawer${count.drawer===1?'':'s'}`,
    count.door&&`${count.door} door bin${count.door===1?'':'s'}`,
    count.freezer&&`${count.freezer} in the freezer`,
  ].filter(Boolean);
  const head=`${rows.length} zone${rows.length===1?'':'s'}`;
  return bits.length?`${head}: ${bits.join(', ')}`:head;
}

function singularLevel(noun){
  if(/ves$/i.test(noun)) return noun.replace(/ves$/i,'f');
  return noun.replace(/s$/i,'');
}

function fmtDim(inches){
  const value=Math.round(Number(inches)||0);
  if(isMetric()) return Math.round(value*2.54)+' cm';
  const feet=Math.floor(value/12);
  const rest=value%12;
  if(!feet) return rest+'″';
  return feet+'′'+(rest?rest+'″':'');
}

/* What the closed disclosure says. Hiding the sliders should not hide the
   answer they hold: someone who opens the viewer to check the scale can read
   it here without opening anything. */
function updateAdvancedSummary(geometry){
  if(!geometry) return;
  const el=document.getElementById('v3d-adv-size');
  if(el) el.textContent=`${fmtDim(geometry.width)} w × ${fmtDim(geometry.depth)} d × ${fmtDim(geometry.height)} h`;
  // The same answer in View, in a sentence, for a reader who never opens Adjust.
  const line=document.getElementById('v3d-size-line');
  if(line) line.textContent=`Drawn at ${fmtDim(geometry.width)} wide, ${fmtDim(geometry.height)} high, ${fmtDim(geometry.depth)} deep.`;
}

function initDimSliders(geometry, resolved){
  const roomLike=resolved&&['l-run','walkin-u'].includes(resolved.type);
  const vanity=resolved&&resolved.type==='under-sink';
  const width=document.getElementById('v3d-w');
  const depth=document.getElementById('v3d-d');
  const height=document.getElementById('v3d-h');
  if(width){ width.min=roomLike?'36':vanity?'18':'12'; width.max=roomLike?'180':vanity?'72':'120'; }
  if(depth){ depth.min=roomLike?'36':vanity?'12':'6'; depth.max=roomLike?'144':vanity?'30':'48'; }
  if(height){ height.min=roomLike?'60':vanity?'28':'12'; height.max=vanity?'42':'120'; }
  function onSliderInput(){
    const w=parseInt(document.getElementById('v3d-w').value,10)||geometry.width;
    const d=parseInt(document.getElementById('v3d-d').value,10)||geometry.depth;
    const h=parseInt(document.getElementById('v3d-h').value,10)||geometry.height;
    dimsPreview={...geometry, width:w, depth:d, height:h, estimated:false};
    updateAdvancedSummary({...geometry, width:w, depth:d, height:h});
    markDirty();
    queueRebuild();
  }
  [['v3d-w','v3d-w-val'],['v3d-d','v3d-d-val'],['v3d-h','v3d-h-val']].forEach(([id,valId])=>{
    const input=document.getElementById(id);
    const label=document.getElementById(valId);
    if(!input||!label) return;
    input.oninput=()=>{
      label.textContent=fmtDim(parseInt(input.value,10));
      onSliderInput();
    };
  });
  if(geometry){
    const setSlider=(id,valId,val)=>{
      const input=document.getElementById(id);
      const label=document.getElementById(valId);
      if(input&&label&&val){ input.value=val; label.textContent=fmtDim(val); }
    };
    setSlider('v3d-w','v3d-w-val',geometry.width);
    setSlider('v3d-d','v3d-d-val',geometry.depth);
    setSlider('v3d-h','v3d-h-val',geometry.height);
    updateAdvancedSummary(geometry);
  }
}

function initStructureControls(geometry,resolved){
  const structure=document.getElementById('v3d-structure');
  const lControl=document.getElementById('v3d-l-side-control');
  const shelfControls=document.getElementById('v3d-shelf-controls');
  if(!structure||!lControl||!shelfControls) return;
  const isL=resolved.type==='l-run';
  /* Every archetype in js/three/layouts builds from the same `rows`, so every
     one of them has levels whose count and height a user can reasonably want to
     change. Gating these on type==='shelves' meant a CABINET — a box whose
     whole content is shelves — offered no shelf count, no heights, and a
     "Space evenly" button with no handler attached, because the listener
     bindings sat below an early return. Four of the five layouts a pantry can
     take were in that state. */
  /* A room's levels are zones in the plan's vocabulary, but what the slider
     counts there is boards: the same shelves on every wall, at the same
     heights, so the count is per wall and the heights are shelf heights. */
  const room=isRoomLayout(resolved.type);
  const levelNoun=LEVEL_NOUN[resolved.type]||'shelves';
  const Noun=room?'Shelves':levelNoun.charAt(0).toUpperCase()+levelNoun.slice(1);
  /* A fridge's parts come from the card picked (js/three/fridgePlan.js),
     not from a level count: the slider would have counted its twelve rows
     as twelve shelves and moved nothing in the drawing. Its overall size
     still adjusts. */
  const fixedParts=resolved.type==='fridge';
  structure.classList.toggle('hide',fixedParts);
  lControl.classList.toggle('hide',!isL);
  shelfControls.classList.toggle('hide',fixedParts);
  const heightsSection=document.getElementById('v3d-heights-section');
  if(heightsSection) heightsSection.classList.toggle('hide',fixedParts);
  const structureLabel=document.getElementById('v3d-structure-label');
  if(structureLabel) structureLabel.textContent=Noun;
  const countLabel=document.getElementById('v3d-shelf-count-label');
  if(countLabel) countLabel.innerHTML=room
    ?`Shelves per wall <strong id="v3d-shelf-count-val">${geometry.shelfCount}</strong>`
    :`Number of ${escapeHtml(levelNoun)} <strong id="v3d-shelf-count-val">${geometry.shelfCount}</strong>`;
  const heightsLabel=document.getElementById('v3d-heights-label');
  if(heightsLabel) heightsLabel.textContent=`${singularLevel(Noun)} heights`;

  if(isL){
    const wrap=document.getElementById('v3d-l-side');
    wrap.querySelectorAll('[data-side]').forEach(button=>{
      button.classList.toggle('sel',button.dataset.side===lSideChoice);
      button.onclick=()=>{
        lSideChoice=button.dataset.side;
        markDirty();
        rebuildScene();
      };
    });
  }

  const count=document.getElementById('v3d-shelf-count');
  const countValue=document.getElementById('v3d-shelf-count-val');
  /* A room's slider floors at the fullest wall's row count: below it two rows
     would share one board and their items would sit on top of each other.
     The floor never exceeds the current count, so a room too short for its
     rows (the height cap) still reads its own value. */
  const plan=room?roomPlanFor({ map: activeMapV2(), layout: resolved, N: geometry.shelfCount, boardYs: boardYsFor(geometry) }):null;
  const fullest=plan?Math.max(1, ...plan.walls.map(w=>w.rows.length)):1;
  count.min=String(room?Math.min(geometry.shelfCount, fullest):1);
  count.max=String(Math.max(12, geometry.shelfCount));
  count.value=geometry.shelfCount;
  countValue.textContent=geometry.shelfCount;
  count.oninput=()=>{
    countValue.textContent=count.value;
    dimsPreview=geometryWithShelfCount(dimsPreview||geometry,Number(count.value));
    markDirty();
    queueRebuild();
  };

  const floating=['wallshelf','openshelf'].includes(state.setup);
  const placementControl=document.getElementById('v3d-shelf-placement-control');
  placementControl.classList.toggle('hide',!floating);
  if(floating){
    const wrap=document.getElementById('v3d-shelf-placement');
    wrap.querySelectorAll('[data-placement]').forEach(button=>{
      button.classList.toggle('sel',button.dataset.placement===shelfPlacement);
      button.onclick=()=>{
        shelfPlacement=button.dataset.placement;
        markDirty();
        rebuildScene();
      };
    });
  }

  const heights=document.getElementById('v3d-shelf-heights');
  const One=singularLevel(Noun);
  heights.innerHTML=geometry.shelfYFracs.map((_,index)=>{
    const value=shelfHeightInches(geometry,index);
    return `<label class="v3d-dim v3d-shelf-height"><span>${escapeHtml(One)} ${index+1} <strong>${fmtDim(value)} high</strong></span><input type="range" data-shelf-height="${index}" min="3" max="${Math.max(3,geometry.height-3)}" value="${value}"></label>`;
  }).join('');
  heights.querySelectorAll('[data-shelf-height]').forEach(input=>{
    input.oninput=()=>{
      const label=input.closest('label').querySelector('strong');
      label.textContent=fmtDim(input.value)+' high';
      dimsPreview=geometryWithShelfHeight(dimsPreview||geometry,Number(input.dataset.shelfHeight),Number(input.value));
      markDirty();
      queueRebuild();
    };
  });
  document.getElementById('v3d-even-shelves').onclick=()=>{
    // The one control that is meant to discard manual shelf heights.
    dimsPreview=geometryWithShelfCount(dimsPreview||geometry,geometry.shelfCount,{ preserveSpacing:false });
    markDirty();
    rebuildScene();
  };
}
