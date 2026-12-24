import { state } from '../state.js';
import { escapeHtml } from '../ui.js';

/* The space taken apart: the words and buttons round three/teardown.js.

   Saawan, 12-24: "Can I look into the boxes to see what was placed in
   there? ... can show a whole breakdown." Every box and loose thing is laid
   out on the drawing, named; one chosen comes forward with what is in it,
   and a card says what it is, how big, where it goes and why. The list under
   the drawing holds the same things as buttons, so nothing here needs a
   pointer.

   What is said to be inside is only what is known. The plan names a line
   ("Daily snacks") and not the packets in it, so those are drawn as typical
   things and the card says so (js/contentsExamples.js). */

const $=id=>document.getElementById(id);
let ctx=null;       // { view, kindOf, attach, release, announce } while apart

const partsOf=()=>ctx?ctx.view.apart.parts():[];
const levelOf=p=>(p.surface.row&&(p.surface.row.level||p.surface.row.lv))||'';
const inches=v=>`${Math.round(Number(v)*10)/10} in`;
const tidy=t=>String(t||'').trim();

/* The card's facts for one part. Text only; the caller escapes it. */
export function partFacts(part, kindOf=()=>''){
  const { item, surface }=part, d=item.userData;
  const org=d.organizer, spec=org&&org.userData.spec, row=surface.row||{};
  const rows=[];
  const level=levelOf(part);
  if(level) rows.push(['Goes on', level]);
  if(d.bin) rows.push(['Kept in','A bin you packed']);
  else if(org){
    rows.push(['Kept in', `${spec.source==='plan'&&Number(spec.qty)>1?`${spec.qty} × `:''}${kindOf(spec)}`]);
    if(tidy(spec.productName)) rows.push(['Product', tidy(spec.productName), true]);
  }
  else rows.push(['Kept in','Nothing. It stands on its own.']);
  const p=spec&&spec.productDims, m=spec&&spec.maxDims;
  if(!d.bin&&p&&Number(p.w)&&Number(p.d)&&Number(p.h)) rows.push(['Size',`${inches(p.w)} wide, ${inches(p.d)} deep, ${inches(p.h)} high`]);
  else if(!d.bin&&m&&Number(m.w_in)) rows.push(['Largest that fits',`${inches(m.w_in)} wide${Number(m.d_in)?`, ${inches(m.d_in)} deep`:''}`]);
  // The plan's reason is for the level as a whole, so it is said as that.
  if(tidy(row.why)) rows.push(['That level', tidy(row.why), true]);
  const reason=spec&&spec.source==='plan'&&!d.bin?tidy(spec.label):'';
  const inside=(d.things||[]).map(t=>t.name);
  let note='', head='Inside';
  if(d.example){ head='Things like'; note='Typical things for this group. Your plan names the group, not each thing in it.'; }
  else if(d.bin) note=inside.length?'':'This bin is empty.';
  return { title:d.name, about:reason, rows, head, inside:d.example||d.bin||org||inside.length>1?inside:[], note };
}

function card(){
  const box=$('v3d-apart-card');
  if(!box||!ctx) return;
  const id=ctx.view.apart.focused(), list=partsOf(), at=list.findIndex(p=>p.id===id);
  box.classList.toggle('hide', at<0);
  if(at>=0){
    const f=partFacts(list[at], ctx.kindOf);
    $('v3d-apart-body').innerHTML=`<h2 class="v3d-apart-title">${escapeHtml(f.title)}</h2>`
      +(f.about?`<p class="v3d-apart-about">${escapeHtml(f.about)}</p>`:'')
      +`<dl class="v3d-apart-facts">${f.rows.map(([k,v,plain])=>`<div><dt>${escapeHtml(k)}</dt><dd${plain?' class="is-plain"':''}>${escapeHtml(v)}</dd></div>`).join('')}`
      +(f.inside.length?`<div><dt>${escapeHtml(f.head)}</dt><dd><ul>${counted(f.inside).map(t=>`<li>${escapeHtml(t)}</li>`).join('')}</ul></dd></div>`:'')
      +'</dl>'+(f.note?`<p class="v3d-apart-note">${escapeHtml(f.note)}</p>`:'');
    $('v3d-apart-count').textContent=`${at+1} of ${list.length}`;
  }
  document.querySelectorAll('#v3d-apart-strip [data-part]').forEach(b=>{
    const here=b.dataset.part===id;
    b.setAttribute('aria-pressed', String(here));
    if(here&&b.scrollIntoView){
      const strip=b.closest('.v3d-apart-chips');
      if(strip) strip.scrollLeft=b.offsetLeft-strip.offsetLeft-(strip.clientWidth-b.offsetWidth)/2;
    }
  });
}
/* Two of the same thing read as one line with a number. */
function counted(names){
  const n=new Map();
  names.forEach(t=>n.set(t,(n.get(t)||0)+1));
  return [...n].map(([t,k])=>k>1?`${t} × ${k}`:t);
}

function strip(){
  const host=$('v3d-apart-strip');
  if(!host) return;
  const groups=[];
  partsOf().forEach(p=>{
    const level=levelOf(p), last=groups[groups.length-1];
    if(last&&last.level===level) last.parts.push(p); else groups.push({ level, parts:[p] });
  });
  host.innerHTML=`<div class="v3d-apart-chips">${groups.map(g=>`<div class="v3d-apart-group" role="group" aria-label="${escapeHtml(g.level||'Level')}">`
    +`<span class="v3d-apart-level" aria-hidden="true">${escapeHtml(g.level)}</span>`
    +g.parts.map(p=>`<button type="button" class="v3d-bin-chip" data-part="${escapeHtml(p.id)}" aria-pressed="false">${escapeHtml(p.item.userData.name)}</button>`).join('')
    +'</div>').join('')}</div>`;
}

/* How much of the drawing the buttons and the card stand over, in px. */
function insets(focused){
  const tools=document.querySelector('.v3d-tools'), box=$('v3d-apart-card'), canvas=$('v3d-canvas');
  const top=tools?tools.offsetTop+tools.offsetHeight+6:10;
  const over=focused&&box&&getComputedStyle(box).position==='absolute';
  const pad=$('v3d-pad');
  return { top, bottom:12, right:pad&&pad.offsetWidth?pad.offsetWidth+18:12, left:over?box.offsetLeft+box.offsetWidth+8:12, height:canvas?canvas.clientHeight:0 };
}

function show(id){
  if(!ctx) return;
  const { apart }=ctx.view;
  if(id) $('v3d-apart-card').classList.remove('hide');   // measured before it is filled
  apart.focus(id, insets(!!id));
  card();
  const part=partsOf().find(p=>p.id===apart.focused());
  if(!part){ ctx.announce(`Everything laid out, ${partsOf().length} in all. Choose one to look inside.`); return; }
  const f=partFacts(part, ctx.kindOf);
  ctx.announce(`${f.title}. ${f.inside.length?`${f.head}: ${counted(f.inside).join(', ')}. `:''}${f.note}`);
}
function step(by){
  const list=partsOf(), at=list.findIndex(p=>p.id===ctx.view.apart.focused());
  if(list.length) show(list[(at+by+list.length)%list.length].id);
}

let press=null;
const onDown=e=>{ press=press||!e.isPrimary?null:{ x:e.clientX, y:e.clientY }; };
const onUp=e=>{
  const p=press; press=null;
  if(!ctx||!p||Math.hypot(e.clientX-p.x,e.clientY-p.y)>10) return;
  const id=ctx.view.apart.pick(e.clientX, e.clientY);
  if(id!==ctx.view.apart.focused()) show(id);
};
const onCancel=()=>{ press=null; };
const onKey=e=>{
  if(!ctx) return;
  if(e.key==='Escape'){
    e.preventDefault();
    if(ctx.view.apart.focused()) show(null); else closeApart({ focus:true });
  }else if(e.target===$('v3d-canvas')&&(e.key==='ArrowRight'||e.key==='ArrowLeft')){
    e.preventDefault();
    step(e.key==='ArrowRight'?1:-1);
  }
};

function chrome(on){
  const main=document.querySelector('#screen-viewer3d .v3d-wrap');
  if(main) main.classList.toggle('is-apart', on);
  $('v3d-apart-strip')?.classList.toggle('hide', !on);
  if(!on) $('v3d-apart-card')?.classList.add('hide');
  const btn=$('v3d-apart-btn');
  if(btn) btn.textContent=on?'Put it back together':'Take it apart';
  const canvas=$('v3d-canvas');
  if(!canvas) return;
  const how=on?'addEventListener':'removeEventListener';
  canvas[how]('pointerdown', onDown);
  canvas[how]('pointerup', onUp);
  canvas[how]('pointercancel', onCancel);
  if(main) main[how]('keydown', onKey);
}

export const isApart=()=>!!ctx;

/** `given` = { view, kindOf(spec), attach(), release(), announce(text) } */
export function openApart(given, id=null){
  if(ctx||!given.view||!given.view.apart) return;
  given.release();
  ctx=given;
  press=null;
  chrome(true);
  given.view.apart.enter(insets(false));
  strip();
  show(id);
}
export function closeApart({ now=false, focus=false }={}){
  if(!ctx) return;
  const was=ctx;
  ctx=null;
  was.view.apart.exit({ now });
  chrome(false);
  was.attach();
  if(!now) was.announce('Back together.');
  if(focus) $('v3d-apart-btn')?.focus();
}
export const resizeApart=()=>{ if(ctx) ctx.view.apart.resize(insets(!!ctx.view.apart.focused())); };

/** Wire the buttons once; `start(id)` is the viewer's own way in. */
export function initApart(start, available){
  const btn=$('v3d-apart-btn');
  if(!btn) return;
  btn.classList.toggle('hide', !available);
  if(btn.dataset.wired) return;
  btn.dataset.wired='1';
  btn.addEventListener('click',()=>{ if(ctx) closeApart(); else start(null); });
  $('v3d-apart-card').addEventListener('click',e=>{
    const b=e.target.closest('[data-apart]');
    if(!b||!ctx) return;
    if(b.dataset.apart==='all') show(null);
    else step(b.dataset.apart==='next'?1:-1);
  });
  $('v3d-apart-strip').addEventListener('click',e=>{
    const b=e.target.closest('[data-part]');
    if(b&&ctx) show(b.dataset.part===ctx.view.apart.focused()?null:b.dataset.part);
  });
}
export const canLookInside=item=>!!(item&&item.userData.organizer&&!state.shareView);
