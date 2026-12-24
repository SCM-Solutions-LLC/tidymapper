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
   things and the card says so (js/contentsExamples.js).

   The owner's card is also where the list is put right: a thing is added,
   taken out or renamed on it, and so is the box ("what if i want to add or
   remove something from the list or rename something"). What a change does is
   the viewer's (`edit`); a visitor's card has none of it. */

const $=id=>document.getElementById(id);
let ctx=null;       // { view, kindOf, attach, release, announce, edit } while apart
let naming=null;    // what is being renamed: 'box', or a place in the list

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
  else if(d.bin||d.listed) note=inside.length?'':'Nothing in here yet.';
  // A thing standing on its own is not a box to put others in.
  const list=!!(d.example||d.bin||org||inside.length>1);
  return { title:d.name, about:reason, rows, head, list, inside:list?inside:[], note };
}

function card(){
  const box=$('v3d-apart-card');
  if(!box||!ctx) return;
  const id=ctx.view.apart.focused(), list=partsOf(), at=list.findIndex(p=>p.id===id);
  box.classList.toggle('hide', at<0);
  if(at>=0){
    const f=partFacts(list[at], ctx.kindOf), edit=ctx.edit;
    $('v3d-apart-body').innerHTML=(edit&&naming==='box'?nameForm(f.title):`<h2 class="v3d-apart-title">${escapeHtml(f.title)}</h2>`)
      +(edit?(f.list?'':undoLine(edit))+`<div class="v3d-apart-own">${naming==='box'?'':'<button type="button" class="v3d-text-btn" data-edit="rename">Rename</button>'}`
        +`<button type="button" class="v3d-text-btn" data-edit="remove">Remove</button></div>`:'')
      +(f.about?`<p class="v3d-apart-about">${escapeHtml(f.about)}</p>`:'')
      +(edit?ownerList(f,!!list[at].item.userData.organizer):'')
      +`<dl class="v3d-apart-facts">${f.rows.map(([k,v,plain])=>`<div><dt>${escapeHtml(k)}</dt><dd${plain?' class="is-plain"':''}>${escapeHtml(v)}</dd></div>`).join('')}`
      +(!edit&&f.inside.length?`<div><dt>${escapeHtml(f.head)}</dt><dd><ul>${counted(f.inside).map(t=>`<li>${escapeHtml(t)}</li>`).join('')}</ul></dd></div>`:'')
      +'</dl>'+(!edit&&f.note?`<p class="v3d-apart-note">${escapeHtml(f.note)}</p>`:'');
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
function countedAt(names){
  const n=new Map();
  names.forEach((t,at)=>{ const e=n.get(t); if(e) e.many++; else n.set(t,{ name:t, at, many:1 }); });
  return [...n.values()].map(e=>({ ...e, text:e.many>1?`${e.name} × ${e.many}`:e.name }));
}
const counted=names=>countedAt(names).map(e=>e.text);

const nameForm=(value)=>`<form class="v3d-name-form" data-edit-form="name"><label class="sr-only" for="v3d-apart-name">New name</label>`
  +`<input type="text" id="v3d-apart-name" maxlength="28" autocomplete="off" value="${escapeHtml(value)}"><button type="submit" class="v3d-move-btn v3d-shelf-word">Save</button></form>`;
const undoLine=edit=>edit.undoText()?`<p class="v3d-apart-undo">${escapeHtml(edit.undoText())} <button type="button" class="v3d-text-btn" data-edit="undo">Undo</button></p>`:'';
/* What is inside, to change: a name is pressed to rename it, × takes it out,
   and the box under the list adds one. */
function ownerList(f,box){
  if(!f.list) return '';
  const rows=countedAt(f.inside).map(e=>`<li>${naming===e.at?nameForm(e.name)
    :`<button type="button" class="v3d-in-name" data-edit="thing" data-at="${e.at}" aria-label="Rename ${escapeHtml(e.name)}">${escapeHtml(e.text)}</button>`
      +(box||f.inside.length>1?`<button type="button" class="v3d-in-out" data-edit="out" data-at="${e.at}" aria-label="Remove ${escapeHtml(e.name)}">&times;</button>`:'')}</li>`).join('');
  const typical=f.head==='Things like';
  return `<div class="v3d-in"><h3 class="v3d-in-h">${escapeHtml(f.head)}</h3>`
    +(f.note?`<p class="v3d-apart-note">${escapeHtml(typical?`${f.note} Change the list to what you keep in it.`:f.note)}</p>`:'')
    +undoLine(ctx.edit)
    +(rows?`<p class="v3d-apart-note">Press a name to change it.</p><ul>${rows}</ul>`:'')
    +`<form class="v3d-name-form" data-edit-form="add"><label class="sr-only" for="v3d-apart-add">Add something to it</label>`
    +`<input type="text" id="v3d-apart-add" maxlength="28" autocomplete="off" placeholder="Add something"><button type="submit" class="v3d-move-btn v3d-shelf-word">Add</button></form>`
    +(typical&&box?'<button type="button" class="v3d-text-btn" data-edit="clear">Clear the list and start my own</button>':'')+'</div>';
}

const chosenPart=()=>ctx&&partsOf().find(p=>p.id===ctx.view.apart.focused());
/* The card is written afresh by every change, so the finger or the key that
   made it is put back where it was. */
function focusOn(selector){ const el=$('v3d-apart-card').querySelector(selector); if(el){ el.focus({ preventScroll:true }); if(el.select) el.select(); } }
function startNaming(what){ naming=what; card(); focusOn('#v3d-apart-name'); }
function stopNaming(){
  const was=naming;
  if(was==null) return;
  naming=null; card();
  focusOn(was==='box'?'[data-edit="rename"]':`[data-edit="thing"][data-at="${was}"]`);
}
function pressEdit(b){
  const part=chosenPart(), edit=ctx&&ctx.edit, what=b.dataset.edit, at=Number(b.dataset.at);
  if(!part||!edit) return;
  if(what==='rename') startNaming('box');
  else if(what==='thing') startNaming(at);
  else if(what==='out'){ if(edit.removeInside(part.item,at)) focusOn('[data-edit="undo"]'); }
  else if(what==='clear'){ if(edit.clear(part.item)) focusOn('#v3d-apart-add'); }
  else if(what==='remove'){ edit.remove(part.item); $('v3d-apart-strip').querySelector('[data-edit="undo"]')?.focus({ preventScroll:true }); }
  else if(what==='undo') edit.undo();
}
function submitEdit(form){
  const part=chosenPart(), edit=ctx&&ctx.edit, text=form.querySelector('input').value.trim();
  if(!part||!edit) return;
  if(form.dataset.editForm==='add'){
    if(text&&edit.add(part.item,text)) ctx.announce(`${text} is in ${part.item.userData.name}.`);
    focusOn('#v3d-apart-add');
    return;
  }
  const was=naming, old=was==='box'?part.item.userData.name:part.item.userData.things[was]&&part.item.userData.things[was].name;
  if(!text||text===old){ stopNaming(); return; }
  naming=null;
  if(was==='box') edit.rename(part.item,text); else edit.renameInside(part.item,was,text);
  focusOn(was==='box'?'[data-edit="rename"]':`[data-edit="thing"][data-at="${was}"]`);
}

function strip(){
  const host=$('v3d-apart-strip');
  if(!host) return;
  const groups=[];
  partsOf().forEach(p=>{
    const level=levelOf(p), last=groups[groups.length-1];
    if(last&&last.level===level) last.parts.push(p); else groups.push({ level, parts:[p] });
  });
  host.innerHTML=(ctx.edit&&!ctx.view.apart.focused()?undoLine(ctx.edit):'')+`<div class="v3d-apart-chips">${groups.map(g=>`<div class="v3d-apart-group" role="group" aria-label="${escapeHtml(g.level||'Level')}">`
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

function show(id,{ now=false }={}){
  if(!ctx) return;
  naming=null;
  const { apart }=ctx.view;
  if(id) $('v3d-apart-card').classList.remove('hide');   // measured before it is filled
  apart.focus(id, insets(!!id), { now });
  if(now) strip();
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
    if(naming!=null){ stopNaming(); return; }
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
/** While apart, which one is in front (null for none); null when not apart. */
export const apartAt=()=>ctx?{ id:ctx.view.apart.focused() }:null;

/** `given` = { view, kindOf(spec), attach(), release(), announce(text), edit }.
 *  `now` for a drawing made again under the reader: no flight, no glide. */
export function openApart(given, id=null, { now=false }={}){
  if(ctx||!given.view||!given.view.apart) return;
  given.release();
  ctx=given;
  press=null;
  chrome(true);
  given.view.apart.enter(insets(false),{ now });
  strip();
  show(id,{ now });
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
  $('v3d-apart-card').addEventListener('submit',e=>{ e.preventDefault(); submitEdit(e.target); });
  $('v3d-apart-card').addEventListener('click',e=>{
    const change=e.target.closest('[data-edit]');
    if(change){ pressEdit(change); return; }
    const b=e.target.closest('[data-apart]');
    if(!b||!ctx) return;
    if(b.dataset.apart==='all') show(null);
    else step(b.dataset.apart==='next'?1:-1);
  });
  $('v3d-apart-strip').addEventListener('click',e=>{
    if(ctx&&ctx.edit&&e.target.closest('[data-edit="undo"]')){ ctx.edit.undo(); return; }
    const b=e.target.closest('[data-part]');
    if(b&&ctx) show(b.dataset.part===ctx.view.apart.focused()?null:b.dataset.part);
  });
}
export const canLookInside=item=>!!(item&&item.userData.organizer&&!state.shareView);
