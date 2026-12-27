import { state, beginSamplePreview, leaveSamplePreview, currentPlanInstance, planInstanceIsCurrent } from '../state.js';
import { cancelPhotoScan } from '../photoScan.js';
import { toast, scrollIntoViewSafely, closeSiteNav } from '../ui.js';
import { go, currentNavigation, getCurrentScreen } from '../router.js';
import { loadResults, loadDemoScenarios } from '../planScreens.js';
import { normalizeAi } from '../plan.js';
import { submitInviteRequest } from '../db.js';
import { submitFormErrorMessage } from '../api.js';
import { affiliateDisclosure } from '../affiliates.js';
import { hydrateImages } from '../images.js';
import { ROOMS, AREAS, art } from '../wizard-data.js';
import { productArt } from '../product-art.js';
import { setArea, confirmAreaChange } from './wizard.js';

/* ---------- Sample plan shortcut ---------- */
/* `where` is '3d' from the landing's 3D showcase: the same sample plan,
   opened straight into the viewer, whose module (and three.js with it)
   loads on this tap and not before. */
let sampleTicket=0;
export async function runDemo(where, savedSteps=[]){
  const ticket=++sampleTicket;
  const instance=currentPlanInstance(), navigation=currentNavigation();
  const current=()=>ticket===sampleTicket && navigation===currentNavigation()
    && planInstanceIsCurrent(instance) && getCurrentScreen()==='landing';
  const trigger=document.activeElement?.closest('[onclick^="runDemo"]')
    || document.querySelector(where==='3d' ? '.story-3d-btn' : '.hero-actions [onclick^="runDemo"]');
  document.getElementById('sample-status')?.remove();
  const status=document.createElement('span');
  status.id='sample-status';
  status.className='small';
  status.setAttribute('role','status');
  status.textContent='Loading the sample…';
  trigger?.after(status);
  let opening=false;
  try{
    const [{ getDemoScenario }, report, viewer]=await Promise.all([
      loadDemoScenarios(), loadResults(), where==='3d' ? import('./viewer3d.js') : null,
    ]);
    if(!current()){ status.remove(); return; }
    status.remove();
    // Only now is it safe to set the visitor's work aside. Even a same-room
    // wizard can have started during the download without changing plan id.
    cancelPhotoScan();
    beginSamplePreview();
    opening=true;
    const scenario=getDemoScenario('pantry','find',state.household,null,state.setup);
    state.ai=normalizeAi(scenario);
    state.planMeta={ model:'demo', source:'demo', analyzedAt:Date.now() };
    report.buildResults();
    report.applySavedProgress(savedSteps);
    if(viewer){ await viewer.openViewer3d(); return; }
    go('results');
    toast('Loaded the sample pantry plan');
  }catch(_){
    if(!opening && !current()){ status.remove(); return; }
    if(opening && state.samplePreview) leaveSamplePreview();
    status.textContent='The sample could not load. Try again or ';
    const reload=document.createElement('button');
    reload.type='button';
    reload.className='home-link';
    reload.textContent='reload this page';
    reload.onclick=()=>location.reload();
    status.appendChild(reload);
    trigger?.after(status);
  }
}

/* ---------- Email updates signup ---------- */
const INVITE_KEY='tidymap_invite_email';

/* "You're signed up" was said to everyone, and it was a claim about a row in
   a table nobody had heard back from. The request was fired with its failure
   discarded (`.catch(()=>{})`), the address was written to localStorage before
   it was sent, and the confirmation was shown regardless — so a failed signup
   looked identical to a real one, and because the local copy is what the next
   visit reads back, it kept saying "you're signed up" on every later visit to
   a list the address was never on. Nobody would ever find out: not the person,
   who was told they had signed up, and not the owner, whose table simply had
   one fewer row than the funnel said.

   Nothing is claimed or kept now until the server has said `ok`. */
let signingUp=false;

export async function requestInvite(){
  const input=document.getElementById('signup-email');
  const email=(input.value||'').trim();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
    input.classList.add('err'); input.focus();
    setTimeout(()=>input.classList.remove('err'),900);
    toast('Please enter a valid email address');
    return;
  }
  if(signingUp) return;
  signingUp=true;
  const btn=document.querySelector('#signup-form button[type=submit], #signup-form .btn');
  if(btn) btn.disabled=true;
  try{
    toast('Signing you up…');
    await submitInviteRequest(email);
  }catch(e){
    toast(submitFormErrorMessage(e, 'signup'));
    return;
  }finally{
    signingUp=false;
    if(btn) btn.disabled=false;
  }
  // Only now: the address is on the list, so the local copy that shows this
  // confirmation back on the next visit is telling the truth.
  try{ localStorage.setItem(INVITE_KEY,email); }catch(e){}
  showSignupConfirmed(email);
  toast('You’re signed up');
}

function showSignupConfirmed(email){
  const form=document.getElementById('signup-form');
  const done=document.getElementById('signup-done');
  if(!form||!done) return;
  form.classList.add('hide');
  done.classList.remove('hide');
  const slot=done.querySelector('[data-invite-email]');
  if(slot) slot.textContent=email;
}

/* ---------- Spaces gallery ----------
   Built from the wizard's own ROOMS/AREAS so the homepage always advertises
   exactly what the planner supports. Picking a card sets the answer and drops
   the visitor at step 3 (the setup shapes), which is the first step that shows
   them something about their own space. */
function renderSpaces(){
  const wrap = document.getElementById('space-groups');
  if(!wrap) return;
  wrap.innerHTML = '';
  ROOMS.forEach(room => {
    const group = document.createElement('div');
    group.className = 'space-group';
    group.dataset.room = room.id;
    const cards = (AREAS[room.id] || []).map((a, i) => `
      <button type="button" class="room-card" data-room="${room.id}" data-area="${a.id}">
        <span class="rc-tag" aria-hidden="true">${room.label}</span>
        <div class="rc-img card-visual">${art(a.artKey)}</div>
        <div class="rc-label"><h3>${a.label}</h3><p>${a.desc}</p></div>
      </button>`).join('');
    group.innerHTML = `<h3 class="space-room">${room.label}</h3><div class="room-cards">${cards}</div>`;
    wrap.appendChild(group);
  });
  wrap.addEventListener('click', e => {
    const card = e.target.closest('.room-card');
    if(!card) return;
    if(!confirmAreaChange(card.querySelector('h3').textContent)) return;
    setArea(card.dataset.room, card.dataset.area);
    go('capture');
  });
}

/* The site nav points at sections of the landing page, which is hidden while
   another screen is showing. Route back first, then scroll — otherwise the
   anchor resolves to an invisible element and nothing appears to happen. */
export function navHome(hash){
  closeSiteNav();
  if(document.body.dataset.screen !== 'landing') go('landing');
  const el = document.querySelector(hash);
  // The links cancel native fragment navigation. Start the next Tab at
  // the chosen section rather than at the button that opened the menu.
  const heading = el?.querySelector('h2');
  if(heading){ heading.tabIndex=-1; heading.focus({preventScroll:true}); }
  scrollIntoViewSafely(el);
  return false;
}

/* The "Optional purchases" panel borrows the product library's category
   drawings rather than shipping a second set of its own. */
function fillProductArt(){
  document.querySelectorAll('#screen-landing [data-art]').forEach(el => {
    el.innerHTML = productArt(el.dataset.art);
  });
}

/* ---------- Appbar scroll rule ---------- */
function initAppbarScroll(){
  const appbar=document.querySelector('.appbar');
  if(!appbar) return;
  let ticking=false;
  window.addEventListener('scroll',()=>{
    if(ticking) return;
    ticking=true;
    requestAnimationFrame(()=>{
      appbar.classList.toggle('scrolled',window.scrollY>10);
      ticking=false;
    });
  },{passive:true});
}

/* Sections are never hidden: one that is waiting stays visible, and the rise
   plays only as it enters the screen. Hiding them until scrolled to left
   every section blank after a jump to the bottom, and in a full-page
   screenshot (11-25). One already on screen at load is left alone. */
function revealSections(){
  if(!('IntersectionObserver' in window)) return;
  const io=new IntersectionObserver(entries=>{
    entries.forEach(e=>{
      if(!e.isIntersecting) return;
      e.target.classList.add('rise-in');
      io.unobserve(e.target);
    });
  });
  document.querySelectorAll('#screen-landing .home-sec').forEach(sec=>{
    if(sec.getBoundingClientRect().top < innerHeight) return;
    io.observe(sec);
  });
}

/* Each room card's drawings draw their own lines in as the card enters the
   screen, a tile at a time. Like the sections, a card waiting below is shown
   whole: the line is only taken away at the moment it starts drawing. Shapes
   that already carry their own motion (the steam) are left to it. */
function drawInArt(){
  if(!('IntersectionObserver' in window)) return;
  const io=new IntersectionObserver(entries=>{
    entries.forEach(e=>{
      if(!e.isIntersecting) return;
      io.unobserve(e.target);
      e.target.querySelectorAll('.card-art-svg').forEach((svg,i)=>{
        svg.querySelectorAll('path,line,rect,circle,ellipse,polyline,polygon').forEach(shape=>{
          if(getComputedStyle(shape).animationName!=='none') return;
          let len=0;
          try{ len=shape.getTotalLength(); }catch(_){ return; }
          if(!len) return;
          shape.style.setProperty('--len', len.toFixed(1));
          shape.style.animationDelay=`${i*110}ms`;
          shape.classList.add('draw-in');
        });
      });
    });
  },{rootMargin:'0px 0px -12% 0px'});
  document.querySelectorAll('#space-groups .space-group').forEach(group=>{
    if(group.getBoundingClientRect().top < innerHeight) return;
    io.observe(group);
  });
}

function initEntrance(){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  revealSections();
  drawInArt();
}

/* ---------- Landing setup: restore signup state ---------- */
export function initLanding(){
  try{
    const saved=localStorage.getItem(INVITE_KEY);
    if(saved) showSignupConfirmed(saved);
  }catch(e){}

  const affNote=document.getElementById('affil-note');
  const disclosure=affiliateDisclosure();
  if(affNote && disclosure){ affNote.textContent=' '+disclosure; affNote.classList.remove('hide'); }

  // Drive keyed imagery from the manifest: fill ready photos, collapse the
  // slots whose art is still pending so no request 404s. Fire-and-forget;
  // the declarative <img>/onerror fallback covers a manifest load failure.
  hydrateImages().catch(()=>{});

  renderSpaces();
  fillProductArt();
  initAppbarScroll();
  initEntrance();
}
