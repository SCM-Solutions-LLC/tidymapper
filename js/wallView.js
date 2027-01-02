/* ============================================================
   Wall view: the space drawn front-on, for arranging it.

   Saawan, 12-17: the 3D viewer "is a little clunky and hard to move around,
   rotate, and move the objects within it". People organize one wall at a
   time, standing in front of it, so the editing screen is that: the unit
   seen straight on, every shelf at its real height, and things dragged from
   shelf to shelf and snapped into place. The depth is drawn, not orbited:
   the inside of the unit is a one-point perspective whose vanishing point
   follows the pointer a little, and an item picked up lifts off the shelf
   and leans with the drag. The 3D view stays one tap away as a preview.

   No three.js. Plain DOM over one SVG, so it opens at once on a phone and
   needs no WebGL. It reads the same input as js/three/scene.js buildScene
   (the viewer's geometry, rows and layout) and keeps placements in the same
   shape ({ itemId, shelfIndex, slot }), so a move made here is where the 3D
   preview draws it and Save arrangement stores one thing.

   The returned object answers the parts of the 3D view's interface the
   viewer screen reads (surfaces, items, organizers, placements(),
   setZoneLabels, dispose), so js/screens/viewer3d.js drives either one.
   ============================================================ */

import { semanticItemKind, semanticItemHeight, isPotato } from './three/itemKinds.js';
import { organizerSpecFor, needKeyFor, isVisualNeed, targetScore, visualTypeFor,
  surfaceAcceptsOrganizer, isMountedOrganizer } from './three/organizerKinds.js';
import { naturalItemWidth, naturalOrganizerWidth } from './three/capacity.js';
import { evenShelfFracs } from './three/viewerOptions.js';
import { boardYsFromFracs, gapsAboveFor, doorRowsOf, shelfRowsOf, hangsDoorRows, ROOM_TYPES } from './three/roomBoards.js';
import { openDoor, binOf } from './three/doorBins.js';
import { fridgePlan } from './three/fridgePlan.js';
import { wallParts, PART_LAYOUTS } from './wallParts.js';
import { roughSize, SIZE_STEP } from './itemLibrary.js';
import { isGone, shownName } from './arrangeEdits.js';
import { MOST_HIGH, sitsOn, stackedOnId } from './stacking.js';

/* The layouts this view draws: one stack of levels on one wall, or a
   walk-in or an L one wall at a time (js/wallParts.js room). */
export const WALL_VIEW_LAYOUTS=['shelves','cabinet','garage-rack',...PART_LAYOUTS,...ROOM_TYPES];
export function wallViewFits(space, layoutType){
  if(space==='fridge') return layoutType==='fridge';
  return WALL_VIEW_LAYOUTS.includes(layoutType);
}

/* How many of a thing the plan's one line stands for. "Beer bottles" is a
   few bottles and each is its own thing to move; "Butter" is one. The plan
   carries no count, so this reads the name: a plural of something small. It
   never depends on the shelf, so a thing is the same things wherever it
   goes. */
const UNIT_COUNTS={ bottle:2, can:3, produce:3, food:2, dish:2 };
export function unitCountFor(name, kind, size){
  const text=String(name||'').trim();
  if(!/[a-z]s$/i.test(text)||/ss$/i.test(text)) return 1;
  const n=UNIT_COUNTS[kind]||1;
  return size==='l'?Math.min(n,2):n;
}

const T=0.75;
const SVGNS='http://www.w3.org/2000/svg';
/* The same item colours as the 3D view (js/three/layouts/helpers.js
   ITEM_PALETTE), so a thing is the same colour in both. */
const PALETTE=['#c98f6b','#dcb56c','#8fb393','#86a6c4','#b29bc4','#d29a9a'];
const POTATO_COLOR='#b68d5c';
const colorFor=(name,i)=>isPotato(name)?POTATO_COLOR:PALETTE[i%PALETTE.length];
const ACCENT={ eye:'#3a7350', 'kid-safe':'#7db894', 'keep-high':'#c9973d' };
const FOCAL=64;            // inches from eye to front plane, for the depth
const ITEM_D=5;            // how deep an item reads, in inches, for its side and top faces
const ITEM_Z=2.2;          // how far back from the shelf's front edge things stand
const NAME_MIN_PX=58;      // narrower than this, an item's name is a bubble, not a tag
const PACK_GAP=0.3;        // inches between neighbours: touching, not spaced
const LIFT_PX=4;           // how far past a tap a press must travel to be a drag
const HANGS=new Set(['garment','linen']);
const FOLDED_H=7;         // a stack of folded clothes, in inches
const LANE_D=6;            // inches of depth one row of things takes: a 13in shelf is two rows
const SLIM_LANE_D=4;       // and the least a row can do with, where three were asked for

export function slug(s){ return String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''); }
export function itemIdFor(shelfIndex, idx, name){ return `${shelfIndex}-${idx}-${slug(name)}`; }

function zoneLabelText(row){
  const place=String(row.lv||'').trim();
  const zone=String(row.zone||'').split(/[:·]/)[0].trim();
  const flag=row.safety&&row.safety.flag?` · ${row.safety.flag.replace(/-/g,' ')}`:'';
  /* The job only, as in the 3D view (js/three/layouts/helpers.js says why):
     the label already sits on its shelf. */
  const name=zone||place;
  return (name.length>28?name.slice(0,27)+'…':name)+flag;
}

const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

function shade(hex, f){
  const n=parseInt(hex.slice(1),16);
  const ch=s=>clamp(Math.round(((n>>s)&255)*f),0,255);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

/* ---------- organizers ----------

   Which item gets which organizer, by the 3D view's rules (scene.js, both
   passes) without its meshes: a plan purchase goes to the row its target
   names, as many as the row is wide enough for, and what is still owed goes
   to the best other row that can take it. The organizer travels with its
   item, as it does in 3D. */
function assignOrganizers({ map, layout, organizerPlan, items, surfaceLength }){
  const needs=organizerPlan.productNeeds||[];
  const rowSurfaceKind=row=>(row&&row.surface)||(layout&&layout.surfaceFor&&layout.surfaceFor(row.shelfIndex))||'shelf';
  const remaining=new Map();
  needs.forEach(need=>{
    if(!isVisualNeed(need)) return;
    const key=needKeyFor(need);
    if(key&&!remaining.has(key)) remaining.set(key,Math.max(1,Number(need.qty)||1));
  });
  const best=new Map();
  needs.forEach(need=>{
    const type=visualTypeFor(need);
    if(!type) return;
    let b=0;
    map.forEach(row=>{ if(surfaceAcceptsOrganizer(rowSurfaceKind(row),type)) b=Math.max(b,targetScore(need.targetZone,row)); });
    best.set(needKeyFor(need),b);
  });
  const claimedPlan=new Set(), claimedRow=new Set();
  items.forEach(item=>{
    const row=item.row;
    const surfaceKind=rowSurfaceKind(row);
    const available=needs.filter(n=>(remaining.get(needKeyFor(n))||0)>0)
      .filter(n=>targetScore(n.targetZone,row)>=(best.get(needKeyFor(n))||0));
    let spec=organizerSpecFor({ surface:surfaceKind,row,itemKind:item.kind,space:organizerPlan.space,
      styles:organizerPlan.styles,prefs:organizerPlan.prefs,productNeeds:available,existingText:organizerPlan.existingText,existingUses:organizerPlan.existingUses });
    if(spec&&spec.source==='plan'){
      const key=spec.needKey||spec.productId||`${spec.type}:${spec.label||''}`;
      const claim=`${row.shelfIndex}:${key}`;
      if(claimedPlan.has(claim)) spec=null;
      else{
        claimedPlan.add(claim);
        if(!remaining.has(key)) remaining.set(key,Math.max(1,Number(spec.qty)||1));
        const naturalW=Number(spec.productDims&&spec.productDims.w)||naturalOrganizerWidth(spec.type,spec.maxDims||{});
        const capacity=Math.max(1,Math.floor((surfaceLength(row.shelfIndex)+1)/(naturalW+1)));
        const left=remaining.get(key);
        const assigned=Math.min(left,capacity);
        remaining.set(key,left-assigned);
        spec=assigned<1?null:{...spec,qty:assigned,requestedTotal:Math.max(1,Number(spec.qty)||1)};
      }
    }else if(spec){
      if(claimedRow.has(row.shelfIndex)) spec=null; else claimedRow.add(row.shelfIndex);
    }
    item.organizer=spec;
  });
  /* Second pass: what the named level could not hold. */
  const mountedElsewhere=[];
  needs.forEach(need=>{
    const type=visualTypeFor(need), key=needKeyFor(need);
    if(!type||!key||(remaining.get(key)||0)<=0) return;
    const naturalW=Number(need.productDims&&need.productDims.w)||naturalOrganizerWidth(type,need.maxDims||{});
    const rows=map.filter(row=>surfaceAcceptsOrganizer(rowSurfaceKind(row),type))
      .sort((a,b)=>targetScore(need.targetZone,b)-targetScore(need.targetZone,a)||a.shelfIndex-b.shelfIndex);
    for(const row of rows){
      const left=remaining.get(key)||0;
      if(left<=0) break;
      const claim=`${row.shelfIndex}:${key}`;
      if(claimedPlan.has(claim)) continue;
      const free=items.find(m=>m.row===row&&!m.organizer)||items.find(m=>m.row===row&&m.organizer&&m.organizer.source!=='plan');
      if(!free) continue;
      const capacity=Math.floor((surfaceLength(row.shelfIndex)+1)/(naturalW+1));
      if(capacity<1) continue;
      const assigned=Math.min(left,capacity);
      claimedPlan.add(claim);
      remaining.set(key,left-assigned);
      free.organizer={ type,source:'plan',maxDims:need.maxDims||null,qty:assigned,requestedTotal:Math.max(1,Number(need.qty)||1),
        label:need.purpose||'',productId:need.productId||null,productName:need.productName||null,productDims:need.productDims||null,
        fit:need.fit||'unknown',targetZone:need.targetZone||'',needKey:key,needType:need.type||'',spilled:true,addedByUser:!!need.addedByUser };
    }
    const left=remaining.get(key)||0;
    if(left>0&&isMountedOrganizer(type)){
      mountedElsewhere.push({ type,qty:left,label:need.productName||need.purpose||'' });
      remaining.set(key,0);
    }
  });
  let unplaced=0;
  remaining.forEach(v=>{ unplaced+=Math.max(0,v); });
  return { mountedElsewhere, unplaced };
}

/* ---------- drawing one item ----------

   An item is a few of the thing it names, side by side, at the size the
   3D view gives it: cans as cylinders, bottles with a neck, boxes with a
   lid. A label strip carries its name, in the plan's own words. */
function unitShape(kind, x, w, top, h, color, uid, k){
  const dark=shade(color,0.72), light=shade(color,1.12);
  const g=`url(#${uid}-g)`;
  switch(kind){
  case 'can':{
    const ry=Math.min(w*0.14,4);
    return `<rect x="${x}" y="${top+ry}" width="${w}" height="${h-ry}" rx="${Math.min(3,w*0.12)}" fill="${g}"/>`
      +`<ellipse cx="${x+w/2}" cy="${top+ry}" rx="${w/2}" ry="${ry}" fill="${light}" stroke="${dark}" stroke-width=".6"/>`
      +`<rect x="${x}" y="${top+h*0.42}" width="${w}" height="${h*0.28}" fill="#fffdf7" opacity=".78"/>`;
  }
  case 'bottle':{
    const neck=w*0.34, nx=x+(w-neck)/2, sh=h*0.3;
    return `<path d="M${nx} ${top+h*0.1} h${neck} v${sh*0.35} q${(w-neck)/2} ${sh*0.25} ${(w-neck)/2} ${sh*0.7} V${top+h-2} q0 2 -2 2 H${x+2} q-2 0 -2 -2 V${top+h*0.1+sh*1.05} q0 ${-sh*0.45} ${(w-neck)/2} ${-sh*0.7} Z" fill="${g}"/>`
      +`<rect x="${nx-0.5}" y="${top}" width="${neck+1}" height="${h*0.11}" rx="1.2" fill="${dark}"/>`;
  }
  case 'dish':{
    const n=Math.max(2,Math.round(h/5)), ph=h/n;
    let s='';
    for(let i=0;i<n;i++) s+=`<rect x="${x+(i%2)*0.6}" y="${top+i*ph}" width="${w-0.6}" height="${ph-0.8}" rx="${ph/2}" fill="${i%2?light:g}" stroke="${dark}" stroke-width=".5"/>`;
    return s;
  }
  case 'linen':{
    const n=Math.max(2,Math.round(h/6)), ph=h/n;
    let s='';
    for(let i=0;i<n;i++) s+=`<rect x="${x}" y="${top+i*ph}" width="${w}" height="${ph-0.6}" rx="${ph*0.45}" fill="${g}"/>`;
    return s;
  }
  case 'potato':{
    // Longer than it is tall, lopsided, a few eyes and no stem.
    const ph=Math.min(h,w*0.74), y=top+h-ph;
    return `<path class="wv-potato" d="M${x+w*0.04} ${y+ph*0.58} C${x} ${y+ph*0.2} ${x+w*0.3} ${y-ph*0.04} ${x+w*0.58} ${y+ph*0.06} C${x+w*0.9} ${y+ph*0.1} ${x+w*1.03} ${y+ph*0.5} ${x+w*0.94} ${y+ph*0.78} C${x+w*0.84} ${y+ph*1.05} ${x+w*0.16} ${y+ph*1.06} ${x+w*0.04} ${y+ph*0.58} Z" fill="${g}"/>`
      +[[0.3,0.4],[0.62,0.32],[0.5,0.7],[0.78,0.62]].map(([a,b])=>`<ellipse cx="${x+w*a}" cy="${y+ph*b}" rx="${Math.max(0.7,w*0.035)}" ry="${Math.max(0.5,w*0.02)}" fill="${dark}"/>`).join('');
  }
  case 'produce':{
    // A loose vegetable or fruit: round, with a stem end.
    const rx=w/2, ry=h/2;
    return `<ellipse cx="${x+rx}" cy="${top+ry}" rx="${rx}" ry="${ry}" fill="${g}"/>`
      +`<ellipse cx="${x+rx*0.72}" cy="${top+ry*0.62}" rx="${rx*0.28}" ry="${ry*0.2}" fill="#fff" opacity=".28"/>`
      +`<path d="M${x+rx} ${top+1} q${rx*0.1} ${-Math.min(4,h*0.14)} ${rx*0.42} ${-Math.min(4,h*0.14)}" stroke="#5d7a4a" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
  }
  default:{
    // A box or a bag: a lid band and a little give at the top for food.
    const bag=kind==='food'&&k%2===1;
    const lid=Math.min(h*0.16,5);
    return (bag
      ?`<path d="M${x+1} ${top+lid*0.6} L${x+w-1} ${top+lid*0.6} L${x+w} ${top+h} L${x} ${top+h} Z" fill="${g}"/>`
        +`<path d="M${x+1} ${top+lid*0.6} q${w/4} ${-lid*0.8} ${w/2-1} 0 q${w/4} ${-lid*0.8} ${w/2-1} 0" fill="${dark}"/>`
      :`<rect x="${x}" y="${top}" width="${w}" height="${h}" rx="${Math.min(2.5,w*0.08)}" fill="${g}"/>`
        +`<rect x="${x}" y="${top}" width="${w}" height="${lid}" rx="${Math.min(2.5,w*0.08)}" fill="${dark}" opacity=".55"/>`);
  }
  }
}

function organizerLayer(type, w, h, lift, front){
  switch(type){
  case 'clear-bin':
    return front
      ?`<rect x="0.5" y="${h*0.34}" width="${w-1}" height="${h*0.66-0.5}" rx="3" fill="rgba(214,236,240,.38)" stroke="rgba(110,150,160,.85)" stroke-width="1"/>`
        +`<line x1="2" y1="${h*0.34+1.5}" x2="${w-2}" y2="${h*0.34+1.5}" stroke="#fff" stroke-opacity=".9" stroke-width="1.2"/>`
      :'';
  case 'tray':
    return front
      ?`<rect class="wv-tray" x="0.5" y="${h-Math.min(9,h*0.2)}" width="${w-1}" height="${Math.min(9,h*0.2)-0.5}" rx="2.5" fill="#d8d2c6" stroke="#9c958a" stroke-width="1"/>`
      :'';
  case 'basket':
    return front
      ?`<rect x="0.5" y="${h*0.48}" width="${w-1}" height="${h*0.52-0.5}" rx="3" fill="#b98a55" stroke="#8a6238" stroke-width="1"/>`
        +`<rect x="0.5" y="${h*0.48}" width="${w-1}" height="${h*0.52-0.5}" rx="3" fill="url(#wv-weave)"/>`
      :'';
  case 'turntable':
    return front?'':`<ellipse cx="${w/2}" cy="${h-lift/2}" rx="${w/2}" ry="${Math.max(2,lift/2)}" fill="#e7e2d8" stroke="#9c958a" stroke-width="1"/>`;
  case 'riser':
    return front?`<rect x="0" y="${h-lift}" width="${w}" height="4" rx="1" fill="#8f9893"/>`
      +`<rect x="0" y="${h-lift}" width="${w}" height="1" fill="#dfe5e1"/>`
      +`<rect x="1" y="${h-lift+3}" width="2.4" height="${lift-3}" fill="#8c958f"/>`
      +`<rect x="${w-3.4}" y="${h-lift+3}" width="2.4" height="${lift-3}" fill="#8c958f"/>`
      :`<rect x="4.5" y="${h-lift+5}" width="${w-9}" height="${lift-6}" rx="2" fill="rgba(70,60,40,.05)" stroke="rgba(70,60,40,.28)" stroke-dasharray="3 3"/>`;
  case 'door-rack':
    return '';
  case 'divider':
    return front?`<g stroke="rgba(90,110,100,.55)" stroke-width="1.4"><line x1="${w*0.33}" y1="${h*0.45}" x2="${w*0.33}" y2="${h}"/><line x1="${w*0.66}" y1="${h*0.45}" x2="${w*0.66}" y2="${h}"/></g>`:'';
  default:
    return front?`<rect x="0.5" y="${h*0.55}" width="${w-1}" height="${h*0.45-0.5}" rx="3" fill="rgba(200,190,170,.5)" stroke="rgba(120,110,95,.7)"/>`:'';
  }
}

/* A bottle or can lying on a rack, seen end on: its base, a ring and the
   neck or lid in the middle. */
function endShape(kind, x, w, top, h, color, uid){
  const r=Math.min(w,h)/2, cx=x+w/2, cy=top+h-r;
  return `<circle class="wv-end" cx="${cx}" cy="${cy}" r="${r}" fill="url(#${uid}-g)" stroke="${shade(color,0.7)}" stroke-width=".8"/>`
    +`<circle cx="${cx}" cy="${cy}" r="${r*(kind==='bottle'?0.4:0.78)}" fill="${shade(color,kind==='bottle'?0.62:1.14)}" stroke="${shade(color,0.6)}" stroke-width=".6"/>`;
}

function itemSvg(item, wPx, hPx, liftPx, uid){
  const units=Math.max(1,item.count||1);
  const gap=units>1?Math.max(1.5,wPx*0.04):0;
  const uw=(wPx-gap*(units-1))/units;
  const body=hPx-liftPx;
  let shapes='';
  item.units=[];
  const org0=item.organizer&&item.organizer.type;
  if(org0==='riser'&&item.riserKind==='can'){
    // Stepped: three rows of cans, the back row highest, each step's front
    // edge showing under the row it carries.
    const uh=body*0.62, steps=[hPx-liftPx, hPx-liftPx/2, hPx];
    steps.forEach((base,r)=>{
      if(r<2) shapes+=`<rect x="0" y="${base}" width="${wPx}" height="${hPx-base}" fill="${r?'#a3aba6':'#959e98'}"/><rect x="0" y="${base}" width="${wPx}" height="1.2" fill="#dfe5e1"/>`;
      for(let k=0;k<units;k++){
        const x=k*(uw+gap)+(r===1?uw*0.08:0);
        shapes+=unitShape(item.kind, x, uw*(r===1?0.84:1), base-uh, uh, item.color, uid, k);
      }
    });
    item.units=null;
    return itemSvgWrap(item, wPx, hPx, liftPx, uid, shapes, true);
  }
  if(item.hung){
    /* On a rod: clothes seen as they hang, edge on, a hanger's hook over
       the rod and one after another along it. */
    const n=clamp(Math.round(wPx/15),2,8), sw=wPx/n, hook=Math.min(9,hPx*0.12);
    for(let k=0;k<n;k++){
      const x=k*sw, len=(hPx-hook)*[1,0.9,0.96,0.86][k%4], c=k%2?shade(item.color,0.9):item.color;
      shapes+=`<path d="M${x+sw/2} ${hook} v${-hook*0.55} a${hook*0.28} ${hook*0.28} 0 1 1 ${hook*0.5} ${hook*0.1}" fill="none" stroke="#8d9490" stroke-width="1.3" stroke-linecap="round"/>`
        +`<path d="M${x+sw/2} ${hook-1} L${x+sw-0.8} ${hook+3} V${hook+len-2.5} q0 2.5 -2.5 2.5 H${x+3.3} q-2.5 0 -2.5 -2.5 V${hook+3} Z" fill="${c}" stroke="${shade(item.color,0.7)}" stroke-width=".6" stroke-linejoin="round"/>`;
    }
    item.units=null;
    return itemSvgWrap(item, wPx, hPx, liftPx, uid, shapes, false);
  }
  const folded=item.kind==='garment';
  for(let k=0;k<units;k++){
    // A little variety in height, so a row of three reads as three things.
    const uh=body*(units>1?[1,0.88,0.95][k]:1);
    shapes+=item.lies?endShape(item.kind, k*(uw+gap), uw, body-uh, uh, item.color, uid)
      :unitShape(folded?'linen':isPotato(item.name)?'potato':item.kind, k*(uw+gap), uw, body-uh, uh, item.color, uid, k);
    item.units.push({ x:k*(uw+gap), w:uw, top:body-uh, h:uh });
  }
  return itemSvgWrap(item, wPx, hPx, liftPx, uid, shapes, false);
}

function itemSvgWrap(item, wPx, hPx, liftPx, uid, shapes, tiered){
  const org=tiered?'':item.organizer&&item.organizer.type;
  const body=hPx-liftPx;
  const fs=clamp(Math.min(hPx*0.2,wPx/6.4),7.5,11);
  const chars=Math.max(3,Math.floor(wPx/(fs*0.56)));
  const name=item.name.length>chars?item.name.slice(0,chars-1)+'…':item.name;
  const lw=Math.min(wPx-2,name.length*fs*0.56+8);
  const ly=Math.max(1,body*0.55-fs*0.65);
  /* One bottle is too narrow to carry its name, so it wears it as a bubble
     that comes up when it is pointed at, chosen or carried. */
  const narrow=wPx<NAME_MIN_PX;
  return `<svg class="wv-item-svg" viewBox="0 0 ${wPx} ${hPx}" width="${wPx}" height="${hPx}" aria-hidden="true">`
    +`<defs><linearGradient id="${uid}-g" x1="0" x2="1"><stop offset="0" stop-color="${shade(item.color,0.86)}"/><stop offset=".42" stop-color="${shade(item.color,1.1)}"/><stop offset="1" stop-color="${shade(item.color,0.78)}"/></linearGradient></defs>`
    +(item.hung?'':`<ellipse cx="${wPx/2}" cy="${hPx-0.5}" rx="${wPx*0.56}" ry="${Math.max(1.5,hPx*0.035)}" fill="rgba(45,35,15,.22)"/>`)
    +(org?organizerLayer(org,wPx,hPx,liftPx,false):'')
    +`<g class="wv-depth"></g>`
    +shapes
    +(org?organizerLayer(org,wPx,hPx,liftPx,true):'')
    +(narrow?'':`<g class="wv-tag"><rect x="${(wPx-lw)/2}" y="${ly}" width="${lw}" height="${fs*1.35}" rx="2.5" fill="#fffdf7" stroke="rgba(40,40,30,.18)"/>`
    +`<text x="${wPx/2}" y="${ly+fs*1.02}" font-size="${fs}" text-anchor="middle">${esc(name)}</text></g>`)
    +`</svg>`+(narrow?`<span class="wv-name" aria-hidden="true">${esc(item.name)}</span>`:'');
}

/* A bin someone adds to hold several small things (Saawan, 12-18: "enter
   objects into a container and then label the container"). Clear, so what
   is in it shows through its front; its label on the front, and how many
   things it holds on its rim. */
function binSvg(item, wPx, hPx, n){
  const fs=clamp(Math.min(hPx*0.2,wPx/6.4),7.5,11);
  const chars=Math.max(3,Math.floor((wPx-8)/(fs*0.56)));
  const name=item.name.length>chars?item.name.slice(0,chars-1)+'…':item.name;
  const lw=Math.min(wPx-6,name.length*fs*0.56+10);
  const rim=hPx*0.14, ly=Math.min(hPx-fs*1.35-3, hPx*0.58);
  return `<svg class="wv-item-svg" viewBox="0 0 ${wPx} ${hPx}" width="${wPx}" height="${hPx}" aria-hidden="true">`
    +`<ellipse cx="${wPx/2}" cy="${hPx-0.5}" rx="${wPx*0.54}" ry="${Math.max(1.5,hPx*0.035)}" fill="rgba(45,35,15,.22)"/>`
    +`<path d="M1 ${rim} H${wPx-1} L${wPx-3.5} ${hPx-1} H3.5 Z" fill="rgba(206,228,236,.46)" stroke="rgba(84,128,142,.95)" stroke-width="1.4" stroke-linejoin="round"/>`
    +`<rect x="0.5" y="${rim-Math.max(3,hPx*0.08)}" width="${wPx-1}" height="${Math.max(3,hPx*0.08)}" rx="2" fill="rgba(160,198,209,.95)" stroke="rgba(84,128,142,.95)"/>`
    +`<g class="wv-tag"><rect x="${(wPx-lw)/2}" y="${ly}" width="${lw}" height="${fs*1.35}" rx="2.5" fill="#fffdf7" stroke="rgba(40,40,30,.28)"/>`
    +`<text x="${wPx/2}" y="${ly+fs*1.02}" font-size="${fs}" text-anchor="middle">${esc(name)}</text></g>`
    +(n?`<g class="wv-box-count"><circle cx="${wPx-8}" cy="${Math.max(8,rim-2)}" r="7.5" fill="#2f5d43"/><text x="${wPx-8}" y="${Math.max(8,rim-2)+3.2}" font-size="9" text-anchor="middle">${n}</text></g>`:'')
    +`</svg>`;
}
const BIN_W=12, BIN_H=6.5;  // a rough bin, in inches
const BIN_D=13;            // and about this deep, front to back: two rows of most shelves
const BIN_FILL=2.5;         // how many rows deep it is packed: its width, this many times over
const KIND_WORD={ produce:'Produce', bottle:'Bottles', can:'Cans', dish:'Dishes', tool:'Tools', toy:'Toys', garment:'Clothes', shoe:'Shoes' };

/* ---------- the view ---------- */

export function buildWallView({ geometry, map, placements=[], containers:savedBins=[], extras:savedOwn=[], edits={}, host, layout, organizerPlan={}, readOnly=false, flashNeedKey='', wall:faceWall='' }){
  const W=Math.max(8, Number(geometry.width)||30);
  const H=Math.max(10, Number(geometry.height)||60);
  const D=Math.max(4, Number(geometry.depth)||14);
  const NSH=Math.max(1, Math.round(Number(geometry.shelfCount))||(map?map.length:5)||5);
  const fracs=(Array.isArray(geometry.shelfYFracs)?geometry.shelfYFracs:[]).map(Number).filter(n=>Number.isFinite(n)&&n>=0&&n<=1);
  const shelfYs=boardYsFromFracs(fracs.length?fracs:evenShelfFracs(NSH), H);
  const gapAbove=gapsAboveFor(shelfYs, H);
  const rowsByShelf=new Map(map.map(row=>[row.shelfIndex,row]));

  /* The rows on a door, drawn as a door swung open beside the unit with a
     bin per row; the rest on boards, board j carrying the j-th of them, the
     way layouts/shelves.js and layouts/cabinet.js count them. */
  const fridge=layout&&layout.type==='fridge'
    ?fridgePlan({ setup:layout.setup, map, layout, width:W, height:H, depth:D }):null;
  /* A garage rack is posts and decks with the garage around it: no case,
     and its lowest row is the floor under it. */
  const rack=!!layout&&layout.type==='garage-rack';
  const doorRows=!fridge&&hangsDoorRows(layout)?[...doorRowsOf(map, layout)].sort((a,b)=>a-b):[];
  const shelfRows=doorRows.length?shelfRowsOf(map, layout):null;
  const lastRow=Math.max(-1,...map.map((r,i)=>Number.isInteger(r&&r.shelfIndex)?r.shelfIndex:i));
  const boardRow=j=>!shelfRows?j:j<shelfRows.length?shelfRows[j]:lastRow+1+(j-shelfRows.length);
  /* Drawers, a closet's rod and the like: the rows where js/wallParts.js
     puts them. A row on the door is not one of them (a reach-in closet's
     rack, below). */
  const parts=fridge?null:wallParts(layout&&layout.type, { setup:layout&&layout.setup, W, H, D, T, shelfYs, gapAbove, rowsByShelf,
    NSH:shelfRows&&shelfRows.length?Math.min(NSH,shelfRows.length):NSH, rowOf:boardRow, map, layout, wall:faceWall });
  /* A walk-in or an L is drawn one wall at a time: the wall faced, as wide
     as it is face on. What is on the other walls is kept, not drawn. */
  const roomWalls=parts&&parts.room?parts.walls:null;
  const Wv=parts&&parts.width||W;
  const x0=-W/2+T+1, x1=W/2-T-1;
  const surfaces=[];
  if(!fridge&&!parts) shelfYs.forEach((y,j)=>{
    const index=boardRow(j);
    surfaces.push({ index, key:String(index), kind:'shelf', row:rowsByShelf.get(index)||null, y, gap:gapAbove[j], x0, x1, length:x1-x0, board:y<H-T*2&&y>T*1.6 });
  });
  if(parts) parts.slots.forEach(slot=>{
    surfaces.push({ index:slot.index, key:String(slot.index), kind:slot.kind, part:slot.part, row:rowsByShelf.get(slot.index)||null,
      y:slot.y, gap:slot.gap, x0:slot.x-slot.length/2, x1:slot.x+slot.length/2, length:slot.length, board:false, depth:slot.depth,
      ...(slot.kind==='rod'?{ rodY:slot.rodY }:{}), ...(slot.wall?{ wall:slot.wall }:{}), ...(slot.off?{ off:true }:{}) });
  });
  const doorGap=2.2;
  const doorW=layout&&layout.type==='cabinet'?W/2:Math.min(W-2*T,24);
  const doorDrawnW=doorW*0.9;    // laid nearly flat, so its bins are wide enough to fill
  const doorX0=W/2+doorGap, doorX1=doorX0+doorDrawnW;
  /* Door racks the reader added from the inventory hang in the door's free
     bins, one each, as racks of the door's own row: things put there stay
     in that zone. */
  const rackNeeds=(organizerPlan.productNeeds||[]).filter(n=>n&&n.addedByUser&&visualTypeFor(n)==='door-rack');
  if(doorRows.length){
    const addedRacks=rackNeeds.reduce((a,n)=>a+Math.max(1,Number(n.qty)||1),0);
    const rack=openDoor({ role:layout.type, hinge:'right', x0:0, x1:doorW, y0:T, y1:H-T, bins:Math.min(5,Math.max(3,doorRows.length+addedRacks)) });
    const used=new Set();
    doorRows.forEach((index,t)=>{
      const b=binOf(t, doorRows.length, rack.bins);
      used.add(b);
      surfaces.push({ index, key:String(index), kind:'door', row:rowsByShelf.get(index)||null, y:rack.binYs[b], gap:rack.binH+2.5,
        x0:doorX0+1.2, x1:doorX1-1.2, length:doorDrawnW-2.4 });
    });
    const home=doorRows[doorRows.length-1];
    const owners=rackNeeds.flatMap(n=>Array(Math.max(1,Number(n.qty)||1)).fill(n));
    [...Array(rack.bins).keys()].filter(b=>!used.has(b)).slice(0, addedRacks).forEach((b,k)=>{
      const need=owners[k];
      surfaces.push({ index:home, key:`${home}:r${k}`, rack:k, kind:'door', row:rowsByShelf.get(home)||null, y:rack.binYs[b], gap:rack.binH+2.5,
        x0:doorX0+1.2, x1:doorX1-1.2, length:doorDrawnW-2.4,
        flash:!!flashNeedKey&&(need.productId===flashNeedKey||need.pickedProductId===flashNeedKey||needKeyFor(need)===flashNeedKey) });
    });
  }
  /* A fridge: its shelves, drawers and freezer where fridgePlan puts them,
     and each door laid open flat beside the box, on its hinge side, with
     its bins facing out. */
  const panels=[];
  if(fridge){
    fridge.doors.forEach(d=>{
      const dw=d.width*0.78;
      const left=d.hinge==='left';
      const px0=left?-W/2-doorGap-dw:W/2+doorGap, px1=px0+dw;
      panels.push({ d, px0, px1 });
    });
    fridge.slots.forEach(slot=>{
      const row=rowsByShelf.get(slot.index)||null;
      if(slot.kind==='door'){
        const panel=panels.find(q=>q.d.role===slot.door&&q.d.hinge===slot.hinge&&q.d.binYs[slot.bin]===slot.y)||panels[0];
        const d=panel.d, b=slot.bin;
        // Open above up to the next bin, which is why a tall bottle stands in one.
        const above=b>0?d.binYs[b-1]-d.binYs[b]-0.8:d.y1-d.binYs[b]-1.5;
        surfaces.push({ index:slot.index, key:String(slot.index), kind:'door', part:'door', row, y:slot.y,
          gap:Math.max(d.binH+2.5,Math.min(above,13)), lip:Math.min(2.4,d.binH*0.6),
          x0:panel.px0+1.2, x1:panel.px1-1.2, length:panel.px1-panel.px0-2.4, panel });
        (panel.used=panel.used||new Set()).add(b);
        return;
      }
      const inset=slot.kind==='drawer'?0.5:0;
      surfaces.push({ index:slot.index, key:String(slot.index), kind:slot.kind, part:slot.part, row,
        y:slot.y+inset, gap:slot.gap, x0:slot.x-slot.length/2, x1:slot.x+slot.length/2, length:slot.length, board:false,
        depth:Number(slot.depth)||0, ...(slot.lies?{ lies:true }:{}) });
    });
  }
  surfaces.sort((a,b)=>a.index-b.index||b.y-a.y);
  /* How deep each level is, and how many rows of things that is front to
     back (LANE_D apiece). A door's bin holds one row. Seen from the front
     the rows stand one behind another; from above (the top view, below)
     each is a strip of the shelf. */
  surfaces.forEach(sf=>{
    sf.depth=sf.kind==='door'?Math.min(5,D*0.4):Math.max(3,sf.depth||D-T);
    // Small things go three deep on less: a shelf that holds a third row has it.
    const held=1+Math.max(0,...placements.filter(p=>p&&p.shelfIndex===sf.index).map(p=>Number(p.lane)||0));
    sf.lanes=sf.kind==='door'||sf.kind==='rod'?1:clamp(Math.max(Math.floor(sf.depth/LANE_D),Math.min(held,Math.floor((sf.depth+1)/SLIM_LANE_D))),1,3);
  });
  /* Every place the plan has, and the ones drawn: a room's other walls are
     places too, so things keep their size and their spot there. */
  const allSurfaces=surfaces.slice();
  for(let k=surfaces.length-1;k>=0;k--) if(surfaces[k].off) surfaces.splice(k,1);
  const surfaceOf=i=>allSurfaces.find(s=>s.index===i&&s.rack==null)||null;
  const surfaceByKey=k=>allSurfaces.find(s=>s.key===k)||null;

  /* ---------- the items, as data ---------- */
  const laneIn=at=>at&&Number.isInteger(at.lane)&&at.lane>0?at.lane:0;
  const surfaceKindOf=row=>row.surface||(layout&&layout.surfaceFor&&layout.surfaceFor(row.shelfIndex))||'shelf';
  const items=[];
  let colorI=0;
  map.forEach(row=>{
    (row.items||[]).forEach((it,idx)=>{
      const id=itemIdFor(row.shelfIndex, idx, it.name);
      const placed=placements.find(p=>p.itemId===id);
      const kind=semanticItemKind(it.name, surfaceKindOf(row));
      const at=placed&&surfaceOf(placed.shelfIndex)?placed:null;
      items.push({ id, row, kind, name:it.name, size:it.size||'m', flags:it.flags||[],
        hIn:semanticItemHeight(kind, it.size), color:colorFor(it.name,colorI++),
        shelfIndex:at?at.shelfIndex:row.shelfIndex, slot:at?at.slot:idx, spot:at&&typeof at.spot==='string'?at.spot:'', lane:laneIn(at) });
    });
  });
  const { mountedElsewhere, unplaced }=assignOrganizers({ map, layout, organizerPlan, items,
    surfaceLength:i=>{ const s=surfaceOf(i); return s?s.length:W; } });
  /* A shelf riser is two spots: one thing on top, one underneath. A can
     riser is stepped, its cans in rows that climb toward the back. */
  items.forEach(i=>{
    const o=i.organizer;
    i.riserKind=o&&o.type==='riser'?(o.needType==='can-riser'?'can':'shelf'):'';
  });
  /* ---------- one size per thing, one thing per unit ----------

     A thing keeps one size wherever it stands. It used to be drawn as wide
     as its share of the shelf and as tall as the shelf allowed, so the same
     box grew and shrank from shelf to shelf (Saawan, 12-18). The size comes
     from what it is; the height gives way only to the shelf the plan put it
     on, since the plan says it fits there. Anywhere lower it is drawn as it
     is and flagged too tall.

     And a line of the plan that names several ("Beer bottles") is that many
     separate things, each moved on its own. A group an organizer holds (a
     bin of snacks, cans on a riser) still moves as the organizer does. */
  /* A drawer of a bank is a box to its brim: its slot is already the
     inside of the box (js/wallParts.js), so only the lip comes off. */
  const roomOf=sf=>sf.kind==='door'?sf.gap-1:sf.kind==='rod'?sf.gap-0.5:sf.kind==='drawer'?sf.gap-(parts?0.6:1.2):Math.max(2,sf.gap-T-1.2);
  /* What hangs: clothes and linens, one thing at a time. Nothing else goes
     on a rod (the 3D view's rule, viewer3d.js dropAllowed), and a bin never
     does. Off the rod, clothes are folded: a stack, not their full length. */
  const hangs=item=>!item.container&&!item.organizer&&HANGS.has(item.kind);
  const holdsIt=(sf,item)=>sf.kind!=='rod'||hangs(item);
  const liesOn=(item,sf)=>!!sf.lies&&!item.container&&!item.organizer&&(item.kind==='bottle'||item.kind==='can');
  const standH=(item,sf)=>liesOn(item,sf)?item.wFix:item.kind==='garment'&&sf.kind!=='rod'?Math.min(item.hFix,FOLDED_H):item.hFix;
  const liftFor=(item,room)=>{
    const org=item.organizer&&item.organizer.type;
    return item.riserKind==='shelf'?clamp(room*0.42,3,7):org==='riser'?Math.min(3.5,room*0.3):org==='turntable'?0.9:0;
  };
  /* What its owner calls it now (js/arrangeEdits.js). Its place, its box and
     how many it stands for are still the plan's. */
  items.forEach(i=>{
    i.planName=i.name;
    i.name=shownName(edits,i.id,i.name);
    if(i.name===i.planName||i.organizer||i.kind==='garment') return;
    i.kind=semanticItemKind(i.name, surfaceKindOf(i.row));
    i.hIn=semanticItemHeight(i.kind, i.size);
  });
  items.forEach(i=>{
    const home=surfaceOf(i.row.shelfIndex);
    const room=home?roomOf(home):60;
    i.lift=liftFor(i, room);
    /* A box of cereal is taller than a jar: where a thing's name says how
       tall it is (itemLibrary.js) it stands that tall, so what is behind a
       row of short things shows over it. Never shorter than its kind. */
    const rough=i.organizer||i.kind==='garment'||i.kind==='linen'?null:roughSize(i.name, i.size);
    if(rough) i.hIn=Math.max(i.hIn, rough.h);
    i.hFix=Math.max(1.6,Math.min(i.hIn, room-i.lift));
    i.nat=naturalItemWidth(i.kind,i.size);
    i.count=unitCountFor(i.planName,i.kind,i.size);
  });
  const groupW=i=>i.organizer
    ?Math.max(i.count*i.nat+(i.count-1)*0.8+1.2, i.riserKind==='shelf'?9:7)
    :i.count*(i.nat+PACK_GAP)-PACK_GAP;
  /* Fewer of a thing rather than a shelf drawn over full: the count gives
     way to the shelf the plan chose, once, before anything is moved. */
  allSurfaces.forEach(sf=>{
    if(sf.rack!=null) return;
    const here=items.filter(i=>i.row.shelfIndex===sf.index);
    const used=()=>here.reduce((a,i)=>a+groupW(i)+PACK_GAP,-PACK_GAP);
    for(let guard=0;guard<40&&used()>sf.length;guard++){
      const most=here.filter(i=>i.count>1).sort((a,b)=>b.count-a.count)[0];
      if(!most) break;
      most.count--;
    }
    /* Still too wide with one of each: the plan put them all here, so they
       fit here, and it is the guessed widths that are off. They narrow
       together, once, and keep that width wherever they go. */
    const fit=Math.min(1,Math.max(0.55,(sf.length-PACK_GAP*(here.length-1))/Math.max(1,here.reduce((a,i)=>a+groupW(i),0))));
    here.forEach(i=>{ i.wFix=(i.organizer?groupW(i):i.nat)*fit; });
  });
  items.forEach(i=>{ if(i.wFix==null) i.wFix=i.organizer?groupW(i):i.nat; });
  items.slice().forEach(i=>{
    if(i.organizer||i.count<2) return;
    const n=i.count;
    i.count=1;
    for(let k=1;k<n;k++){
      const id=`${i.id}~${k}`;
      const placed=placements.find(q=>q.itemId===id);
      const at=placed&&surfaceOf(placed.shelfIndex)?placed:null;
      items.push({ ...i, id, unitOf:i.id, unitK:k,
        shelfIndex:at?at.shelfIndex:i.shelfIndex, slot:at?at.slot:i.slot+k*0.01,
        spot:at&&typeof at.spot==='string'?at.spot:'', lane:at?laneIn(at):i.lane });
    }
  });
  // Taken off by its owner, after everything has had its size from the shelf
  // the plan put it on, so what is left keeps the size it had.
  for(let k=items.length-1;k>=0;k--) if(isGone(edits,items[k].id)) items.splice(k,1);
  const unders=items.filter(i=>i.riserKind==='shelf').map(host=>({ key:`u:${host.id}`, kind:'under', host, index:host.shelfIndex, active:false, x0:0, x1:0, y:0, gap:0 }));
  const underOf=k=>unders.find(u=>u.key===k)||null;
  /* ---------- things someone added ----------

     From the library or typed in (js/itemLibrary.js): not a line of the plan,
     so each is sized on its own here, after the plan's things have taken
     their sizes from the shelves the plan put them on, and is one thing. */
  let ownSeq=0;
  function ownItem(def, at){
    const sf=surfaceOf(at?at.shelfIndex:def.shelfIndex)||surfaces.find(q=>q.rack==null)||surfaces[0];
    ownSeq=Math.max(ownSeq, Number((/^own~(\d+)$/.exec(String(def.id))||[])[1])||0);
    const kind=semanticItemKind(def.name, sf.kind==='drawer'?'drawer':sf.kind==='rod'?'rod':'shelf');
    const size=def.size==='s'||def.size==='l'?def.size:'m';
    const item={ id:String(def.id), own:true, kind, name:String(def.name), size, flags:[], color:colorFor(def.name,colorI++),
      row:sf.row||{ shelfIndex:sf.index }, count:1, organizer:null, riserKind:'', lift:0,
      shelfIndex:sf.index, slot:at?Number(at.slot)||0:1e3, spot:at&&typeof at.spot==='string'?at.spot:'', lane:laneIn(at) };
    sizeOwn(item, sf);
    items.push(item);
    return item;
  }
  /* Its size: about that of what its name says it is (itemLibrary.js
     roughSize), or of its kind when the name says nothing a rule knows, at
     the size its owner chose. Clothes on a rod keep the hanger spacing. */
  function sizeOwn(item, sf){
    const rough=sf.kind==='rod'||item.kind==='garment'?null:roughSize(item.name, item.size);
    item.hIn=rough?rough.h:semanticItemHeight(item.kind, item.size);
    item.nat=rough?rough.w:naturalItemWidth(item.kind, item.size);
    item.wFix=Math.min(item.nat, sf.length);
    item.hFix=Math.max(1.6,Math.min(item.hIn, roomOf(sf)));
  }
  (Array.isArray(savedOwn)?savedOwn:[]).forEach(d=>{
    if(!d||!d.id||!d.name||items.some(i=>i.id===String(d.id))) return;
    const placed=placements.find(q=>q.itemId===String(d.id));
    ownItem(d, placed&&surfaceOf(placed.shelfIndex)?placed:null);
  });

  /* ---------- bins ----------

     A bin stands on a shelf like any other thing and is moved like one.
     What is in it has the key `in:<bin id>` in place of a shelf's, is drawn
     inside the bin, and goes where the bin goes. A bin is packed a few
     rows deep (BIN_FILL): rough sizes are enough to say when it is full. */
  const bins=[];
  let binSeq=0;
  function binItem(c){
    const sf=surfaceOf(c.shelfIndex)||surfaces.find(q=>q.rack==null)||surfaces[0];
    binSeq=Math.max(binSeq, Number((/^bin~(\d+)$/.exec(String(c.id))||[])[1])||0);
    const item={ id:String(c.id), container:true, kind:'container', label:String(c.label||'').slice(0,24), name:'Bin', size:'m', flags:[],
      row:sf.row||{ shelfIndex:sf.index }, color:'#8fb3c0', count:1, organizer:null, riserKind:'', spot:'',
      shelfIndex:sf.index, slot:Number(c.slot)||0, lane:laneIn(c), sk:sf.key, lift:0, nat:BIN_W, hIn:BIN_H,
      wFix:Math.min(BIN_W, sf.length), hFix:Math.max(3,Math.min(BIN_H, roomOf(sf))) };
    bins.push(item); items.push(item);
    return item;
  }
  (Array.isArray(savedBins)?savedBins:[]).forEach(c=>{ if(c&&c.id&&!bins.some(b=>b.id===String(c.id))) binItem(c); });
  const boxOf=key=>typeof key==='string'&&key.startsWith('in:')?bins.find(b=>b.id===key.slice(3))||null:null;
  const insideOf=b=>items.filter(i=>i.sk===`in:${b.id}`).sort((a,c)=>a.slot-c.slot);
  /* ---------- one thing on another ----------

     A thing put straight on top of another has the key `s:<id of the one
     below>` in place of a shelf's: it takes no room along the shelf, stands
     on the other's top, and goes where that goes. js/stacking.js says what
     can stand on what. */
  const baseThing=key=>typeof key==='string'&&key.startsWith('s:')?items.find(i=>i.id===key.slice(2))||null:null;
  const riderOf=item=>items.find(i=>i.sk===`s:${item.id}`)||null;
  const above=item=>{ const out=[]; for(let i=riderOf(item);i&&out.length<MOST_HIGH&&!out.includes(i);i=riderOf(i)) out.push(i); return out; };
  const below=item=>{ const out=[]; for(let i=baseThing(item.sk);i&&out.length<MOST_HIGH&&!out.includes(i);i=baseThing(i.sk)) out.push(i); return out; };
  const footOf=item=>below(item).pop()||item;
  const inWords=item=>({ name:item.name, kind:item.kind, flags:item.flags, container:item.container, organizer:item.organizer, riserKind:item.riserKind, w:item.wFix, h:item.hFix });
  const stackable=sf=>!!sf&&sf.kind!=='rod'&&sf.kind!=='door'&&!sf.lies;
  /* Whether `item`, with whatever is on it, can be put on `host`. */
  function canStack(item, host){
    if(item===host||above(item).includes(host)||(riderOf(host)&&riderOf(host)!==item)) return false;
    const foot=footOf(host), sf=surfaceByKey(foot.sk);
    if(!stackable(sf)||!allowed(item, sf)) return false;
    return below(host).length+2+above(item).length<=MOST_HIGH&&sitsOn(inWords(item), inWords(host));
  }
  const stackH=(list, sf)=>list.reduce((a,i)=>a+standH(i,sf),0);
  /* What a thing stands on, up from the shelf, and how high it reaches with
     what is on it. */
  const upOf=(item, sf)=>stackH(below(item),sf);
  const reachOf=(item, sf)=>upOf(item,sf)+itemBox(item,sf).hIn+stackH(above(item),sf);
  /* The place a thing is on in the end: a bin's shelf for what is in it,
     the riser's shelf for what is under one, the shelf a stack stands on. */
  function baseOf(item, depth=0){
    const sk=item.sk||String(item.shelfIndex);
    const b=boxOf(sk);
    if(b&&depth<3) return baseOf(b, depth+1);
    if(sk.startsWith('u:')){ const u=underOf(sk); return u&&depth<3?baseOf(u.host, depth+1):null; }
    const below=baseThing(sk);
    if(below&&depth<=MOST_HIGH) return baseOf(below, depth+1);
    return surfaceByKey(sk)||surfaceOf(item.shelfIndex);
  }
  // On a wall of a room other than the one faced.
  const offOf=item=>{ const sf=baseOf(item); return !!(sf&&sf.off); };
  const goesInBin=item=>!item.container&&!item.organizer&&!item.riserKind;
  const tooBig=(b,item)=>item.nat>b.wFix+0.01;
  const holds=(b,item)=>goesInBin(item)&&!tooBig(b,item)&&insideOf(b).filter(i=>i!==item).reduce((a,i)=>a+i.nat,0)+item.nat<=b.wFix*BIN_FILL+0.01;
  /* Why a thing does not fit where it now is: the bin is full or too small
     for it, the shelf is too full, or the board above is too low. Null when
     it does. Nothing stops it: its owner is asked (settleDrop). */
  function overOf(item){
    const b=boxOf(item.sk), sf=surfaceByKey(item.sk);
    if(b) return holds(b,item)?null:{ bin:b.name, big:tooBig(b,item) };
    if(!sf){
      const on=baseThing(item.sk)?baseOf(item):null, high=on?reachOf(item,on)-roomOf(on):0;
      return high>0.25?{ wide:0, tall:high, deep:0 }:null;
    }
    const wide=pack(sf).by, tall=reachOf(item,sf)-roomOf(sf);
    return wide>0.25||tall>0.25?{ wide:wide>0.25?wide:0, tall:tall>0.25?tall:0, deep:0 }:null;
  }
  const places=()=>items.map(i=>({ i, full:!!(surfaceByKey(i.sk)||{}).full, at:{ sk:i.sk, shelfIndex:i.shelfIndex, slot:i.slot, lane:i.lane, tight:i.tight } }));
  /* `from` is where everything stood before (places), `done` what a drop does
     when it stays. */
  function settleDrop(item, from, sf, done){
    const was=from.find(q=>q.i===item);
    let over=overOf(item);
    // Moved along its own shelf, it is asked only if this is what filled a row.
    if(over&&was.at.sk===item.sk&&(over.bin||was.full||over.tall)) over=null;
    const back=()=>{
      from.forEach(q=>Object.assign(q.i,q.at));
      relayout(); paint();
      if(selected===item&&handlers.onSelect) handlers.onSelect(item, whereOf(item));
      if(handlers.announce) handlers.announce(`${item.name} is back on ${whereOf(item)}.`);
    };
    if(!over||!handlers.onOver||!handlers.onOver(item, sf, over, { keep:done, back })) done();
  }
  /* A name for a bin from what is in it, offered until its owner types one. */
  function suggestionsFor(b){
    const inside=insideOf(b);
    if(!inside.length) return [];
    const names=[...new Set(inside.map(i=>i.name))];
    const kinds=inside.map(i=>i.kind);
    const top=[...new Set(kinds)].sort((a,c)=>kinds.filter(k=>k===c).length-kinds.filter(k=>k===a).length)[0];
    const out=[];
    if(names.length===1) out.push(names[0]);
    if(KIND_WORD[top]) out.push(KIND_WORD[top]);
    if(names.length===2) out.push(names.join(' & '));
    return [...new Set(out)].filter(t=>t.length<=24).slice(0,3);
  }
  /* A bin carries the cautions of what is in it, so the drop rules that
     keep a cleaner off a low shelf still see it inside a bin. */
  function nameBin(b){
    b.flags=[...new Set(insideOf(b).flatMap(i=>i.flags||[]))];
    b.name=b.label||suggestionsFor(b)[0]||'Bin';
  }
  items.forEach(i=>{
    if(i.container) return;
    i.sk=String(i.shelfIndex);
    const sp=i.spot;
    if(sp.startsWith('rack:')){
      const k=`${i.shelfIndex}:r${sp.slice(5)}`;
      if(surfaceByKey(k)) i.sk=k;
    }else if(sp.startsWith('under:')&&!i.riserKind){
      const u=underOf(`u:${sp.slice(6)}`);
      if(u&&!items.some(o=>o!==i&&o.sk===u.key)){ i.sk=u.key; i.shelfIndex=u.host.shelfIndex; }
    }else if(sp.startsWith('in:')&&goesInBin(i)){
      const b=boxOf(sp);
      if(b){ i.sk=sp; i.shelfIndex=b.shelfIndex; }
    }
  });
  /* Stacks last, once everything they stand on has its place. */
  items.forEach(i=>{
    const id=!i.container&&stackedOnId(i.spot), on=id&&items.find(o=>o.id===id);
    if(on&&on!==i&&!on.container&&!riderOf(on)&&!above(i).includes(on)&&below(on).length+2+above(i).length<=MOST_HIGH){ i.sk=`s:${id}`; i.shelfIndex=on.shelfIndex; }
  });
  // At the back with no room there, because its owner said so (the 3D view).
  items.forEach(i=>{ i.tight=!!((i.container?savedBins:placements).find(q=>q&&String(i.container?q.id:q.itemId)===i.id)||{}).tight; });
  /* The viewer screen reads item.userData (name, flags, shelfIndex, slot),
     the way it reads a 3D item. */
  items.forEach(item=>{
    item.userData=item;
    item.itemId=item.id;
  });
  const organizers=items.filter(i=>i.organizer).map(i=>({ userData:{ type:i.organizer.type, spec:i.organizer,
    source:i.organizer.source, shelfIndex:i.row.shelfIndex, addedByUser:!!i.organizer.addedByUser, requestedQty:i.organizer.qty } }));

  /* ---------- the DOM ---------- */
  host.innerHTML='';
  host.classList.add('wv');
  const stage=document.createElement('div');
  stage.className='wv-stage';
  const svg=document.createElementNS(SVGNS,'svg');
  svg.setAttribute('class','wv-svg');
  svg.setAttribute('aria-hidden','true');
  stage.appendChild(svg);
  const layer=document.createElement('div');
  layer.className='wv-items';
  stage.appendChild(layer);
  /* A room's walls, one tab each: a tap faces that wall, and a thing
     dropped on a tab goes to that wall. */
  const tabsEl=roomWalls&&roomWalls.length>1?document.createElement('div'):null;
  if(tabsEl){
    tabsEl.className='wv-walls';
    tabsEl.setAttribute('role','group');
    tabsEl.setAttribute('aria-label','Walls');
    tabsEl.innerHTML=roomWalls.map(w=>`<button type="button" class="wv-wall-tab${w.id===parts.wall?' wv-wall-on':''}" data-wall="${w.id}"${w.id===parts.wall?' aria-current="true"':''}><span class="wv-wall-name"></span><span class="wv-wall-n"></span></button>`).join('');
    roomWalls.forEach(w=>{ tabsEl.querySelector(`[data-wall="${w.id}"] .wv-wall-name`).textContent=w.label; });
    host.appendChild(tabsEl);
  }
  host.appendChild(stage);

  /* On a narrow screen a fridge door with nothing planned on it is left
     out: two empty doors took 40% of a phone's width and left the fridge
     itself five pixels to the inch. */
  let shown=panels;
  let minX=0, maxX=0;
  function extents(avail){
    shown=avail<600?panels.filter(q=>q.d.rows.length):panels;
    minX=Math.min(-Wv/2,...shown.map(q=>q.px0))-1.5;
    maxX=Math.max(doorRows.length?doorX1:Wv/2,...shown.map(q=>q.px1))+1.5;
  }
  extents(Math.max(240, host.clientWidth||600));
  // How high the drawing goes: over a dresser that is past its own top, where
  // things stand in the open.
  const topY=parts?parts.top:H, minY=-4, maxY=topY+1.5;
  let s=6, ox=0, oy=0, pxW=0, pxH=0;
  const X=x=>ox+(x-minX)*s;
  const Y=y=>oy+(maxY-y)*s;
  /* The vanishing point, in inches: centred on the unit at a standing eye,
     eased toward the pointer. */
  const eye={ x:0, y:H*0.58 }, aim={ x:0, y:H*0.58 };
  const project=(x,y,z)=>{ const f=FOCAL/(FOCAL+z); return [X(eye.x+(x-eye.x)*f), Y(eye.y+(y-eye.y)*f)]; };
  const pts=a=>a.map(p=>p.map(n=>n.toFixed(1)).join(',')).join(' ');

  function measure(){
    const avail=Math.max(240, host.clientWidth||600);
    extents(avail);
    const tall=typeof innerHeight==='number'?innerHeight:800;
    const maxPxH=avail<600?Math.max(520,tall*0.86):clamp(tall*0.98,480,920);
    s=Math.min((avail-24)/(maxX-minX), maxPxH/(maxY-minY));
    pxW=(maxX-minX)*s; pxH=(maxY-minY)*s;
    // Small drawing, small tags: at phone scale a full-size tag covers a shelf.
    host.classList.toggle('wv-compact', s<6.5);
    ox=(avail-pxW)/2; oy=10;
    stage.style.height=(pxH+20)+'px';
    svg.setAttribute('width', String(avail));
    svg.setAttribute('height', String(pxH+20));
    svg.setAttribute('viewBox', `0 0 ${avail} ${pxH+20}`);
  }

  /* The static frame is drawn once per size; the perspective parts are
     repainted as the eye moves. */
  let dyn=null, zoneEls=[], highlight=null, labelsOn=true;
  /* A fridge door laid open: the panel, its liner, and the hinge side's
     edge against the box. */
  function fridgeDoors(){
    return shown.map(({ d, px0, px1 })=>{
      const y0=Math.max(0,d.y0), y1=Math.min(H,d.y1);
      return `<rect class="wv-door wv-door-fridge" x="${X(px0)}" y="${Y(y1)}" width="${(px1-px0)*s}" height="${(y1-y0)*s}" rx="${Math.min(6,s)}"/>`
        +`<rect class="wv-door-in wv-door-in-fridge" x="${X(px0+0.9)}" y="${Y(y1-0.9)}" width="${(px1-px0-1.8)*s}" height="${(y1-y0-1.8)*s}" rx="${Math.min(4,s*0.7)}"/>`;
    }).join('');
  }
  function drawFrame(){
    const doorPart=doorRows.length?(()=>{
      const yb=T, yt=H-T, grow=H*0.035;
      return `<polygon class="wv-door" points="${pts([[X(doorX0),Y(yt)],[X(doorX1),Y(yt+grow)],[X(doorX1),Y(yb-grow)],[X(doorX0),Y(yb)]])}"/>`
        +`<polygon class="wv-door-in" points="${pts([[X(doorX0+0.8),Y(yt-0.8)],[X(doorX1-0.8),Y(yt+grow-1)],[X(doorX1-0.8),Y(yb-grow+1)],[X(doorX0+0.8),Y(yb+0.8)]])}"/>`;
    })():'';
    svg.innerHTML=`<defs>
        <linearGradient id="wv-back" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9e1d1"/><stop offset="1" stop-color="#ddd3c0"/></linearGradient>
        <linearGradient id="wv-sideL" x1="0" x2="1"><stop offset="0" stop-color="#f2ece0"/><stop offset="1" stop-color="#e3dac9"/></linearGradient>
        <linearGradient id="wv-sideR" x1="1" x2="0"><stop offset="0" stop-color="#e6ddcc"/><stop offset="1" stop-color="#d9cfbc"/></linearGradient>
        <linearGradient id="wv-board" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e8d6b4"/><stop offset="1" stop-color="#d4bd95"/></linearGradient>
        <linearGradient id="wv-shadow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgba(70,52,25,.26)"/><stop offset="1" stop-color="rgba(70,52,25,0)"/></linearGradient>
        <linearGradient id="wv-aoL" x1="0" x2="1"><stop offset="0" stop-color="rgba(70,52,25,.16)"/><stop offset="1" stop-color="rgba(70,52,25,0)"/></linearGradient>
        <linearGradient id="wv-aoR" x1="1" x2="0"><stop offset="0" stop-color="rgba(70,52,25,.16)"/><stop offset="1" stop-color="rgba(70,52,25,0)"/></linearGradient>
        <radialGradient id="wv-floor" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="rgba(60,50,30,.22)"/><stop offset="1" stop-color="rgba(60,50,30,0)"/></radialGradient>
        <pattern id="wv-peg" width="${(3*s).toFixed(1)}" height="${(3*s).toFixed(1)}" patternUnits="userSpaceOnUse"><circle cx="${(1.5*s).toFixed(1)}" cy="${(1.5*s).toFixed(1)}" r="${Math.max(0.8,s*0.16).toFixed(1)}" fill="rgba(90,70,35,.34)"/></pattern>
        <pattern id="wv-weave" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="3" height="6" fill="rgba(255,240,210,.22)"/></pattern>
      </defs>
      ${parts&&parts.hung?'':`<ellipse cx="${X((minX+maxX)/2)}" cy="${Y(0)}" rx="${pxW*0.55}" ry="${Math.max(10,s*3)}" fill="url(#wv-floor)"/>`}
      ${doorPart}${fridgeDoors()}
      ${parts?`<rect class="wv-case wv-case-${parts.look}" x="${X(parts.body.x0)}" y="${Y(parts.body.y1)}" width="${(parts.body.x1-parts.body.x0)*s}" height="${(parts.body.y1-parts.body.y0)*s}" rx="${Math.min(6,s)}"/>`
        :`<rect class="wv-case${fridge?' wv-case-fridge':''}${rack?' wv-case-rack':''}" x="${X(-W/2)}" y="${Y(H)}" width="${W*s}" height="${H*s}" rx="${Math.min(6,s)}"/>`}
      <g class="wv-dyn"></g>`;
    dyn=svg.querySelector('.wv-dyn');
    // Zone tags hang under each board's front edge, as in the 3D view.
    host.querySelectorAll('.wv-zone').forEach(el=>el.remove());
    zoneEls=surfaces.filter(sf=>sf.row).map(sf=>{
      /* The tag is the shelf's name, and the way in to the shelf seen from
         above (the top view, below). */
      const el=document.createElement('button');
      el.type='button';
      el.className='wv-zone'+(sf.kind==='door'?' wv-zone-door':'');
      const text=sf.rack!=null?'Added rack':zoneLabelText(sf.row);
      el.textContent=text;
      el.dataset.key=sf.key;
      el.title='See this from above';
      el.setAttribute('aria-label', `${text}. See this from above`);
      el.dataset.shelfIndex=String(sf.index);
      el.hidden=!labelsOn;
      stage.appendChild(el);
      sf.full=false;
      sf.note='';
      return { el, sf, text };
    });
  }

  /* The fridge's inside: a cool liner going back, glass shelves, clear
     drawers, the freezer where this model keeps it, and the bins on each
     open door. Items are drawn over it, so a drawer is looked into from the
     front. */
  function paintFridge(){
    const ix0=-W/2+T, ix1=W/2-T, iy0=T, iy1=H-T;
    const b=(x,y)=>project(x,y,D-T);
    const f=(x,y)=>[X(x),Y(y)];
    const R=(x0,y0,x1,y1,attrs)=>`<rect x="${X(x0)}" y="${Y(y1)}" width="${(x1-x0)*s}" height="${(y1-y0)*s}" ${attrs}/>`;
    let out=`<polygon fill="#eef3f3" points="${pts([b(ix0,iy1),b(ix1,iy1),b(ix1,iy0),b(ix0,iy0)])}"/>`
      +`<polygon fill="#f6f9f9" points="${pts([f(ix0,iy1),b(ix0,iy1),b(ix0,iy0),f(ix0,iy0)])}"/>`
      +`<polygon fill="#e6eded" points="${pts([f(ix1,iy1),b(ix1,iy1),b(ix1,iy0),f(ix1,iy0)])}"/>`
      +`<polygon fill="#e9efef" points="${pts([f(ix0,iy1),f(ix1,iy1),b(ix1,iy1),b(ix0,iy1)])}"/>`
      +`<polygon fill="#dfe7e7" points="${pts([f(ix0,iy0),f(ix1,iy0),b(ix1,iy0),b(ix0,iy0)])}"/>`;
    const fz=fridge.freezer;
    if(fz) out+=R(fz.x0,fz.y0,fz.x1,fz.y1,'fill="rgba(170,200,225,.22)"');
    fridge.dividers.forEach(d=>{
      out+=d.axis==='y'?R(ix0,d.at-T,ix1,d.at+T,'fill="#f4f5f2" stroke="#d5dad8" stroke-width=".8"')
        :R(d.at-T/2,iy0,d.at+T/2,iy1,'fill="#f4f5f2" stroke="#d5dad8" stroke-width=".8"');
    });
    fridge.boards.forEach(bd=>{
      out+=`<polygon fill="rgba(190,226,232,.42)" points="${pts([f(bd.x0,bd.y),f(bd.x1,bd.y),b(bd.x1,bd.y),b(bd.x0,bd.y)])}"/>`
        +`<rect x="${X(bd.x0)}" y="${Y(bd.y)}" width="${(bd.x1-bd.x0)*s}" height="${Math.max(2.5,s*0.35)}" fill="rgba(120,176,186,.85)"/>`;
    });
    // The bottle rack: a waved wire the bottles lie in, no glass under them.
    fridge.racks.forEach(rk=>{
      const n=Math.max(4,Math.round((rk.x1-rk.x0)/4)), step=(rk.x1-rk.x0)/n*s, dip=0.7*s;
      let d=`M${X(rk.x0)} ${Y(rk.y)}`;
      for(let i=0;i<n;i++) d+=` c${step/4} 0 ${step/4} ${dip} ${step/2} ${dip} s${step/4} ${-dip} ${step/2} ${-dip}`;
      out+=`<path class="wv-rack-wire" d="${d}" fill="none" stroke="#8b918d" stroke-width="${Math.max(1.6,s*0.3)}" stroke-linecap="round"/>`;
    });
    /* One row of the plan is one drawer here. fridgePlan draws a lone
       crisper row as two fronts, and its things were packed straight across
       the wall between them. */
    const rowsAt=yy=>[...fridge.slots.values()].filter(q=>q.kind==='drawer'&&q.part==='drawer'&&q.y===yy);
    const fronts=[];
    fridge.drawers.forEach(dr=>{
      const rows=rowsAt(dr.y), n=fridge.drawers.filter(q=>q.y===dr.y).length;
      if(rows.length&&rows.length<n){
        if(!fronts.some(q=>q.y===dr.y)) rows.forEach(q=>fronts.push({ x:q.x, w:q.length+1, y:dr.y, h:dr.h }));
      } else fronts.push(dr);
    });
    fronts.forEach(dr=>{
      const w=dr.w-1;
      out+=R(dr.x-w/2,dr.y+0.3,dr.x+w/2,dr.y+dr.h-0.8,'class="wv-drawer" rx="3" fill="rgba(214,236,240,.34)" stroke="rgba(120,160,170,.8)" stroke-width="1"')
        +R(dr.x-Math.min(3,w*0.2),dr.y+dr.h-2,dr.x+Math.min(3,w*0.2),dr.y+dr.h-1.5,'rx="1.5" fill="#b5b8b2"');
    });
    fridge.freezerBaskets.forEach(bk=>{
      out+=R(bk.x0+0.4,bk.y,bk.x1-0.4,bk.y+bk.h,'class="wv-drawer" rx="3" fill="rgba(206,224,238,.30)" stroke="rgba(130,160,185,.75)" stroke-width="1"');
      for(let k=1;k<bk.splits;k++){
        const x=bk.x0+(bk.x1-bk.x0)*k/bk.splits;
        out+=`<line x1="${X(x)}" y1="${Y(bk.y+bk.h)}" x2="${X(x)}" y2="${Y(bk.y)}" stroke="rgba(130,160,185,.75)"/>`;
      }
    });
    if(fz&&fz.kind==='drawer') out+=R(-Math.min(8,W*0.25),fz.y1-1.4,Math.min(8,W*0.25),fz.y1-0.7,'rx="2" fill="#b5b8b2"');
    shown.forEach(({ d, px0, px1 })=>{
      d.binYs.forEach(y=>{
        const lip=Math.min(2.4,d.binH*0.6);
        out+=R(px0+0.6,y,px1-0.6,y+lip,'class="wv-bin wv-bin-fridge" rx="2"');
      });
    });
    surfaces.forEach(sf=>{
      if(highlight!==sf.key) return;
      out+=R(sf.x0-0.4,sf.y,sf.x1+0.4,sf.y+sf.gap,'class="wv-target" rx="4"');
    });
    dyn.innerHTML=out;
    zoneEls.forEach(({el,sf})=>{
      const inside=sf.kind==='drawer';
      /* A shelf's tag hangs under its edge and a door bin's under the bin,
         as on a pantry shelf. A drawer's would hang into the drawer below,
         and the tag of the shelf over the drawers into them, so those two
         sit at the right instead, where things packed from the left come
         last: a drawer's inside its top, that shelf's just above its edge. */
      const overDrawer=sf.kind==='shelf'&&fridge.drawers.some(dr=>Math.abs(dr.y+dr.h-sf.y)<1.5);
      const right=inside||overDrawer;
      el.style.left=right?'auto':(X(sf.x0)+(sf.kind==='door'?0:4))+'px';
      el.style.right=right?Math.max(0,stage.clientWidth-X(sf.x1)+4)+'px':'auto';
      el.style.top=(inside?Y(sf.y+sf.gap)+3:overDrawer?Y(sf.y)-25
        :Y(sf.y)+(sf.kind==='door'?3:Math.max(2.5,s*0.35)+2))+'px';
      el.style.maxWidth=Math.max(40,sf.length*s-(sf.kind==='door'?0:8))+'px';
    });
  }

  /* A unit drawn from parts (js/wallParts.js): what it is seen into, its
     boards and rods, then each drawer looked into from the front, as a
     fridge's are, in a box of its own. The top of a bank is a top that
     things stand on; a bed's drawers lie side by side under the mattress. */
  function paintParts(){
    const R=(x0,y0,x1,y1,attrs)=>`<rect x="${X(x0)}" y="${Y(y1)}" width="${(x1-x0)*s}" height="${(y1-y0)*s}" ${attrs}/>`;
    const f=(x,y)=>[X(x),Y(y)];
    const bd=parts.body;
    let out='';
    if(parts.ground) out+=`<polygon class="wv-ground" points="${pts([f(bd.x0-3,0),f(bd.x1+3,0),project(bd.x1+3,0,D),project(bd.x0-3,0,D)])}"/>`;
    (parts.open||[]).forEach(o=>{
      const ix0=o.x0+T, ix1=o.x1-T, iy0=o.y0+T, iy1=o.y1-T;
      const b=(x,y)=>project(x,y,o.depth-T);
      out+=`<polygon fill="url(#wv-back)" points="${pts([b(ix0,iy1),b(ix1,iy1),b(ix1,iy0),b(ix0,iy0)])}"/>`
        +`<polygon fill="url(#wv-sideL)" points="${pts([f(ix0,iy1),b(ix0,iy1),b(ix0,iy0),f(ix0,iy0)])}"/>`
        +`<polygon fill="url(#wv-sideR)" points="${pts([f(ix1,iy1),b(ix1,iy1),b(ix1,iy0),f(ix1,iy0)])}"/>`
        +`<polygon fill="#e2d9c7" points="${pts([f(ix0,iy1),f(ix1,iy1),b(ix1,iy1),b(ix0,iy1)])}"/>`
        +`<polygon fill="#d8ceba" points="${pts([f(ix0,iy0),f(ix1,iy0),b(ix1,iy0),b(ix0,iy0)])}"/>`
        +`<polygon fill="url(#wv-shadow)" points="${pts([b(ix0,iy1),b(ix1,iy1),b(ix1,iy1-4),b(ix0,iy1-4)])}"/>`;
    });
    if(parts.mattress) out+=R(bd.x0-1,parts.mattress.y0,bd.x1+1,parts.mattress.y1,`class="wv-mattress" rx="${Math.min(12,s*1.8).toFixed(1)}"`);
    if(parts.look==='chest'){
      for(const x of [bd.x0+W*0.14,bd.x1-W*0.14]) out+=`<circle class="wv-wheel" cx="${X(x)}" cy="${Y(-1.1)}" r="${(1.5*s).toFixed(1)}"/>`;
    }
    if(parts.worktop) out+=R(bd.x0-0.6,H-1.2,bd.x1+0.6,H,'class="wv-worktop" rx="2"');
    (parts.shapes||[]).forEach(q=>{
      out+=R(q.x0,q.y0,q.x1,q.y1,`class="${q.cls}" rx="${q.rx||0}"`);
      if(q.cls==='wv-pegboard') out+=R(q.x0,q.y0,q.x1,q.y1,'fill="url(#wv-peg)"');
    });
    const lip=Math.max(4,T*s);
    (parts.boards||[]).forEach(q=>{
      const b=(x,y)=>project(x,y,q.depth||D-T);
      out+=`<polygon class="${q.cls?q.cls+'-top':''}" ${q.cls?'':'fill="url(#wv-board)"'} points="${pts([f(q.x0,q.y),f(q.x1,q.y),b(q.x1,q.y),b(q.x0,q.y)])}"/>`
        +`<rect class="wv-lip ${q.cls||''}" x="${X(q.x0)}" y="${Y(q.y)}" width="${(q.x1-q.x0)*s}" height="${lip}"/>`
        +`<rect x="${X(q.x0)}" y="${Y(q.y)}" width="${(q.x1-q.x0)*s}" height="1" fill="#fff6e4" opacity=".8"/>`;
    });
    (parts.rods||[]).forEach(q=>{
      out+=R(q.x0,q.y-0.35,q.x1,q.y+0.35,'class="wv-rod" rx="2"');
      [q.x0,q.x1-0.7,...(q.marks||[])].forEach(x=>{ out+=R(x,q.y-0.8,x+0.7,q.y+0.8,'class="wv-rod-end" rx="1"'); });
    });
    parts.fronts.forEach(fr=>{
      const x0=fr.x-fr.w/2, x1=fr.x+fr.w/2, pull=Math.min(2.4,fr.w*0.09);
      if(fr.index==null){
        // A drawer nothing is planned in: shut.
        out+=R(x0,fr.y,x1,fr.y+fr.h,'class="wv-drawer-shut" rx="3"')+R(fr.x-pull,fr.y+fr.h*0.5-0.2,fr.x+pull,fr.y+fr.h*0.5+0.2,'class="wv-pull" rx="1.5"');
        return;
      }
      const sf=surfaceByKey(String(fr.index));
      out+=R(x0,fr.y,x1,fr.y+fr.h,'class="wv-well" rx="3"')
        +R(x0,fr.y,x1,fr.y+fr.h,'class="wv-drawer wv-drawer-box" rx="3"')
        +R(fr.x-pull,fr.y+fr.h-0.95,fr.x+pull,fr.y+fr.h-0.55,'class="wv-pull" rx="1.5"');
      const flag=sf&&sf.row&&(sf.row.eye?'eye':sf.row.safety&&sf.row.safety.flag);
      if(flag&&ACCENT[flag]) out+=`<rect x="${X(x0+0.6)}" y="${Y(fr.y)-2}" width="${(fr.w-1.2)*s}" height="2" fill="${ACCENT[flag]}"/>`;
    });
    surfaces.forEach(sf=>{
      const hl=highlight===sf.key;
      if(sf.kind==='door'&&!sf.part){
        const lipH=Math.min(2.4,sf.gap*0.35);
        out+=`<rect class="wv-bin${hl?' wv-hl':''}" x="${X(sf.x0-0.6)}" y="${Y(sf.y+lipH)}" width="${(sf.x1-sf.x0+1.2)*s}" height="${lipH*s}" rx="2"/>`;
      }
      if(hl) out+=R(sf.x0-0.4,sf.y,sf.x1+0.4,sf.y+sf.gap,'class="wv-target" rx="4"');
    });
    dyn.innerHTML=out;
    zoneEls.forEach(({el,sf})=>{
      if(sf.kind==='door'){
        // Under its bin, ending at the door's free edge.
        el.style.left='auto';
        el.style.right=Math.max(0,stage.clientWidth-X(doorX1)-4)+'px';
        el.style.top=(Y(sf.y)+4)+'px';
        el.style.maxWidth=Math.max(120,X(doorX1)-X(-W/2)-8)+'px';
        return;
      }
      /* A drawer's tag sits inside its top, at the right, where things
         packed from the left come last, and a rod's under the rod there.
         A shelf's, a top's and a floor's hang under the edge. */
      const inside=sf.kind==='drawer', rod=sf.kind==='rod', right=inside||rod||(sf.part==='deck'&&sf.y>T+0.1);
      el.style.left=right?'auto':(X(sf.x0)+4)+'px';
      el.style.right=right?Math.max(0,stage.clientWidth-X(sf.x1)+4)+'px':'auto';
      el.style.top=(inside?Y(sf.y+sf.gap)+2:rod?Y(sf.rodY)+0.5*s+3
        :sf.part==='floor'||sf.part==='deck'?Y(sf.y)+(sf.part==='deck'&&sf.y>T+0.1?lip:Math.max(3,T*s))+2
        :sf.part==='worktop'?Y(sf.y)+Math.max(4,1.5*s)+2:Y(sf.y)+lip+2)+'px';
      el.style.maxWidth=Math.max(40,sf.length*s-8)+'px';
    });
  }

  function paint(){
    if(!dyn) return;
    if(fridge) return paintFridge();
    if(parts) return paintParts();
    const ix0=-W/2+T, ix1=W/2-T, iy0=T, iy1=H-T;
    const b=(x,y)=>project(x,y,D-T);
    const f=(x,y)=>[X(x),Y(y)];
    const post=1.5;
    const P=(x0,x1,back)=>`<polygon class="wv-post${back?' wv-post-back':''}" points="${pts(back?[b(x0,H),b(x1,H),b(x1,0),b(x0,0)]:[f(x0,H),f(x1,H),f(x1,0),f(x0,0)])}"/>`;
    let out=rack
      ?`<polygon class="wv-ground" points="${pts([f(-W/2-3,0),f(W/2+3,0),b(W/2+3,0),b(-W/2-3,0)])}"/>`
        +P(-W/2,-W/2+post,true)+P(W/2-post,W/2,true)
      :`<polygon fill="url(#wv-back)" points="${pts([b(ix0,iy1),b(ix1,iy1),b(ix1,iy0),b(ix0,iy0)])}"/>`
      +`<polygon fill="url(#wv-sideL)" points="${pts([f(ix0,iy1),b(ix0,iy1),b(ix0,iy0),f(ix0,iy0)])}"/>`
      +`<polygon fill="url(#wv-sideR)" points="${pts([f(ix1,iy1),b(ix1,iy1),b(ix1,iy0),f(ix1,iy0)])}"/>`
      +`<polygon fill="#e2d9c7" points="${pts([f(ix0,iy1),f(ix1,iy1),b(ix1,iy1),b(ix0,iy1)])}"/>`
      +`<polygon fill="#d8ceba" points="${pts([f(ix0,iy0),f(ix1,iy0),b(ix1,iy0),b(ix0,iy0)])}"/>`
      +`<polygon fill="url(#wv-aoL)" points="${pts([b(ix0,iy1),b(ix0+2.5,iy1),b(ix0+2.5,iy0),b(ix0,iy0)])}"/>`
      +`<polygon fill="url(#wv-aoR)" points="${pts([b(ix1-2.5,iy1),b(ix1,iy1),b(ix1,iy0),b(ix1-2.5,iy0)])}"/>`
      +`<polygon fill="url(#wv-shadow)" points="${pts([b(ix0,iy1),b(ix1,iy1),b(ix1,iy1-4),b(ix0,iy1-4)])}"/>`;
    surfaces.forEach(sf=>{
      const hl=highlight===sf.key;
      if(sf.kind==='door'){
        const lipH=Math.min(2.4,sf.gap*0.35);
        out+=`<rect class="wv-bin${hl?' wv-hl':''}${sf.flash?' wv-bin-new':''}" x="${X(sf.x0-0.6)}" y="${Y(sf.y+lipH)}" width="${(sf.x1-sf.x0+1.2)*s}" height="${lipH*s}" rx="2"/>`;
        if(hl) out+=`<rect class="wv-target" x="${X(sf.x0-0.6)}" y="${Y(sf.y+sf.gap)}" width="${(sf.x1-sf.x0+1.2)*s}" height="${sf.gap*s}" rx="4"/>`;
        return;
      }
      const y=sf.y;
      if(hl) out+=`<polygon class="wv-target" points="${pts([f(ix0,y+Math.min(sf.gap,H)-T),f(ix1,y+Math.min(sf.gap,H)-T),f(ix1,y),f(ix0,y)])}"/>`;
      if(!sf.board) return;
      // The board's top, going back to the wall, then its front edge.
      out+=(rack?'':`<polygon fill="url(#wv-shadow)" points="${pts([b(ix0,y),b(ix1,y),b(ix1,y-Math.min(3.5,y-iy0)),b(ix0,y-Math.min(3.5,y-iy0))])}"/>`)
        +`<polygon ${rack?'class="wv-deck"':'fill="url(#wv-board)"'} points="${pts([f(ix0,y),f(ix1,y),b(ix1,y),b(ix0,y)])}"/>`
        +`<rect class="wv-lip${rack?' wv-lip-rack':''}" x="${X(ix0)}" y="${Y(y)}" width="${(ix1-ix0)*s}" height="${Math.max(4,T*s)}"/>`
        +`<rect x="${X(ix0)}" y="${Y(y)}" width="${(ix1-ix0)*s}" height="1" fill="#fff6e4" opacity=".8"/>`;
      const flag=sf.row&&(sf.row.eye?'eye':sf.row.safety&&sf.row.safety.flag);
      if(flag&&ACCENT[flag]) out+=`<rect x="${X(ix0)}" y="${Y(y)+Math.max(4,T*s)-2}" width="${(ix1-ix0)*s}" height="2" fill="${ACCENT[flag]}"/>`;
      out+=`<rect x="${X(ix0)}" y="${Y(y)+Math.max(4,T*s)}" width="${(ix1-ix0)*s}" height="${Math.max(3,s*0.5)}" fill="rgba(60,45,20,.10)"/>`;
    });
    if(rack) out+=P(-W/2,-W/2+post,false)+P(W/2-post,W/2,false);
    unders.forEach(u=>{
      if(u.active&&highlight===u.key) out+=`<rect class="wv-target" x="${X(u.x0)}" y="${Y(u.y+u.gap)}" width="${(u.x1-u.x0)*s}" height="${u.gap*s}" rx="3"/>`;
    });
    dyn.innerHTML=out;
    zoneEls.forEach(({el,sf})=>{
      if(sf.kind==='door'){
        // Under its bin, ending at the door's free edge.
        el.style.left='auto';
        el.style.right=Math.max(0,stage.clientWidth-X(doorX1)-4)+'px';
        el.style.top=(Y(sf.y)+4)+'px';
        el.style.maxWidth=Math.max(120,X(doorX1)-X(-W/2)-8)+'px';
      }else{
        el.style.left=(X(-W/2+T)+6)+'px';
        el.style.top=(Y(sf.y)+Math.max(4,T*s)+2)+'px';
        el.style.maxWidth=Math.max(80,(W-2*T)*s-12)+'px';
      }
    });
  }

  /* ---------- items, laid out ---------- */
  const els=new Map();
  const reduce=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  let uidSeq=0;
  function mountEl(item){
    const el=document.createElement('button');
    el.type='button';
    el.className='wv-item'+(item.container?' wv-box':'');
    el.dataset.itemId=item.id;
    if(readOnly) el.tabIndex=-1;
    layer.appendChild(el);
    els.set(item,el);
    item.el=el;
    item.uid=`wv${uidSeq++}`;
  }
  items.forEach(mountEl);

  /* Where each thing on a surface goes: side by side from the left edge,
     touching, in slot order. Equal cells used to space them out, which left
     air between things on a shelf someone is trying to fill. `ghost` holds
     a place open for the thing being carried. More than the surface is wide
     and they overlap evenly, and the zone's tag says the shelf is full. */
  /* A shelf's things in slot order, each in its row. A row fills from the
     left on its own. A bin is deeper than a row (BIN_D), so it takes the
     rows it covers together: it starts clear of each, and each starts again
     past it. */
  const spanOf=(item,sf)=>item.container?Math.min(sf.lanes,Math.ceil(BIN_D/(sf.depth/sf.lanes))):1;
  const laneOf=(item,sf)=>clamp(item.lane|0,0,sf.lanes-spanOf(item,sf));
  const sameRow=(a,b)=>a.lane<b.lane+b.span&&b.lane<a.lane+a.span;
  function pack(sf, ghost=null, except=dragging){
    const here=items.filter(i=>i.sk===sf.key&&i!==except).sort((a,b)=>a.slot-b.slot);
    here.forEach((i,k)=>{ i.slot=k; i.shelfIndex=sf.index; });
    const hold=ghost&&ghost.key===sf.key?ghost:null;
    const seq=here.map(i=>({ item:i, w:Math.max(i.wFix,...above(i).filter(a=>a!==except).map(a=>a.wFix)), lane:laneOf(i,sf), span:spanOf(i,sf), x:0 }));
    if(hold){
      const span=clamp(hold.span|0,1,sf.lanes);
      seq.splice(clamp(hold.slot,0,seq.length),0,{ item:null, w:hold.w||4, lane:clamp(hold.lane|0,0,sf.lanes-span), span, x:0 });
    }
    const cur=Array(sf.lanes).fill(0);
    let end=0, last=0;
    seq.forEach(e=>{
      const rows=cur.slice(e.lane,e.lane+e.span);
      e.x=Math.max(...rows);
      cur.fill(e.x+e.w+PACK_GAP, e.lane, e.lane+e.span);
      if(e.x+e.w>=end){ end=e.x+e.w; last=e.w; }
    });
    const squeeze=end>sf.length&&seq.length>1&&end>last?Math.max(0.15,(sf.length-last)/(end-last)):1;
    seq.forEach(e=>{ e.x=sf.x0+e.x*squeeze; });
    return { seq, hold, by:!hold&&end>sf.length+0.05?end-sf.length:0 };
  }
  /* Where along a row the hand is: before every neighbour in the same rows
     whose middle is right of it, as a place in the shelf's one order. */
  function slotAt(sf, xIn, lane, item){
    const { seq }=pack(sf, null, item);
    const span=spanOf(item,sf), me={ lane:clamp(lane,0,sf.lanes-span), span };
    const before=seq.find(e=>sameRow(e,me)&&xIn<e.x+e.w/2);
    return before?seq.indexOf(before):seq.length;
  }
  /* The row with room for one more thing this wide, the front one first;
     with none, the row with the most room left. For a thing added while
     the shelf is open from above, where every row is in sight. */
  function freeLane(sf, item){
    const span=spanOf(item,sf);
    const { seq }=pack(sf, null, item);
    let best=0, least=Infinity;
    for(let lane=0;lane<=sf.lanes-span;lane++){
      const end=Math.max(sf.x0,...seq.filter(e=>sameRow(e,{ lane, span })).map(e=>e.x+e.w+PACK_GAP));
      if(end+item.wFix<=sf.x1+0.05) return lane;
      if(end<least){ least=end; best=lane; }
    }
    return best;
  }
  /* Each row fills from the left, so from the front a thing could stand
     wholly behind another, out of sight and out of reach of a press. Then
     what is behind stands as far to the right as the shelf has room, and
     shows past the end of the front row. Only in this view: from above
     nothing is hidden, and there each is where it was put. */
  function showBehind(sf, seq){
    const aside=[0,0,0], all=seq.filter(e=>e.item), most=Math.max(0,...all.map(e=>e.lane));
    if(!most||all.some(e=>e.span>1)) return aside;
    const tall=e=>itemBox(e.item, sf).hIn, from=e=>e.x+aside[e.lane];
    for(let lane=1;lane<=most;lane++){
      const back=all.filter(e=>e.lane===lane), before=all.filter(e=>e.lane<lane);
      if(!back.length) continue;
      const hidden=back.some(e=>before.reduce((sum,f)=>sum+(tall(f)>=tall(e)*0.9?Math.max(0,Math.min(e.x+e.w,from(f)+f.w)-Math.max(e.x,from(f))):0),0)>e.w*0.8);
      // A middle row goes half as far, so it does not cover the one behind it.
      if(hidden) aside[lane]=Math.max(0,sf.x1-Math.max(...back.map(e=>e.x+e.w)))*lane/most;
    }
    return aside;
  }
  function layoutSurface(sf, ghost=null){
    const { seq, hold, by }=pack(sf, ghost);
    const aside=showBehind(sf, seq);
    seq.forEach(e=>{ if(e.item) placeItem(e.item, sf, e.x+e.w/2+(aside[e.lane]||0)); });
    if(!hold) markFull(sf, by>0, seq.filter(e=>e.item&&e.lane>0).length);
  }
  /* The shelf's tag also says when it is over full, and how many things
     stand behind the front row, where the front view cannot show them. */
  function markFull(sf, over, behind=0){
    const note=(behind?` · ${behind} behind`:'')+(over?' · full':'');
    if(sf.note===note) return;
    sf.note=note;
    sf.full=over;
    const z=zoneEls.find(q=>q.sf===sf);
    if(!z) return;
    z.el.classList.toggle('wv-zone-full', over);
    z.el.textContent=z.text+note;
  }
  function itemBox(item, sf){
    const h=standH(item,sf);
    const tall=h+item.lift>roomOf(sf)+0.05;
    return { wIn:item.wFix, hIn:h+item.lift, lift:item.lift, tall };
  }
  function placeItem(item, sf, cx, box=null, inside=null, on=null){
    const el=item.el;
    const under=!!box&&!inside&&!on;
    const { wIn, hIn, lift, tall }=box||itemBox(item, sf);
    item.wIn=wIn;
    item.cell={ cx, w:wIn, lift, sf };
    /* A drawer is looked into through its clear front, so what is in it
       stands on the front plane with no top or side showing. Set back like
       a shelf's things, it rose out over the drawer's rim. */
    const ln=inside?laneOf(inside, sf):on?laneOf(footOf(on), sf):box?0:laneOf(item, sf);
    const up=on?upOf(item, sf):0;
    const z=ITEM_Z+ln*(sf.depth/sf.lanes);
    /* On a shelf above the eye a thing further back would be drawn below
       the shelf's edge, where the board hides it: it stays on the edge. */
    const hung=sf.kind==='rod'&&!inside&&!under;
    const [, by]=hung?[0,Y(sf.rodY+0.45-hIn)]:sf.kind==='door'?[0,Y(sf.y+(sf.lip||Math.min(2.4,sf.gap*0.35))*0.4)]
      :sf.kind==='drawer'?[0,Y(sf.y+ln*0.7)]:[0,Math.min(project(cx, sf.y, z)[1], project(cx, sf.y, ITEM_Z)[1])];
    const wPx=Math.round(wIn*s), hPx=Math.round(hIn*s);
    const held=item.container?insideOf(item).length:0;
    item.hung=hung;
    item.lies=!inside&&!under&&!on&&liesOn(item, sf);
    const sig=item.container?`${wPx}x${hPx}:bin:${item.name}:${held}`:`${wPx}x${hPx}:${item.organizer&&item.organizer.type}:${hung?'hung':''}${item.lies?'lies':''}`;
    if(el.dataset.sig!==sig){
      el.innerHTML=item.container?binSvg(item, wPx, hPx, held):itemSvg(item, wPx, hPx, Math.round(lift*s), item.uid);
      el.dataset.sig=sig;
    }
    el.style.width=wPx+'px';
    el.style.height=hPx+'px';
    el.style.left=Math.round(X(cx)-wPx/2)+'px';
    el.style.top=Math.round(by-up*s-hPx)+'px';
    // A bin's clear front is drawn over what stands in it; a row is drawn
    // over the rows behind it.
    el.style.zIndex=String((under?4:sf.kind==='door'?3:2)+(item.container||on?1:0)+(2-ln)*4);
    el.classList.toggle('wv-behind', ln>0);
    el.classList.toggle('wv-tall', !!tall);
    el.classList.toggle('wv-inside', !!inside);
    if(inside) el.tabIndex=-1; else if(!readOnly) el.removeAttribute('tabindex');
    item.base=sf.kind==='door'||sf.kind==='drawer'||hung||inside||item.container?null:{ cx, y:sf.y+up, h:hIn, z };
    paintDepth(item);
    const where=sf.row&&(sf.row.lv||sf.row.level)||'';
    const count=items.filter(i=>i.sk===item.sk).length;
    el.setAttribute('aria-label', under?`${item.name}, ${where}, under the riser`:`${item.name}, ${where}, ${item.slot+1} of ${count}`
      +(item.organizer?`, in a ${String(item.organizer.type).replace('-',' ')}`:'')+(tall?', too tall for this spot':''));
    if(on) el.setAttribute('aria-label', `${item.name}, ${where}, on top of ${on.name}${tall?', too tall for this spot':''}`);
    if(inside) el.setAttribute('aria-label', `${item.name}, in ${inside.name}, ${where}`);
    else if(item.container) el.setAttribute('aria-label', `${item.name}, a bin holding ${held} thing${held===1?'':'s'}, ${where}, ${item.slot+1} of ${count}`);
  }
  /* What is in a bin: side by side on the bin's floor, behind its clear
     front, closing up when there is more than fits in one row. A thing
     taller than the bin stands up out of it. */
  function layoutInside(b){
    const inside=insideOf(b), c=b.cell;
    inside.forEach((i,k)=>{ i.slot=k; i.shelfIndex=b.shelfIndex; i.el.classList.toggle('wv-carried', b===dragging); });
    if(!c||!inside.length||b===dragging) return;
    /* Each keeps the size it has on a shelf. More than one row holds, and
       they stand closer, every other one a little higher: the row behind. */
    const room=Math.max(2,c.w-1.6);
    const total=inside.reduce((a,i)=>a+i.wFix,0), k=total>room;
    const first=inside[0].wFix/2, last=inside[inside.length-1].wFix/2;
    const share=k&&inside.length>1?Math.max(0,room-first-last)/Math.max(0.01,total-first-last):1;
    let x=0;
    inside.forEach((i,n)=>{
      const mid=k?(inside.length>1?c.cx-room/2+first+(x+i.wFix/2-first)*share:c.cx):c.cx-total/2+x+i.wFix/2;
      placeItem(i, c.sf, mid, { wIn:i.wFix, hIn:Math.max(1.2,standH(i,c.sf)), lift:0, tall:false }, b);
      if(k&&n%2){ i.el.style.top=`${parseFloat(i.el.style.top)-Math.round(1.4*s)}px`; i.el.style.zIndex=String(Number(i.el.style.zIndex)-1); }
      x+=i.wFix;
    });
  }
  /* What stands under a shelf riser: in the riser's own cell, below its
     top, and it goes where the riser goes. */
  function layoutUnder(u, ghost=null){
    const host=u.host, c=host.cell;
    // On another wall of a room: kept as it is, not drawn.
    if(roomWalls&&offOf(host)){ u.active=false; return; }
    u.active=!!(c&&c.sf.kind==='shelf'&&host!==dragging&&host.organizer);
    const occ=items.find(i=>i.sk===u.key&&i!==dragging);
    if(!u.active){
      if(occ&&host!==dragging){ occ.sk=host.sk; occ.slot=host.slot+0.5; layoutSurface(c?c.sf:surfaceOf(host.shelfIndex)); }
      return;
    }
    u.index=host.shelfIndex;
    u.x0=c.cx-c.w/2; u.x1=c.cx+c.w/2; u.y=c.sf.y; u.gap=c.lift;
    // Where it stood before a drag began: the drop test aims at this, so the
    // riser does not slide away from the hand as the shelf makes room.
    if(!ghost||u.bx0==null){ u.bx0=u.x0; u.bx1=u.x1; }
    if(!occ) return;
    occ.shelfIndex=host.shelfIndex; occ.slot=host.slot;
    const wIn=Math.min(occ.wFix,Math.max(2,c.w*0.76)), hIn=Math.max(1.4,Math.min(occ.hFix, c.lift-0.7));
    placeItem(occ, c.sf, c.cx, { wIn, hIn, lift:0, tall:occ.hFix>c.lift-0.7+0.05 });
  }
  /* What is on a thing, up to the top of the stack. In the hand it is
     carried by onMove, so here it is left where that put it. */
  function layoutStack(foot){
    const c=foot.cell;
    above(foot).forEach(i=>{
      const on=baseThing(i.sk);
      i.shelfIndex=foot.shelfIndex; i.slot=foot.slot;
      if(!c||foot===dragging||i===dragging||(dragging&&below(i).includes(dragging))) return;
      const h=standH(i,c.sf);
      placeItem(i, c.sf, c.cx, { wIn:i.wFix, hIn:h, lift:0, tall:upOf(i,c.sf)+h>roomOf(c.sf)+0.05 }, null, on);
    });
  }
  /* A stack stands on a shelf. Where what is below has gone into a bin, under
     a riser or onto a rod, or is no longer here, the rest comes down beside. */
  function settleStacks(){
    items.forEach(i=>{
      if(!i.sk||!i.sk.startsWith('s:')||i===dragging) return;
      const on=baseThing(i.sk), foot=on&&footOf(i);
      if(foot&&(foot===dragging||stackable(surfaceByKey(foot.sk)))) return;
      const sf=(foot&&baseOf(foot))||surfaceOf(i.shelfIndex);
      const to=sf&&allowed(i,sf)?sf:surfaces.find(q=>q.kind!=='rod'&&allowed(i,q))||sf;
      if(!to) return;
      i.sk=to.key; i.shelfIndex=to.index; i.slot=to===sf&&foot?foot.slot+0.5:1e3; i.lane=0;
    });
  }
  const feet=()=>items.filter(i=>!(i.sk||'').startsWith('s:')&&riderOf(i));

  function relayout(ghost=null){
    settleStacks();
    bins.forEach(nameBin);
    surfaces.forEach(sf=>layoutSurface(sf, ghost));
    unders.forEach(u=>layoutUnder(u, ghost));
    bins.forEach(layoutInside);
    feet().forEach(layoutStack);
    if(roomWalls){
      items.forEach(i=>{ if(i.el) i.el.hidden=offOf(i); });
      paintTabs();
    }
    if(top&&!ghost) topLayout();
  }

  /* How many things each wall holds, on its tab. A thing in a bin or under
     a riser counts with what holds it. */
  function wallOfItem(i){ const sf=baseOf(i); return sf?sf.wall||'':''; }
  function paintTabs(){
    if(!tabsEl) return;
    roomWalls.forEach(w=>{
      const n=items.filter(i=>!boxOf(i.sk)&&wallOfItem(i)===w.id).length;
      const el=tabsEl.querySelector(`[data-wall="${w.id}"]`);
      if(!el) return;
      el.querySelector('.wv-wall-n').textContent=String(n);
      el.setAttribute('aria-label', `${w.label}, ${n} thing${n===1?'':'s'}${w.id===parts.wall?', showing':''}`);
    });
  }
  /* Where a thing sent to another wall goes: a place there that takes it,
     the same kind of place as the one it is on when there is one, with the
     most room left. */
  function wallSpot(item, id){
    const from=baseOf(item);
    const room=sf=>sf.length-items.filter(i=>i!==item&&i.sk===sf.key).reduce((a,i)=>a+i.wFix+PACK_GAP,0);
    let best=null, score=-Infinity;
    allSurfaces.forEach(sf=>{
      if(sf.wall!==id||sf.rack!=null||!allowed(item, sf)) return;
      const v=(from&&sf.kind===from.kind?1000:0)+(from&&sf.part===from.part?100:0)+room(sf);
      if(v>score){ score=v; best=sf; }
    });
    return best;
  }
  function toWall(item, id){
    const w=roomWalls&&roomWalls.find(q=>q.id===id);
    if(!item||!w) return null;
    const sf=wallSpot(item, id);
    if(!sf) return null;
    if(selected===item) select(null,false);
    const from=places();
    commit(item, sf.key, items.filter(i=>i!==item&&i.sk===sf.key).length, 0);
    paint();
    settleDrop(item, from, sf, ()=>{
      if(handlers.onDrop) handlers.onDrop(item, sf);
      if(handlers.announce) handlers.announce(`${item.name} moved to the ${w.label.toLowerCase()}, ${(sf.row&&(sf.row.lv||sf.row.level))||'a shelf'}.`);
    });
    return sf;
  }
  function tabAt(clientX, clientY){
    if(!tabsEl) return null;
    for(const el of tabsEl.querySelectorAll('[data-wall]')){
      const q=el.getBoundingClientRect();
      if(clientX>=q.left-4&&clientX<=q.right+4&&clientY>=q.top-6&&clientY<=q.bottom+6) return el.dataset.wall===parts.wall?null:el;
    }
    return null;
  }
  if(tabsEl) tabsEl.addEventListener('click',e=>{
    const t=e.target.closest('[data-wall]');
    if(!t||t.dataset.wall===parts.wall) return;
    if(handlers.onWall) handlers.onWall(t.dataset.wall);
  });

  /* Each item's top and the side that faces the eye, so it reads as a solid
     thing on the shelf rather than a cut-out. Cans and bottles are round and
     keep their own shading. Repainted as the eye moves. */
  const ROUND=new Set(['can','bottle','produce']);
  function paintDepth(item){
    const el=item.el, g=el&&el.querySelector('.wv-depth');
    if(!g) return;
    if(!item.units||!item.base){ g.innerHTML=''; g.dataset.k=''; return; }
    const { cx, y, h, z }=item.base;
    const q=v=>Math.round(v*2)/2;
    const off=yy=>{ const [x0,y0]=project(cx, yy, z), [x1,y1]=project(cx, yy, z+ITEM_D); return [q(x1-x0), q(y1-y0)]; };
    const [dx,dy]=off(y+h), [, dyB]=off(y);
    const key=`${dx},${dy},${dyB}`;
    if(g.dataset.k===key) return;
    g.dataset.k=key;
    if(ROUND.has(item.kind)){ g.innerHTML=''; return; }
    const top=shade(item.color,1.16), side=shade(item.color,0.66);
    g.innerHTML=item.units.map(u=>{
      const a=u.x, b=u.x+u.w, t=u.top, bt=u.top+u.h;
      const sx=dx>0?b:a;
      return (dy<0?`<polygon fill="${top}" points="${a},${t} ${b},${t} ${b+dx},${t+dy} ${a+dx},${t+dy}"/>`:'')
        +(Math.abs(dx)>0.4?`<polygon fill="${side}" points="${sx},${t} ${sx+dx},${t+dy} ${sx+dx},${bt+dyB} ${sx},${bt}"/>`:'');
    }).join('');
  }
  function paintAllDepth(){ items.forEach(paintDepth); }

  function setSize(){
    measure();
    drawFrame();
    paint();
    relayout();
    topSize();
  }

  /* ---------- the eye follows the pointer ---------- */
  let raf=0;
  function tick(){
    raf=0;
    const dx=aim.x-eye.x, dy=aim.y-eye.y;
    eye.x+=dx*0.16; eye.y+=dy*0.16;
    paint();
    paintAllDepth();
    if(Math.abs(dx)>0.02||Math.abs(dy)>0.02) raf=requestAnimationFrame(tick);
  }
  function lookAt(clientX, clientY){
    if(reduce) return;
    const r=stage.getBoundingClientRect();
    const u=clamp((clientX-r.left)/r.width-0.5,-0.5,0.5), v=clamp((clientY-r.top)/r.height-0.5,-0.5,0.5);
    aim.x=u*W*1.25;
    aim.y=H*(0.58-v*0.5);
    if(!raf) raf=requestAnimationFrame(tick);
  }
  function lookHome(){ aim.x=0; aim.y=H*0.58; if(!reduce&&!raf) raf=requestAnimationFrame(tick); }
  const onHover=e=>{ if(e.pointerType==='mouse'&&!dragging) lookAt(e.clientX,e.clientY); };
  stage.addEventListener('pointermove', onHover);
  stage.addEventListener('pointerleave', ()=>{ if(!dragging) lookHome(); });

  /* ---------- dragging ---------- */
  let dragging=null, press=null, target=null, lastX=0, tilt=0;
  const handlers={ onDrop:null, canDrop:null, onSelect:null, onSurfaceTap:null, announce:null, onOver:null, onTop:null };
  let selected=null;
  const allowed=(item,sf)=>holdsIt(sf,item)&&(!handlers.canDrop||handlers.canDrop(item, sf));

  function surfaceAt(clientX, clientY, item){
    const r=stage.getBoundingClientRect();
    const xIn=minX+(clientX-r.left-ox)/s, yIn=maxY-(clientY-r.top-oy)/s;
    // Under a shelf riser, when the spot is free.
    if(!item.riserKind) for(const u of unders){
      if(!u.active||u.host===item) continue;
      if(xIn<u.bx0-0.5||xIn>u.bx1+0.5||yIn<u.y-0.5||yIn>u.y+u.gap) continue;
      const base=surfaceOf(u.index);
      if(base&&!allowed(item, base)) break;
      if(!items.some(i=>i!==item&&i.sk===u.key)) return { index:u.index, key:u.key, slot:0, sf:base, under:u };
    }
    // Into a bin, over where it stood when the drag began. A full one asks.
    if(goesInBin(item)) for(const b of bins){
      if(b.el.hidden) continue;
      const q=b.box0||b.el.getBoundingClientRect();
      if(clientX<q.left||clientX>q.right||clientY<q.top-8||clientY>q.bottom) continue;
      const base=surfaceByKey(b.sk);
      if(base&&!allowed(item, base)) break;
      return { index:b.shelfIndex, key:`in:${b.id}`, slot:insideOf(b).filter(i=>i!==item).length, sf:base, into:b };
    }
    /* On top of a thing, when it is held over the middle of it with its foot
       about at the other's top. Anywhere else on the shelf it goes beside. */
    if(press&&!item.container&&!item.organizer){
      const foot=clientY-press.dy+item.el.offsetHeight, mid=clientX-press.dx+item.el.offsetWidth/2;
      const host=items.find(i=>{
        const q=i.top0;
        return q&&i!==item&&!i.el.hidden&&Math.abs(mid-(q.left+q.right)/2)<=Math.max(10,q.width*0.36)
          &&foot>=q.top-Math.max(22,q.height*0.5)&&foot<=q.top+Math.max(12,q.height*0.45)&&canStack(item,i);
      });
      if(host){ const base=baseOf(host); return { index:host.shelfIndex, key:`s:${host.id}`, slot:host.slot, sf:base, onto:host }; }
    }
    let bestSf=null, bestD=Infinity;
    surfaces.forEach(sf=>{
      if(!allowed(item, sf)) return;
      const top=sf.y+(sf.kind==='door'?sf.gap:Math.min(sf.gap,topY-sf.y));
      const dy=yIn<sf.y?sf.y-yIn:yIn>top?yIn-top:0;
      const dx=xIn<sf.x0?sf.x0-xIn:xIn>sf.x1?xIn-sf.x1:0;
      const d=dx*1.4+dy;
      if(d<bestD){ bestD=d; bestSf=sf; }
    });
    if(!bestSf) return null;
    // Dropped from the front, a thing stands in the front row, where it can
    // be seen. The rows behind are filled from above (the top view).
    return { index:bestSf.index, key:bestSf.key, slot:slotAt(bestSf, xIn, 0, item), lane:0, sf:bestSf };
  }

  function select(item, announce=true){
    const mark=(i,on)=>{ i.el.classList.toggle('wv-selected',on); const t=tEls.get(i); if(t) t.classList.toggle('wv-selected',on); };
    if(selected&&selected!==item) mark(selected,false);
    selected=item;
    if(item) mark(item,true);
    if(handlers.onSelect) handlers.onSelect(item, item?whereOf(item):'');
    if(item&&announce&&handlers.announce) handlers.announce(`${item.name}, on ${whereOf(item)}. The arrows move it.`);
  }
  const whereOf=item=>{
    const sf=surfaceOf(item.shelfIndex);
    const name=sf&&sf.row&&(sf.row.lv||sf.row.level)||'this level';
    const b=boxOf(item.sk);
    if(b) return `${name}, in ${b.name}`;
    const on=baseThing(item.sk);
    if(on) return `${name}, on top of ${on.name}`;
    return item.sk&&item.sk.startsWith('u:')?`${name}, under the riser`:/:r\d+$/.test(item.sk||'')?`${name}, added rack`:name;
  };

  function commit(item, key, slot, lane=0){
    if(key!==item.sk||!lane) item.tight=false;
    const into=boxOf(key);
    if(into){
      item.sk=key; item.shelfIndex=into.shelfIndex; item.slot=slot; item.lane=0;
      relayout();
      return;
    }
    const on=baseThing(key);
    if(on){
      item.sk=key; item.shelfIndex=on.shelfIndex; item.slot=on.slot; item.lane=0;
      relayout();
      return;
    }
    const sf=surfaceByKey(key), u=sf?null:underOf(key);
    if(!sf&&!u) return;
    const others=items.filter(i=>i!==item&&i.sk===key).sort((a,b)=>a.slot-b.slot);
    others.forEach((m,k)=>{ m.slot=k>=slot?k+1:k; });
    item.sk=key; item.shelfIndex=sf?sf.index:u.index; item.slot=slot;
    item.lane=sf?clamp(lane|0,0,sf.lanes-spanOf(item,sf)):0;
    relayout();
  }

  /* Between choosing a product to add and tapping where it goes, a press
     anywhere on a level names that level (the inventory, viewer3d.js). */
  let picking=null, skipClick=false;
  function surfaceUnder(clientX, clientY){
    const r=stage.getBoundingClientRect();
    const xIn=minX+(clientX-r.left-ox)/s, yIn=maxY-(clientY-r.top-oy)/s;
    return surfaces.find(sf=>xIn>=sf.x0-1.5&&xIn<=sf.x1+1.5&&yIn>=sf.y-1.5&&yIn<=sf.y+(sf.kind==='door'?sf.gap:Math.min(sf.gap,topY-sf.y)))||null;
  }
  function onDown(e){
    // A press whose click went to the question over the drawing is long done.
    skipClick=false;
    if(picking){
      const sf=surfaceUnder(e.clientX, e.clientY);
      if(sf){ e.preventDefault(); skipClick=true; const fn=picking; picking=null; host.classList.remove('wv-picking'); if(fn(sf)===false){ picking=fn; host.classList.add('wv-picking'); } }
      return;
    }
    const el=e.target.closest('.wv-item');
    if(!el||readOnly||e.button>0) return;
    const item=items.find(i=>i.el===el);
    if(!item) return;
    press={ item, x:e.clientX, y:e.clientY, id:e.pointerId, dx:e.clientX-el.getBoundingClientRect().left, dy:e.clientY-el.getBoundingClientRect().top };
    el.setPointerCapture&&el.setPointerCapture(e.pointerId);
  }
  function onMove(e){
    if(!press||e.pointerId!==press.id) return;
    const item=press.item;
    if(!dragging){
      if(Math.hypot(e.clientX-press.x,e.clientY-press.y)<LIFT_PX) return;
      dragging=item;
      press.from={ key:item.sk, slot:item.slot, lane:item.lane|0, all:places() };
      const box0=item.el.getBoundingClientRect();
      item.el.classList.add('wv-lifted');
      host.classList.add('wv-dragging');
      lastX=e.clientX;
      bins.forEach(b=>{ b.box0=b===item?null:b.el.getBoundingClientRect(); });
      items.forEach(i=>{ i.top0=i===item||i.container||i.organizer?null:i.el.getBoundingClientRect(); });
      // What is on it comes along, each as far from it as it stood.
      const own=box0;
      press.riders=above(item).map(i=>{ const q=i.el.getBoundingClientRect(); i.el.classList.add('wv-ride'); return { i, dx:q.left-own.left, dy:q.top-own.top }; });
      if(selected&&selected!==item) select(null,false);
    }
    e.preventDefault();
    const r=stage.getBoundingClientRect();
    item.el.style.left=(e.clientX-r.left-press.dx)+'px';
    item.el.style.top=(e.clientY-r.top-press.dy)+'px';
    press.riders.forEach(q=>{ q.i.el.style.left=(e.clientX-r.left-press.dx+q.dx)+'px'; q.i.el.style.top=(e.clientY-r.top-press.dy+q.dy)+'px'; });
    // It leans into the drag and settles when the hand stops.
    tilt=clamp(tilt*0.6+(e.clientX-lastX)*0.9,-14,14);
    lastX=e.clientX;
    if(!reduce) item.el.style.transform=`translateZ(0) scale(1.08) rotate(${(tilt*0.5).toFixed(1)}deg) perspective(400px) rotateY(${(-tilt).toFixed(1)}deg)`;
    lookAt(e.clientX, e.clientY);
    const tab=tabAt(e.clientX, e.clientY);
    if(tabsEl) tabsEl.querySelectorAll('[data-wall]').forEach(el=>el.classList.toggle('wv-wall-drop', el===tab));
    if(tab){
      if(!target||target.tab!==tab.dataset.wall){
        target={ tab:tab.dataset.wall, key:'', slot:0 };
        highlight=null; paint();
        relayout({ key:press.from.key, slot:press.from.slot, lane:press.from.lane, w:item.wFix, span:1 });
      }
      return;
    }
    const next=surfaceAt(e.clientX, e.clientY, item);
    if(next&&(!target||target.tab||next.key!==target.key||next.slot!==target.slot||next.lane!==target.lane)){
      target=next;
      highlight=next.key;
      paint();
      // Going under a riser, the shelf keeps the gap the item left, so nothing shifts.
      bins.forEach(b=>b.el.classList.toggle('wv-into', next.into===b));
      items.forEach(i=>i.el.classList.toggle('wv-onto', next.onto===i));
      const span=next.sf?spanOf(item,next.sf):1;
      relayout(next.under||next.into||next.onto?{ key:press.from.key, slot:press.from.slot, lane:press.from.lane, w:item.wFix, span }
        :{ key:next.key, slot:next.slot, lane:next.lane|0, w:item.wFix, span });
    }
  }
  function endDrag(){
    bins.forEach(b=>{ b.box0=null; b.el.classList.remove('wv-into'); });
    items.forEach(i=>{ i.top0=null; i.el.classList.remove('wv-onto','wv-ride'); });
  }
  function onUp(e){
    if(!press||e.pointerId!==press.id) return;
    const item=press.item;
    const was=dragging;
    const press0=press.from||null;
    press=null;
    if(!was){ select(selected===item?null:item); return; }
    dragging=null;
    item.el.classList.remove('wv-lifted');
    host.classList.remove('wv-dragging');
    item.el.style.transform='';
    highlight=null;
    endDrag();
    const to=target; target=null;
    if(tabsEl) tabsEl.querySelectorAll('.wv-wall-drop').forEach(el=>el.classList.remove('wv-wall-drop'));
    if(to&&to.tab){
      lookHome();
      if(!toWall(item, to.tab)){
        if(press0) commit(item, press0.key, press0.slot, press0.lane); else relayout();
        paint();
        if(handlers.onWallRefused) handlers.onWallRefused(item, roomWalls.find(w=>w.id===to.tab));
      }
      return;
    }
    if(to) commit(item, to.key, to.slot, to.lane|0); else relayout();
    paint();
    lookHome();
    if(!reduce){ item.el.classList.remove('wv-settle'); void item.el.offsetWidth; item.el.classList.add('wv-settle'); }
    const done=()=>{
      if(to&&handlers.onDrop) handlers.onDrop(item, to.sf);
      if(handlers.announce) handlers.announce(to&&to.onto?`${item.name} is on top of ${to.onto.name}.`:`${item.name} on ${whereOf(item)}, position ${item.slot+1}.`);
    };
    if(to) settleDrop(item, press0.all, to.sf, done); else done();
  }
  function onCancel(e){
    if(!press||e.pointerId!==press.id) return;
    const item=press.item;
    const from=press.from;
    press=null;
    if(!dragging) return;
    dragging=null; target=null; highlight=null;
    endDrag();
    item.el.classList.remove('wv-lifted'); host.classList.remove('wv-dragging');
    item.el.style.transform='';
    if(from) commit(item, from.key, from.slot, from.lane); else relayout();
    paint();
  }
  /* A tap on a shelf, not on an item: the viewer opens that shelf's bar. */
  function onStageClick(e){
    // A placement can open a dialog on pointerdown, taking its click away
    // from the stage. A later keyboard or assistive click has no tap count.
    if(skipClick){
      skipClick=false;
      if(e.detail>0) return;
    }
    const tag=e.target.closest('.wv-zone');
    if(tag&&!picking){ topOpen(surfaceByKey(tag.dataset.key)); return; }
    if(e.target.closest('.wv-item')||picking) return;
    if(selected) select(null,false);
    if(!handlers.onSurfaceTap||readOnly||fridge||parts) return;
    const r=stage.getBoundingClientRect();
    const yIn=maxY-(e.clientY-r.top-oy)/s, xIn=minX+(e.clientX-r.left-ox)/s;
    const sf=surfaces.find(x=>x.kind==='shelf'&&xIn>=x.x0-1&&xIn<=x.x1+1&&yIn>=x.y-1.2&&yIn<=x.y+1.6);
    handlers.onSurfaceTap(sf||null);
  }
  function onKey(e){
    const el=e.target.closest&&e.target.closest('.wv-item');
    if(!el||readOnly) return;
    const item=items.find(i=>i.el===el);
    const steps={ ArrowUp:[-1,0], ArrowDown:[1,0], ArrowLeft:[0,-1], ArrowRight:[0,1] };
    if(e.key==='Escape'){ select(null,false); return; }
    if(steps[e.key]){
      e.preventDefault();
      if(selected!==item) select(item,false);
      moveSelected(...steps[e.key]);
    }
  }
  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerup', onUp);
  stage.addEventListener('pointercancel', onCancel);
  stage.addEventListener('click', onStageClick);
  stage.addEventListener('keydown', onKey);

  function moveSelected(dShelf, dSlot){
    const item=selected;
    if(!item) return;
    const say=t=>{ if(handlers.announce) handlers.announce(t); };
    const settle=()=>{
      const el=top&&tEls.get(item)||item.el;
      if(!reduce){ el.classList.remove('wv-settle'); void el.offsetWidth; el.classList.add('wv-settle'); }
      if(handlers.onSelect) handlers.onSelect(item, whereOf(item));
      el.focus({ preventScroll:true });
    };
    const order=surfaces;
    const on=baseThing(item.sk), foot=on?footOf(item):null;
    const here=surfaceByKey(item.sk)||(on&&baseOf(item))||surfaceOf(item.shelfIndex);
    /* Seen from above, up is toward the back of the shelf and down toward
       its front: a row, not another shelf. */
    if(top&&dShelf){
      const sf=surfaceByKey(item.sk)||(on?here:null);
      const mine=sf&&!on&&pack(sf).seq.find(e=>e.item===item);
      if(!mine){ say(`${item.name} stays where it is.`); return; }
      const lane=clamp(mine.lane-dShelf,0,sf.lanes-mine.span);
      const from=places();
      if(lane===mine.lane){ say(`${item.name} is already at the ${dShelf<0?'back':'front'} of ${whereOf(item)}.`); return; }
      commit(item, sf.key, slotAt(sf, mine.x+mine.w/2, lane, item), lane);
      settle();
      settleDrop(item, from, sf, ()=>{
        if(handlers.onDrop) handlers.onDrop(item, sf);
        say(`${item.name} moved toward the ${dShelf<0?'back':'front'} of ${whereOf(item)}.`);
      });
      return;
    }
    let to=here;
    if(dShelf){
      let k=order.indexOf(here)+dShelf;
      while(order[k]&&!allowed(item, order[k])) k+=dShelf;
      to=order[k];
      if(!to){ say(`Nothing ${dShelf<0?'above':'below'} ${whereOf(item)}.`); return; }
    }
    const others=items.filter(i=>i!==item&&i.sk===to.key);
    let slot=dShelf?others.length:clamp(item.slot+dSlot,0,others.length), lane=0;
    /* Along the shelf, past the next thing in its own row (a bin counts in
       every row), so a step is always a step that shows. */
    // Off a stack, it comes down on the side the arrow points to.
    if(on&&!dShelf){ slot=foot.slot+(dSlot>0?1:0); lane=laneOf(foot,to); }
    const seq=!dShelf&&item.sk===to.key?pack(to).seq:[];
    const me=seq.find(e=>e.item===item);
    if(me){
      const same=seq.filter(e=>e===me||sameRow(e,me));
      const nb=same[same.indexOf(me)+dSlot];
      lane=me.lane;
      slot=nb?seq.filter(e=>e!==me).indexOf(nb)+(dSlot>0?1:0):item.slot;
    }
    if(!dShelf&&slot===item.slot&&item.sk===to.key){
      say(`${item.name} is already at the ${dSlot<0?'start':'end'} of ${whereOf(item)}.`);
      return;
    }
    const from=places();
    commit(item, to.key, slot, lane);
    settle();
    settleDrop(item, from, to, ()=>{
      if(handlers.onDrop) handlers.onDrop(item, to);
      say(`${item.name} on ${whereOf(item)}, position ${slot+1} of ${others.length+1}.`);
    });
  }

  /* Behind what is on its shelf, or in front again: the back row of a shelf
     with more than one (the 3D view's depthOf and toDepth). */
  function depthOf(item){
    const sf=item&&surfaceByKey(item.sk), most=sf?sf.lanes-spanOf(item,sf):0;
    return sf&&sf.lanes>1?{ back:laneOf(item,sf)>0, can:most>0, inches:sf.depth }:null;
  }
  function toDepth(item, back){
    const at=depthOf(item), sf=at&&surfaceByKey(item.sk);
    if(!at||(back&&!at.can)) return false;
    const from=places(), mine=pack(sf).seq.find(e=>e.item===item), lane=back?sf.lanes-spanOf(item,sf):0;
    commit(item, sf.key, mine?slotAt(sf, mine.x+mine.w/2, lane, item):item.slot, lane);
    if(handlers.onSelect) handlers.onSelect(item, whereOf(item));
    settleDrop(item, from, sf, ()=>{
      if(handlers.onDrop) handlers.onDrop(item, sf);
      if(handlers.announce) handlers.announce(`${item.name} is at the ${back?'back':'front'} of ${whereOf(item)}.`);
    });
    return true;
  }

  /* Onto the thing beside it, or down again: the same as holding it over
     that thing, for a keyboard and a thumb. `on` is what it stands on now,
     `onto` the nearest thing on its shelf that can take it with room above. */
  function stackOf(item){
    if(!item||item.container||item.organizer) return null;
    const on=baseThing(item.sk);
    if(on) return { on:on.name, onto:'' };
    const sf=surfaceByKey(item.sk);
    if(!stackable(sf)) return null;
    const fits=items.filter(i=>canStack(item,i)&&footOf(i).sk===sf.key&&!footOf(i).el.hidden
      &&upOf(i,sf)+standH(i,sf)+standH(item,sf)+stackH(above(item),sf)<=roomOf(sf)+0.05);
    const at=i=>footOf(i).slot, near=fits.sort((a,b)=>Math.abs(at(a)-item.slot)-Math.abs(at(b)-item.slot)||at(a)-at(b))[0];
    return near?{ on:'', onto:near.name, host:near }:null;
  }
  function toStack(item){
    const at=stackOf(item);
    if(!at) return false;
    if(at.on){ moveSelected(0,1); return true; }
    const from=places(), sf=surfaceByKey(item.sk);
    commit(item, `s:${at.host.id}`, at.host.slot);
    if(handlers.onSelect) handlers.onSelect(item, whereOf(item));
    settleDrop(item, from, sf, ()=>{
      if(handlers.onDrop) handlers.onDrop(item, sf);
      if(handlers.announce) handlers.announce(`${item.name} is on top of ${at.onto}.`);
    });
    return true;
  }

  /* ---------- one shelf, from above ----------

     Saawan, 12-18: see the space from the side and from a bird's eye, and
     "look at each shelf on its own, so that they can see what they're
     exactly putting in there". The front view cannot show what stands
     behind what, and a shelf is deeper than one row of things.

     So a tap on a shelf's tag opens that shelf alone, seen from above: its
     length across, its depth up the screen, the front edge at the bottom.
     Each thing is its footprint. It is dragged along the shelf and toward
     the back or the front, row by row (LANE_D); a bin runs the depth of the
     shelf and shows what lies in it, and things are dragged into it and out
     of it here. It is the same arrangement the front view draws, so
     nothing is saved apart: a thing in a back row carries `lane` on its
     placement, and from the front it stands behind the front row. */
  const tEls=new Map();
  let top=null, tPress=null;
  const levelName=sf=>sf.rack!=null?'Added rack':String(sf.row&&(sf.row.lv||sf.row.level)||'This level');
  const footD=(item,sf)=>sf.kind==='rod'?Math.min(sf.depth-0.6,18):item.container?spanOf(item,sf)*sf.depth/sf.lanes-0.5
    :Math.min(sf.depth/sf.lanes-0.3, ROUND.has(item.kind)&&!item.organizer?item.wFix:Math.max(2.5,item.wFix*0.7));
  const topEl=document.createElement('div');
  topEl.className='wv-top';
  topEl.hidden=true;
  topEl.innerHTML='<div class="wv-top-head"><button type="button" class="wv-top-btn wv-top-back">Back to the front view</button>'
    +'<p class="wv-top-name" role="status"></p></div>'
    +'<div class="wv-top-scroll"><div class="wv-top-wrap"><span class="wv-top-edge">Back of the shelf</span>'
    +'<div class="wv-top-board"></div><span class="wv-top-edge">Front edge</span></div></div>'
    +'<div class="wv-top-nav"><button type="button" class="wv-top-btn" data-top-step="-1"></button><button type="button" class="wv-top-btn" data-top-step="1"></button></div>';
  host.appendChild(topEl);
  const board=topEl.querySelector('.wv-top-board');
  const ghostEl=document.createElement('span');
  ghostEl.className='wv-top-ghost';

  function topSize(){
    if(!top) return;
    const sf=top.sf;
    const avail=Math.max(220,(host.clientWidth||600)-28);
    // To fit the width, but never so small that a can is hard to take hold of.
    const cap=Math.min(26,380/sf.depth);
    top.s=Math.max(Math.min(avail/sf.length,cap),Math.min(9,cap));
    top.w=sf.length*top.s; top.h=sf.depth*top.s;
    board.style.width=top.w+'px';
    board.style.height=top.h+'px';
    board.querySelectorAll('.wv-top-lane').forEach(el=>el.remove());
    for(let k=1;k<sf.lanes;k++){
      const line=document.createElement('span');
      line.className='wv-top-lane';
      line.style.bottom=(k*top.h/sf.lanes)+'px';
      board.appendChild(line);
    }
    const job=sf.row&&sf.rack==null?zoneLabelText(sf.row):'';
    const lv=levelName(sf);
    topEl.querySelector('.wv-top-name').textContent=(job&&!lv.toLowerCase().includes(job.toLowerCase())?`${lv} · ${job}`:lv)+', from above';
    const at=surfaces.indexOf(sf);
    topEl.querySelectorAll('[data-top-step]').forEach(btn=>{
      const d=Number(btn.dataset.topStep), nb=surfaces[at+d];
      btn.hidden=!nb;
      if(nb) btn.textContent=d<0?`‹ ${levelName(nb)}`:`${levelName(nb)} ›`;
    });
    topLayout();
  }
  function topItemEl(item){
    let el=tEls.get(item);
    if(el) return el;
    el=document.createElement('button');
    el.type='button';
    el.className='wv-topi'+(item.container?' wv-topi-bin':ROUND.has(item.kind)&&!item.organizer?' wv-topi-round':'')
      +(item.organizer?' wv-topi-held':'')+(item===selected?' wv-selected':'');
    el.dataset.itemId=item.id;
    if(!item.container) el.style.background=item.color;
    if(readOnly) el.tabIndex=-1;
    const name=document.createElement('span');
    name.className='wv-topi-name';
    el.appendChild(name);
    /* Too small to carry its name, a footprint carries its initials, and
       its name when it is the one pointed at or chosen. */
    const ini=document.createElement('span');
    ini.className='wv-topi-ini';
    ini.setAttribute('aria-hidden','true');
    ini.textContent=String(item.name).split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0].toUpperCase()).join('');
    el.appendChild(ini);
    board.appendChild(el);
    tEls.set(item,el);
    return el;
  }
  function topPlace(item, left, topPx, w, h, into=null, on=null){
    const el=topItemEl(item);
    el.style.left=left.toFixed(1)+'px';
    el.style.top=topPx.toFixed(1)+'px';
    el.style.width=Math.max(8,w).toFixed(1)+'px';
    el.style.height=Math.max(8,h).toFixed(1)+'px';
    el.style.zIndex=into?'3':item.container?'1':'2';
    el.classList.toggle('wv-topi-in', !!into);
    el.classList.toggle('wv-topi-small', !item.container&&w<46);
    el.classList.remove('wv-carried');
    el.firstChild.textContent=item.name;
    const held=item.container?insideOf(item).length:0;
    el.setAttribute('aria-label', into?`${item.name}, in ${into.name}`:on?`${item.name}, on top of ${on.name}`
      :item.container?`${item.name}, a bin holding ${held} thing${held===1?'':'s'}`
      :`${item.name}, ${top.sf.lanes>1?(laneOf(item,top.sf)?'toward the back':'at the front')+', ':''}${item.slot+1} along`);
  }
  /* What lies in a bin, from its front edge back, row on row, drawn smaller
     together when the rough sizes say it is more than the floor holds. */
  function topInside(b, bx, by, bw, bd){
    const inside=insideOf(b).filter(i=>i!==dragging);
    const ts=top.s, roomW=bw/ts-1, roomD=bd/ts-2.4;
    const dOf=i=>ROUND.has(i.kind)?i.wFix:Math.max(2.2,i.wFix*0.7);
    let rows=[];
    for(let k=1;k>0.3;k-=0.07){
      let x=0, z=0, rowD=0;
      rows=inside.map(i=>{
        const w=i.wFix*k, d=dOf(i)*k;
        if(x>0&&x+w>roomW){ x=0; z+=rowD+0.2; rowD=0; }
        const r={ i, x, z, w, d };
        x+=w+0.2; rowD=Math.max(rowD,d);
        return r;
      });
      if(z+rowD<=roomD) break;
    }
    rows.forEach(r=>topPlace(r.i, bx+(0.5+r.x)*ts, by+bd-(0.5+r.z+r.d)*ts, r.w*ts, r.d*ts, b));
  }
  function topLayout(ghost=null){
    if(!top) return;
    const sf=top.sf, ts=top.s, laneDepth=sf.depth/sf.lanes;
    const { seq }=pack(sf, ghost);
    const seen=new Set(dragging?[dragging]:[]);
    ghostEl.remove();
    seq.forEach(e=>{
      const d=e.item?footD(e.item, sf):Math.min(e.span*laneDepth-0.3, ghost.d||laneDepth-0.3);
      // On a rod a thing hangs across the middle of the closet's depth.
      const z0=sf.kind==='rod'?(sf.depth-d)/2:e.lane*laneDepth+0.15;
      const left=(e.x-sf.x0)*ts, y=top.h-(z0+d)*ts;
      if(!e.item){
        Object.assign(ghostEl.style,{ left:left+'px', top:y+'px', width:e.w*ts+'px', height:d*ts+'px' });
        board.appendChild(ghostEl);
        return;
      }
      seen.add(e.item);
      topPlace(e.item, left, y, e.w*ts, d*ts);
      /* On another thing, it covers most of it: the one below shows along
         its front and its left. */
      above(e.item).forEach((i,k)=>{
        if(i===dragging||(dragging&&below(i).includes(dragging))) return;
        seen.add(i);
        const w=e.w*ts, dp=d*ts, cut=0.2*(k+1);
        topPlace(i, left+w*cut, y, w*(1-cut), dp*(1-cut), null, baseThing(i.sk));
        tEls.get(i).style.zIndex=String(4+k);
      });
      if(e.item.container){
        insideOf(e.item).forEach(i=>seen.add(i));
        topInside(e.item, left, y, e.w*ts, d*ts);
      }
    });
    /* A bin in the hand takes what is in it along, out of sight. */
    if(dragging) (dragging.container?insideOf(dragging):above(dragging)).forEach(i=>{ seen.add(i); const el=tEls.get(i); if(el) el.classList.add('wv-carried'); });
    tEls.forEach((el,item)=>{ if(!seen.has(item)){ el.remove(); tEls.delete(item); } });
  }
  function topOpen(sf){
    if(!sf||dragging) return false;
    if(selected) select(null,false);
    top={ sf, s:10, w:0, h:0 };
    tEls.forEach(el=>el.remove());
    tEls.clear();
    host.classList.add('wv-topped');
    topEl.hidden=false;
    // A drawer has a back and a front like a shelf, and is named as one.
    const edges=topEl.querySelectorAll('.wv-top-edge');
    edges[0].textContent=sf.kind==='drawer'?'Back of the drawer':sf.kind==='rod'?'Back wall':'Back of the shelf';
    edges[1].textContent=sf.kind==='drawer'?'Front of the drawer':sf.kind==='rod'?'Front of the closet':'Front edge';
    board.classList.toggle('wv-top-hung', sf.kind==='rod');
    topSize();
    if(handlers.onTop) handlers.onTop(sf);
    if(handlers.announce) handlers.announce(`${levelName(sf)}, seen from above. The front edge is at the bottom.`);
    /* The front view it replaces can be two screens tall and this is not:
       opened from a shelf low on a fridge, it would be off the screen. */
    if(topEl.scrollIntoView) topEl.scrollIntoView({ block:'nearest' });
    return true;
  }
  function topClose(){
    if(!top) return;
    const key=top.sf.key, had=topEl.contains(document.activeElement);
    if(selected) select(null,false);
    top=null;
    tEls.forEach(el=>el.remove());
    tEls.clear();
    topEl.hidden=true;
    host.classList.remove('wv-topped');
    setSize();
    if(handlers.onTop) handlers.onTop(null);
    // Back where it was opened from: that shelf, in sight.
    const tag=zoneEls.find(z=>z.sf.key===key);
    if(tag&&tag.el.scrollIntoView) tag.el.scrollIntoView({ block:'center' });
    if(tag&&had) tag.el.focus({ preventScroll:true });
  }
  /* Where on the shelf the hand is: over a bin (as it stood when the drag
     began) is into the bin, anywhere else a row and a place along it. */
  function topTarget(clientX, clientY, item){
    const sf=top.sf, r=board.getBoundingClientRect();
    const xIn=sf.x0+(clientX-r.left)/top.s, zIn=(r.bottom-clientY)/top.s;
    if(goesInBin(item)) for(const b of bins){
      const q=b.box0;
      if(!q||clientX<q.left||clientX>q.right||clientY<q.top||clientY>q.bottom) continue;
      return { index:sf.index, key:`in:${b.id}`, slot:insideOf(b).filter(i=>i!==item).length, lane:0, sf, into:b };
    }
    /* The row its front edge is nearest, so a bin two rows deep and a can
       are both aimed by where they would stand. */
    const front=zIn-(tPress.el.offsetHeight-tPress.dy)/top.s;
    const lane=clamp(Math.round(front/(sf.depth/sf.lanes)),0,sf.lanes-spanOf(item,sf));
    return { index:sf.index, key:sf.key, slot:slotAt(sf, xIn, lane, item), lane, sf };
  }
  function tDown(e){
    const el=e.target.closest('.wv-topi');
    if(!el||readOnly||e.button>0||!top) return;
    const item=[...tEls.keys()].find(i=>tEls.get(i)===el);
    if(!item) return;
    const q=el.getBoundingClientRect();
    tPress={ item, el, x:e.clientX, y:e.clientY, id:e.pointerId, dx:e.clientX-q.left, dy:e.clientY-q.top, from:null };
    el.setPointerCapture&&el.setPointerCapture(e.pointerId);
  }
  function tMove(e){
    if(!tPress||e.pointerId!==tPress.id||!top) return;
    const { item, el }=tPress;
    if(!dragging){
      if(Math.hypot(e.clientX-tPress.x,e.clientY-tPress.y)<LIFT_PX) return;
      dragging=item;
      tPress.from={ key:item.sk, slot:item.slot, lane:item.lane|0, all:places() };
      el.classList.add('wv-lifted');
      topEl.classList.add('wv-dragging');
      bins.forEach(b=>{ const t=tEls.get(b); b.box0=b!==item&&t&&b.sk===top.sf.key?t.getBoundingClientRect():null; });
      if(selected&&selected!==item) select(null,false);
    }
    e.preventDefault();
    const r=board.getBoundingClientRect();
    el.style.left=(e.clientX-r.left-tPress.dx)+'px';
    el.style.top=(e.clientY-r.top-tPress.dy)+'px';
    const next=topTarget(e.clientX, e.clientY, item);
    if(!target||next.key!==target.key||next.slot!==target.slot||next.lane!==target.lane){
      target=next;
      bins.forEach(b=>{ const t=tEls.get(b); if(t) t.classList.toggle('wv-into', next.into===b); });
      topLayout(next.into?null:{ key:next.key, slot:next.slot, lane:next.lane, w:item.wFix, span:spanOf(item, top.sf), d:footD(item, top.sf) });
    }
  }
  function tEnd(e, cancelled){
    if(!tPress||e.pointerId!==tPress.id) return;
    const { item, el, from }=tPress;
    const was=dragging;
    tPress=null;
    if(!was){ if(!cancelled) select(selected===item?null:item); return; }
    dragging=null;
    el.classList.remove('wv-lifted');
    topEl.classList.remove('wv-dragging');
    bins.forEach(b=>{ b.box0=null; const t=tEls.get(b); if(t) t.classList.remove('wv-into'); });
    const to=cancelled?null:target;
    target=null;
    if(to) commit(item, to.key, to.slot, to.lane); else if(from) commit(item, from.key, from.slot, from.lane); else relayout();
    if(!to) return;
    settleDrop(item, from.all, to.sf, ()=>{
      if(handlers.onDrop) handlers.onDrop(item, to.sf);
      if(handlers.announce) handlers.announce(to.into?`${item.name} in ${to.into.name}.`
      :`${item.name} ${top&&top.sf.lanes>1?(to.lane?'toward the back':'at the front')+' of':'on'} ${whereOf(item)}.`);
    });
  }
  function topStep(d){
    const nb=top&&surfaces[surfaces.indexOf(top.sf)+d];
    if(nb) topOpen(nb);
  }
  board.addEventListener('pointerdown', tDown);
  board.addEventListener('pointermove', tMove);
  board.addEventListener('pointerup', e=>tEnd(e,false));
  board.addEventListener('pointercancel', e=>tEnd(e,true));
  topEl.addEventListener('click',e=>{
    if(e.target.closest('.wv-top-back')){ topClose(); return; }
    const step=e.target.closest('[data-top-step]');
    if(step){ topStep(Number(step.dataset.topStep)); return; }
    if(!e.target.closest('.wv-topi')&&selected) select(null,false);
  });
  topEl.addEventListener('keydown',e=>{
    const el=e.target.closest&&e.target.closest('.wv-topi');
    if(e.key==='Escape'){ if(selected) select(null,false); else topClose(); return; }
    if(!el||readOnly) return;
    const item=[...tEls.keys()].find(i=>tEls.get(i)===el);
    const steps={ ArrowUp:[-1,0], ArrowDown:[1,0], ArrowLeft:[0,-1], ArrowRight:[0,1] };
    if(item&&steps[e.key]){
      e.preventDefault();
      if(selected!==item) select(item,false);
      moveSelected(...steps[e.key]);
    }
  });

  setSize();

  const view={
    kind:'wall', host, items, organizers, surfaces, shelves:surfaces,
    /* A room's walls ({ id, label }) and the one faced; null for a unit. */
    walls:roomWalls?roomWalls.map(w=>({ id:w.id, label:w.label })):null,
    wall:roomWalls?parts.wall:null,
    unplacedOrganizerQty:unplaced, mountedElsewhere,
    placements(){
      return items.filter(i=>!i.container).map(i=>{
        const p={ itemId:i.id, shelfIndex:i.shelfIndex, slot:i.slot };
        const m=/:r(\d+)$/.exec(i.sk);
        const on=surfaceByKey(i.sk);
        if(on&&laneOf(i,on)>0) Object.assign(p, { lane:laneOf(i,on) }, i.tight?{ tight:true }:{});
        if(boxOf(i.sk)) p.spot=i.sk;
        else if(baseThing(i.sk)) p.spot=`on:${i.sk.slice(2)}`;
        else if(i.sk.startsWith('u:')) p.spot=`under:${i.sk.slice(2)}`;
        else if(m) p.spot=`rack:${m[1]}`;
        return p;
      });
    },
    /* Where a place over a surface is on the screen: fx across it, fy up
       through its room. For a tap aimed at a spot rather than at a thing. */
    pointOn(key, fx=0.5, fy=0.5){
      const sf=surfaceByKey(String(key)), r=stage.getBoundingClientRect();
      if(!sf) return null;
      return { x:r.left+X(sf.x0+(sf.x1-sf.x0)*fx), y:r.top+Y(sf.y+sf.gap*fy) };
    },
    /* The things someone added, as they are saved beside the placements. */
    extras(){ return items.filter(i=>i.own).map(i=>({ id:i.id, name:i.name, size:i.size })); },
    own:{
      add(def, surface){
        const sf=surface&&surface.rack==null?surface:surfaceOf(surface?surface.index:0);
        const name=String(def&&def.name||'').trim();
        if(!sf||!name) return null;
        const item=ownItem({ id:`own~${ownSeq+1}`, name, size:def.size, shelfIndex:sf.index }, null);
        item.sk=sf.key; item.userData=item; item.itemId=item.id;
        item.lane=top?freeLane(sf, item):0;
        mountEl(item);
        relayout();
        if(!reduce){ item.el.classList.add('wv-settle','wv-added'); setTimeout(()=>item.el&&item.el.classList.remove('wv-settle','wv-added'), 1600); }
        return item;
      },
      /* Smaller or bigger than the guess: `s`, `m` or `l`. A thing too big
         for the bin it is in comes out onto the bin's shelf. */
      resize(id, size){
        const item=items.find(i=>i.id===id&&i.own);
        if(!item||!SIZE_STEP[size]) return null;
        item.size=size;
        const b=boxOf(item.sk);
        sizeOwn(item, surfaceByKey(b?b.sk:item.sk)||surfaceOf(item.shelfIndex)||surfaces[0]);
        if(b&&!holds(b,item)) commit(item, b.sk, b.slot+1);
        else relayout();
        return item;
      },
      remove(id){
        const item=items.find(i=>i.id===id&&i.own);
        if(!item) return false;
        if(selected===item) select(null,false);
        const rider=riderOf(item);
        if(rider){ rider.sk=item.sk; rider.shelfIndex=item.shelfIndex; rider.slot=item.slot; rider.lane=item.lane; }
        items.splice(items.indexOf(item),1);
        item.el.remove(); els.delete(item);
        relayout();
        return true;
      },
    },
    /* The bins, as they are saved beside the placements. */
    containers(){
      return bins.map(b=>{
        const on=surfaceByKey(b.sk), lane=on?laneOf(b,on):0;
        return { id:b.id, label:b.label, shelfIndex:b.shelfIndex, slot:b.slot, ...(lane?{ lane }:{}), ...(lane&&b.tight?{ tight:true }:{}) };
      });
    },
    overOf,
    bin:{
      add(surface){
        const sf=surface&&surface.rack==null?surface:surfaceOf(surface?surface.index:0);
        if(!sf||sf.kind==='rod') return null;
        const b=binItem({ id:`bin~${binSeq+1}`, label:'', shelfIndex:sf.index, slot:items.filter(i=>i.sk===sf.key).length });
        b.userData=b; b.itemId=b.id;
        b.lane=top?freeLane(sf, b):0;
        mountEl(b);
        relayout();
        if(!reduce){ b.el.classList.add('wv-settle','wv-added'); setTimeout(()=>b.el&&b.el.classList.remove('wv-settle','wv-added'), 1600); }
        return b;
      },
      /* The bin goes; what was in it stays on the shelf where the bin stood. */
      remove(id){
        const b=bins.find(q=>q.id===id);
        if(!b) return false;
        insideOf(b).forEach((i,k)=>{ i.sk=b.sk; i.slot=b.slot+0.01*(k+1); });
        if(selected===b) select(null,false);
        bins.splice(bins.indexOf(b),1); items.splice(items.indexOf(b),1);
        b.el.remove(); els.delete(b);
        relayout();
        return true;
      },
      put(itemId, id, anyway=false){
        const b=bins.find(q=>q.id===id), item=items.find(i=>i.id===itemId);
        if(!b||!item||!goesInBin(item)||(!anyway&&!holds(b,item))) return false;
        commit(item, `in:${b.id}`, insideOf(b).length+1);
        return true;
      },
      take(itemId){
        const item=items.find(i=>i.id===itemId), b=item&&boxOf(item.sk);
        if(!b) return false;
        commit(item, b.sk, b.slot+1);
        return true;
      },
      label(id, text){
        const b=bins.find(q=>q.id===id);
        if(!b) return false;
        b.label=String(text||'').trim().slice(0,24);
        relayout();
        return true;
      },
      info(id){
        const b=bins.find(q=>q.id===id);
        if(!b) return null;
        return { id:b.id, label:b.label, name:b.name, suggestions:suggestionsFor(b),
          inside:insideOf(b).map(i=>({ id:i.id, name:i.name })),
          nearby:items.filter(i=>i.sk===b.sk&&goesInBin(i)).sort((a,c)=>a.slot-c.slot).map(i=>({ id:i.id, name:i.name, fits:holds(b,i), big:tooBig(b,i) })) };
      },
    },
    /* One shelf from above: open it by its surface or the surface's key. */
    top:{
      open(at){ return topOpen(typeof at==='string'?surfaceByKey(at):at); },
      close(){ topClose(); },
      current(){ return top?top.sf:null; },
    },
    setSize,
    requestRender(){},
    setZoneLabels(on){ labelsOn=!!on; zoneEls.forEach(({el})=>{ el.hidden=!labelsOn; }); },
    spotlight(shelfIndex,on){ items.forEach(i=>{ if(i.shelfIndex===shelfIndex) i.el.classList.toggle('wv-spot',on); }); },
    /* What the drawing shows, as a string: the viewer compares it before and
       after a shelf edit to tell one the layout answered from one it did not. */
    signature(){ return surfaces.map(sf=>`${sf.index}:${sf.y.toFixed(2)}`).join('|'); },
    _attach(opts){ Object.assign(handlers, opts); },
    /* With one shelf open from above, that shelf is the one meant. */
    _pick(fn){
      if(fn&&top){ picking=null; host.classList.remove('wv-picking'); fn(top.sf); return; }
      picking=fn||null; host.classList.toggle('wv-picking',!!picking);
    },
    _moveSelected:moveSelected,
    _depthOf:depthOf, _toDepth:toDepth,
    _stackOf:stackOf, _toStack:toStack,
    /* The chosen thing to another wall of a room: the one named, or the
       next one round. */
    _toWall(id){
      if(!roomWalls||!selected) return null;
      const item=selected, k=roomWalls.findIndex(w=>w.id===wallOfItem(item));
      /* The next wall round that has a place for it: a sweater skips a
         wall of rods. */
      const round=roomWalls.map((_,d)=>roomWalls[(k+1+d)%roomWalls.length]).filter(w=>w.id!==wallOfItem(item));
      const next=id||(round.find(w=>wallSpot(item, w.id))||round[0]).id;
      const sf=toWall(item, next);
      if(!sf&&handlers.onWallRefused) handlers.onWallRefused(item, roomWalls.find(w=>w.id===next));
      return sf?next:null;
    },
    _select:select,
    _selected:()=>selected,
    dispose(){
      cancelAnimationFrame(raf);
      stage.removeEventListener('pointermove', onHover);
      host.innerHTML='';
      host.classList.remove('wv','wv-dragging','wv-compact','wv-picking','wv-topped');
    },
  };
  /* A product just added from the inventory drops onto its item and glows
     for a moment, so the change is seen where it happened. */
  // The glow on a new door rack plays once; paint() redraws it while it lasts.
  if(surfaces.some(sf=>sf.flash)) setTimeout(()=>{ surfaces.forEach(sf=>{ sf.flash=false; }); }, 1600);
  if(flashNeedKey){
    items.filter(i=>i.organizer&&i.organizer.needKey===flashNeedKey).forEach(i=>{
      i.el.classList.add('wv-settle','wv-added');
      setTimeout(()=>i.el&&i.el.classList.remove('wv-settle','wv-added'), 1600);
    });
  }
  return view;
}

/* The 3D view's attachDrag, for this view: the same callbacks (canDrop,
   onDrop, onSelect, onSurfaceTap, announce), and the same handle back. */
export function attachWallDrag(view, opts={}){
  view._attach(opts);
  const detach=()=>{ view._attach({ onDrop:null, canDrop:null, onSelect:null, onSurfaceTap:null, announce:null, onOver:null, onTop:null, onWall:null, onWallRefused:null }); };
  detach.toWall=(id)=>view._toWall(id);
  detach.moveSelected=(dShelf,dSlot)=>view._moveSelected(dShelf,dSlot);
  detach.clearSelection=()=>view._select(null,false);
  detach.selected=()=>view._selected();
  detach.choose=item=>view._select(item);
  detach.depthOf=()=>view._depthOf(view._selected());
  detach.toDepth=back=>view._toDepth(view._selected(), back);
  detach.stackOf=()=>view._stackOf(view._selected());
  detach.toStack=()=>view._toStack(view._selected());
  detach.pickSurface=fn=>view._pick(fn);
  return detach;
}
