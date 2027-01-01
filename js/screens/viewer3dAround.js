import { insideLine } from '../contentsExamples.js';

/* Getting round the 3D drawing: the buttons over it, the first-time guide,
   and the tags that say what is in each box close up. The movement itself is
   three/moveAbout.js.

   Saawan, 12-24: "still hard to look at other shelves when you're zoomed in",
   "some type of direction on how to use the 3d zoom when you first start
   using it depending on if you're using mobile or desktop", and "i still
   can't see what is in the containers". */

const $=id=>document.getElementById(id);
const SEEN='tm_v3d_guide';
let view=null, touch=false;

/* What the hand can do here. Words for a finger and for a mouse, because the
   gestures share nothing but the drawing. */
const STEPS={
  touch:[
    ['Turn it','Drag with one finger.'],
    ['Zoom','Pinch, or use + and −.'],
    ['See other shelves','Zoomed in, drag to slide. The up and down buttons go shelf by shelf. Two fingers turn it.'],
    ['Look in a box','Tap it, then Look inside. You can add, remove and rename what is in it.'],
    ['Move a thing','Tap it, then drag it. The buttons that appear send it to the back of the shelf, rename it or remove it.'],
  ],
  mouse:[
    ['Turn it','Drag the drawing.'],
    ['Zoom','Scroll over the spot you want, or use + and −.'],
    ['See other shelves','Zoomed in, drag to slide. The up and down buttons go shelf by shelf. Drag with the right button to turn it.'],
    ['Look in a box','Double-click it, or click it and press Look inside. You can add, remove and rename what is in it.'],
    ['Move a thing','Drag it. Zoomed in, click it first. The buttons that appear send it to the back of the shelf, rename it or remove it.'],
  ],
};

/* Storage can throw (site data blocked); the guide then shows each visit. */
const seen=()=>{ try{ return localStorage.getItem(SEEN)==='1'; }catch(e){ return false; } };
const remember=()=>{ try{ localStorage.setItem(SEEN,'1'); }catch(e){ /* nothing to keep it in */ } };

function fill(){
  const list=$('v3d-guide-steps');
  if(!list) return;
  list.dataset.for=touch?'touch':'mouse';
  list.replaceChildren(...STEPS[touch?'touch':'mouse'].map(([what,how])=>{
    const li=document.createElement('li'), b=document.createElement('b');
    b.textContent=what;
    li.append(b,`: ${how}`);
    return li;
  }));
}
export const guideOpen=()=>!!$('v3d-guide')&&!$('v3d-guide').classList.contains('hide');
export function showGuide(on){
  const box=$('v3d-guide');
  if(!box) return;
  if(on) fill(); else if(guideOpen()) remember();
  box.classList.toggle('hide',!on);
  $('v3d-keys-btn')?.setAttribute('aria-expanded',String(!!on));
  const keys=$('v3d-keys');
  if(!on&&keys) keys.hidden=true;
  placeTags();
}

/* What the buttons cover of the drawing, in px, for the opening view. */
export function coveredByButtons(){
  const frame=$('v3d-canvas')?.getBoundingClientRect(), tools=document.querySelector('.v3d-tools')?.getBoundingClientRect(), pad=$('v3d-pad')?.getBoundingClientRect();
  if(!frame) return null;
  return {
    top:tools&&tools.height?Math.max(0,Math.min(frame.height*0.35,tools.bottom-frame.top+6)):0,
    right:pad&&pad.width?Math.max(0,Math.min(frame.width*0.2,frame.right-pad.left)):0,
  };
}

/* The name of the shelf in view. With a thing chosen, its own bar says which
   shelf it is on, and the view may be aimed at the one below: two names, one
   over the other, read as a mistake. The bar's is the one that counts. */
let chosen=false, shelfName='';
function paintName(){
  const name=$('v3d-pad-name');
  if(!name) return;
  name.textContent=shelfName;
  name.classList.toggle('hide',!shelfName||chosen);
}
export function hideShelfName(on){ chosen=!!on; paintName(); }

function paint(s){
  const pad=$('v3d-pad');
  if(!pad) return;
  pad.querySelectorAll('[data-around="up"],[data-around="down"]').forEach(b=>{
    b.classList.toggle('hide',s.apart||s.count<2);
    const end=s.zoomed&&s.at===(b.dataset.around==='up'?0:s.count-1);
    b.setAttribute('aria-disabled',String(end));
  });
  pad.querySelector('[data-around="front"]').classList.toggle('hide',s.apart);
  pad.querySelector('[data-around="whole"]').classList.toggle('hide',!s.zoomed&&!s.apart);
  shelfName=s.name;
  paintName();
}

/* ---------- what is in each box, on the box ---------- */

const TAG_GAP=4;
let tags=new Map();
function dropTags(){ tags.forEach(t=>t.remove()); tags.clear(); }
function tagFor(item,boxed){
  let t=tags.get(item);
  if(!t){
    t=document.createElement('div');
    t.className='v3d-tag';
    const b=document.createElement('b'), s=document.createElement('span');
    b.textContent=item.userData.name;
    // A loose thing that is only itself needs no second line.
    s.textContent=boxed||item.userData.things.length>1?insideLine(item.userData.things,item.userData.example):'';
    t.append(b,s);
    $('v3d-tags').append(t);
    tags.set(item,t);
  }
  return t;
}
/* Close up, each box in sight wears its name and what is in it. Boxes
   first, nearest the middle; one that would cover another, or a button, waits. */
function placeTags(){
  const host=$('v3d-tags');
  if(!host||!view) return;
  const show=view.around.zoomed()&&view.zoneLabelsOn();
  host.classList.toggle('hide',!show);
  if(!show) return;
  const w=host.clientWidth, h=host.clientHeight, taken=[];
  const frame=host.getBoundingClientRect();
  document.querySelectorAll('.v3d-tools > *, #v3d-pad, #v3d-move, #v3d-shelf, #v3d-guide').forEach(el=>{
    const r=el.getBoundingClientRect();
    if(r.width) taken.push([r.left-frame.left,r.top-frame.top,r.right-frame.left,r.bottom-frame.top]);
  });
  const boxes=view.around.boxes(w,h).sort((a,b)=>Number(b.boxed)-Number(a.boxed)||Math.hypot(a.x-w/2,a.y-h/2)-Math.hypot(b.x-w/2,b.y-h/2));
  const shown=new Set();
  for(const b of boxes){
    const t=tagFor(b.item,b.boxed);
    t.style.maxWidth=`${Math.round(Math.max(130,Math.min(240,b.w)))}px`;
    t.style.display='';
    const tw=t.offsetWidth, th=t.offsetHeight;
    // Under its foot, so what is in it stays in sight; else a little higher.
    const x=Math.min(Math.max(b.x-tw/2,TAG_GAP),w-tw-TAG_GAP);
    const free=[b.y-6,b.y-th-2,b.y-th*1.7].map(y=>[x-TAG_GAP/2,y,x+tw+TAG_GAP/2,y+th])
      .find(r=>r[1]>0&&r[3]<h&&!taken.some(o=>r[0]<o[2]&&r[2]>o[0]&&r[1]<o[3]&&r[3]>o[1]));
    if(!free) continue;
    const r=free, y=free[1];
    taken.push(r);
    shown.add(b.item);
    t.style.transform=`translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }
  tags.forEach((t,item)=>{ if(!shown.has(item)) t.style.display='none'; });
}

/** A new drawing, or null for the wall view, which needs none of this. */
export function followView(drawn){
  view=drawn&&drawn.around?drawn:null;
  dropTags();
  $('v3d-pad')?.classList.toggle('hide',!view);
  $('v3d-tags')?.classList.toggle('hide',!view);
  if(!view){ $('v3d-guide')?.classList.add('hide'); return; }
  view.around.onChange(paint);
  view.around.onFrame(placeTags);
  if(!seen()) showGuide(true);
}

/** Wire the buttons once. `coarse` is the device's own first word on it. */
export function initAround(coarse){
  const pad=$('v3d-pad'), canvas=$('v3d-canvas');
  if(!pad||pad.dataset.wired) return;
  pad.dataset.wired='1';
  touch=!!coarse;
  pad.addEventListener('click',e=>{
    const b=e.target.closest('[data-around]');
    if(!b||!view) return;
    const a=view.around, what=b.dataset.around;
    if(what==='in'||what==='out') a.zoom(what==='in'?1:-1);
    else if(what==='whole') a.whole();
    else if(what==='front') a.front();
    else a.step(what==='up'?-1:1);
    const s=a.state(), live=$('v3d-live');
    if(live&&(what==='up'||what==='down')) live.textContent=s.name;
    if(what==='whole') pad.querySelector('[data-around="in"]').focus({ preventScroll:true });
  });
  $('v3d-guide-ok')?.addEventListener('click',()=>{ showGuide(false); $('v3d-keys-btn')?.focus({ preventScroll:true }); });
  $('v3d-guide')?.addEventListener('keydown',e=>{ if(e.key==='Escape'){ e.preventDefault(); $('v3d-guide-ok').click(); } });
  // A laptop with a touch screen: the words follow what is really used.
  if(canvas) canvas.addEventListener('pointerdown',e=>{
    const now=e.pointerType==='touch';
    if(now===touch) return;
    touch=now;
    if(guideOpen()) fill();
  });
}
