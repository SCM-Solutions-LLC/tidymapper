import { prepareDemoPlanState, currentPlanInstance, planInstanceIsCurrent } from '../state.js';
import { state } from '../state.js';
import { toast, scrollIntoViewSafely, closeSiteNav } from '../ui.js';
import { go } from '../router.js';
import { loadResults } from '../planScreens.js';
import { normalizeAi } from '../plan.js';
import { submitInviteRequest } from '../db.js';
import { submitFormErrorMessage } from '../api.js';
import { affiliatesConfigured } from '../affiliates.js';
import { hydrateImages } from '../images.js';
import { ROOMS, AREAS, art } from '../wizard-data.js';
import { productArt } from '../product-art.js';
import { setArea, confirmAreaChange } from './wizard.js';

/* ---------- Sample plan shortcut ---------- */
/* `where` is '3d' from the landing's 3D showcase: the same sample plan,
   opened straight into the viewer, whose module (and three.js with it)
   loads on this tap and not before. */
export async function runDemo(where){
  prepareDemoPlanState();
  /* The scenarios module is 150KB of plan copy that nobody on the landing
     page has asked for yet, so it loads on this tap rather than with the page.
     The reset above claims the plan instance first; if another plan is opened
     while the module is in flight, this one writes nothing. */
  const instance=currentPlanInstance();
  const [{ getDemoScenario }, { buildResults }] = await Promise.all([import('../demo-scenarios.js'), loadResults()]);
  if(!planInstanceIsCurrent(instance)) return;
  /* Built for the setup it is drawn as. Without one the scenario was scrubbed
     as door-less shelves while the 3D view drew the cabinet state.setup
     starts as, door and all, and the report under it read "Skip the front
     edge-mounted spice rack". */
  const scenario = getDemoScenario('pantry', 'find', state.household, null, state.setup);
  state.ai = normalizeAi(scenario);
  state.planMeta = { model: 'demo', source: 'demo', analyzedAt: Date.now() };
  buildResults();
  if(where==='3d'){
    const { openViewer3d } = await import('./viewer3d.js');
    if(!planInstanceIsCurrent(instance)) return;
    openViewer3d();
    return;
  }
  go('results');
  toast('Loaded the sample pantry plan');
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
    go('setup');
  });
}

/* The site nav points at sections of the landing page, which is hidden while
   another screen is showing. Route back first, then scroll — otherwise the
   anchor resolves to an invisible element and nothing appears to happen. */
export function navHome(hash){
  closeSiteNav();
  if(document.body.dataset.screen !== 'landing') go('landing');
  const el = document.querySelector(hash);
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

/* ---------- Entrance motion ----------
   The headline types itself in, letter by letter, once per page load; each
   section below rises into place the first time it scrolls into view. Both
   start from script, so without it, or under reduced motion, everything is
   simply there. */
function typeHeadline(){
  const root=document.documentElement;
  const h1=document.querySelector('#screen-landing .hero h1');
  // The head script's 2.5s fallback already showed it whole: typing it again
  // now would flash the sentence away and back.
  if(!h1 || !root.classList.contains('tw-pending')) return;
  // Screen readers get the sentence whole; the letters are for eyes only.
  const said=document.createElement('span');
  said.className='sr-only';
  said.textContent=h1.textContent;
  const drawn=document.createElement('span');
  drawn.setAttribute('aria-hidden','true');
  drawn.append(...h1.childNodes);
  let i=0;
  const split=node=>{
    for(const child of [...node.childNodes]){
      if(child.nodeType!==Node.TEXT_NODE){ split(child); continue; }
      const letters=document.createDocumentFragment();
      for(const ch of child.textContent){
        const s=document.createElement('span');
        s.className='tw-ch';
        s.style.animationDelay=`${i++*45}ms`;
        s.textContent=ch;
        letters.append(s);
      }
      child.replaceWith(letters);
    }
  };
  split(drawn);
  h1.append(said, drawn);
  root.classList.remove('tw-pending');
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

/* The before print and the pen notes arrive after the headline, timed from
   first paint by the head script's `entrance` class. On a phone the before
   print starts below the fold, where that would play to nobody, so there it
   waits (`later`) and arrives when it comes on screen. */
function arriveBeforePrint(){
  const print=document.querySelector('#screen-landing .hp-before');
  if(!print || print.getBoundingClientRect().top < innerHeight) return;
  print.classList.add('later');
  if(!('IntersectionObserver' in window)) return;
  const io=new IntersectionObserver(([e])=>{
    if(!e.isIntersecting) return;
    io.disconnect();
    print.classList.add('arrive');
  },{rootMargin:'0px 0px -10% 0px'});
  io.observe(print);
}

function initEntrance(){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  typeHeadline();
  revealSections();
  drawInArt();
  arriveBeforePrint();
}

/* ---------- Landing setup: restore signup state ---------- */
export function initLanding(){
  try{
    const saved=localStorage.getItem(INVITE_KEY);
    if(saved) showSignupConfirmed(saved);
  }catch(e){}

  const affNote=document.getElementById('affil-note');
  if(affNote && affiliatesConfigured()) affNote.classList.remove('hide');

  // Drive keyed imagery from the manifest: fill ready photos, collapse the
  // slots whose art is still pending so no request 404s. Fire-and-forget;
  // the declarative <img>/onerror fallback covers a manifest load failure.
  hydrateImages().catch(()=>{});

  renderSpaces();
  fillProductArt();
  initAppbarScroll();
  initEntrance();
}
