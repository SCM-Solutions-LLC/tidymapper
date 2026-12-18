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

import { semanticItemKind, semanticItemHeight } from './three/itemKinds.js';
import { organizerSpecFor, needKeyFor, isVisualNeed, targetScore, visualTypeFor,
  surfaceAcceptsOrganizer, isMountedOrganizer } from './three/organizerKinds.js';
import { naturalItemWidth, naturalOrganizerWidth } from './three/capacity.js';
import { evenShelfFracs } from './three/viewerOptions.js';
import { boardYsFromFracs, gapsAboveFor, doorRowsOf, shelfRowsOf, hangsDoorRows } from './three/roomBoards.js';
import { openDoor, binOf } from './three/doorBins.js';
import { fridgePlan } from './three/fridgePlan.js';

/* The layouts this view draws: one stack of levels on one wall. A walk-in
   or an L is several walls and still opens in 3D. */
export const WALL_VIEW_LAYOUTS=['shelves','cabinet'];
export function wallViewFits(space, layoutType){
  if(space==='fridge') return layoutType==='fridge';
  return space==='pantry' && WALL_VIEW_LAYOUTS.includes(layoutType);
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
const ACCENT={ eye:'#3a7350', 'kid-safe':'#7db894', 'keep-high':'#c9973d' };
const FOCAL=64;            // inches from eye to front plane, for the depth
const ITEM_D=5;            // how deep an item reads, in inches, for its side and top faces
const ITEM_Z=2.2;          // how far back from the shelf's front edge things stand
const NAME_MIN_PX=58;      // narrower than this, an item's name is a bubble, not a tag
const PACK_GAP=0.3;        // inches between neighbours: touching, not spaced
const LIFT_PX=4;           // how far past a tap a press must travel to be a drag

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
      styles:organizerPlan.styles,prefs:organizerPlan.prefs,productNeeds:available,existingText:organizerPlan.existingText });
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
  for(let k=0;k<units;k++){
    // A little variety in height, so a row of three reads as three things.
    const uh=body*(units>1?[1,0.88,0.95][k]:1);
    shapes+=unitShape(item.kind, k*(uw+gap), uw, body-uh, uh, item.color, uid, k);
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
    +`<ellipse cx="${wPx/2}" cy="${hPx-0.5}" rx="${wPx*0.56}" ry="${Math.max(1.5,hPx*0.035)}" fill="rgba(45,35,15,.22)"/>`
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
const BIN_FILL=2.5;         // how many rows deep it is packed: its width, this many times over
const KIND_WORD={ produce:'Produce', bottle:'Bottles', can:'Cans', dish:'Dishes', tool:'Tools', toy:'Toys', garment:'Clothes', shoe:'Shoes' };

/* ---------- the view ---------- */

export function buildWallView({ geometry, map, placements=[], containers:savedBins=[], extras:savedOwn=[], host, layout, organizerPlan={}, readOnly=false, flashNeedKey='' }){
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
  const doorRows=!fridge&&hangsDoorRows(layout)?[...doorRowsOf(map, layout)].sort((a,b)=>a-b):[];
  const shelfRows=doorRows.length?shelfRowsOf(map, layout):null;
  const lastRow=Math.max(-1,...map.map((r,i)=>Number.isInteger(r&&r.shelfIndex)?r.shelfIndex:i));
  const boardRow=j=>!shelfRows?j:j<shelfRows.length?shelfRows[j]:lastRow+1+(j-shelfRows.length);
  const x0=-W/2+T+1, x1=W/2-T-1;
  const surfaces=[];
  if(!fridge) shelfYs.forEach((y,j)=>{
    const index=boardRow(j);
    surfaces.push({ index, key:String(index), kind:'shelf', row:rowsByShelf.get(index)||null, y, gap:gapAbove[j], x0, x1, length:x1-x0, board:y<H-T*2&&y>T*1.6 });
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
        y:slot.y+inset, gap:slot.gap, x0:slot.x-slot.length/2, x1:slot.x+slot.length/2, length:slot.length, board:false });
    });
  }
  surfaces.sort((a,b)=>a.index-b.index||b.y-a.y);
  const surfaceOf=i=>surfaces.find(s=>s.index===i&&s.rack==null)||null;
  const surfaceByKey=k=>surfaces.find(s=>s.key===k)||null;

  /* ---------- the items, as data ---------- */
  const items=[];
  let colorI=0;
  map.forEach(row=>{
    (row.items||[]).forEach((it,idx)=>{
      const id=itemIdFor(row.shelfIndex, idx, it.name);
      const placed=placements.find(p=>p.itemId===id);
      const surfaceKind=row.surface||(layout&&layout.surfaceFor&&layout.surfaceFor(row.shelfIndex))||'shelf';
      const kind=semanticItemKind(it.name, surfaceKind);
      const at=placed&&surfaceOf(placed.shelfIndex)?placed:null;
      items.push({ id, row, kind, name:it.name, size:it.size||'m', flags:it.flags||[],
        hIn:semanticItemHeight(kind, it.size), color:PALETTE[(colorI++)%PALETTE.length],
        shelfIndex:at?at.shelfIndex:row.shelfIndex, slot:at?at.slot:idx, spot:at&&typeof at.spot==='string'?at.spot:'' });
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
  const roomOf=sf=>sf.kind==='door'?sf.gap-1:sf.kind==='drawer'?sf.gap-1.2:Math.max(2,sf.gap-T-1.2);
  const liftFor=(item,room)=>{
    const org=item.organizer&&item.organizer.type;
    return item.riserKind==='shelf'?clamp(room*0.42,3,7):org==='riser'?Math.min(3.5,room*0.3):org==='turntable'?0.9:0;
  };
  items.forEach(i=>{
    const home=surfaceOf(i.row.shelfIndex);
    const room=home?roomOf(home):60;
    i.lift=liftFor(i, room);
    i.hFix=Math.max(1.6,Math.min(i.hIn, room-i.lift));
    i.nat=naturalItemWidth(i.kind,i.size);
    i.count=unitCountFor(i.name,i.kind,i.size);
  });
  const groupW=i=>i.organizer
    ?Math.max(i.count*i.nat+(i.count-1)*0.8+1.2, i.riserKind==='shelf'?9:7)
    :i.count*(i.nat+PACK_GAP)-PACK_GAP;
  /* Fewer of a thing rather than a shelf drawn over full: the count gives
     way to the shelf the plan chose, once, before anything is moved. */
  surfaces.forEach(sf=>{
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
        spot:at&&typeof at.spot==='string'?at.spot:'' });
    }
  });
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
    const kind=semanticItemKind(def.name, sf.kind==='drawer'?'drawer':'shelf');
    const size=def.size==='s'||def.size==='l'?def.size:'m';
    const hIn=semanticItemHeight(kind, size), nat=naturalItemWidth(kind, size);
    const item={ id:String(def.id), own:true, kind, name:String(def.name), size, flags:[], hIn, color:PALETTE[(colorI++)%PALETTE.length],
      row:sf.row||{ shelfIndex:sf.index }, count:1, organizer:null, riserKind:'', lift:0, nat, wFix:Math.min(nat, sf.length),
      hFix:Math.max(1.6,Math.min(hIn, roomOf(sf))),
      shelfIndex:sf.index, slot:at?Number(at.slot)||0:1e3, spot:at&&typeof at.spot==='string'?at.spot:'' };
    items.push(item);
    return item;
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
      shelfIndex:sf.index, slot:Number(c.slot)||0, sk:sf.key, lift:0, nat:BIN_W, hIn:BIN_H,
      wFix:Math.min(BIN_W, sf.length), hFix:Math.max(3,Math.min(BIN_H, roomOf(sf))) };
    bins.push(item); items.push(item);
    return item;
  }
  (Array.isArray(savedBins)?savedBins:[]).forEach(c=>{ if(c&&c.id&&!bins.some(b=>b.id===String(c.id))) binItem(c); });
  const boxOf=key=>typeof key==='string'&&key.startsWith('in:')?bins.find(b=>b.id===key.slice(3))||null:null;
  const insideOf=b=>items.filter(i=>i.sk===`in:${b.id}`).sort((a,c)=>a.slot-c.slot);
  const goesInBin=item=>!item.container&&!item.organizer&&!item.riserKind;
  const holds=(b,item)=>goesInBin(item)&&insideOf(b).filter(i=>i!==item).reduce((a,i)=>a+i.nat,0)+item.nat<=b.wFix*BIN_FILL+0.01;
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
  host.appendChild(stage);

  /* On a narrow screen a fridge door with nothing planned on it is left
     out: two empty doors took 40% of a phone's width and left the fridge
     itself five pixels to the inch. */
  let shown=panels;
  let minX=0, maxX=0;
  function extents(avail){
    shown=avail<600?panels.filter(q=>q.d.rows.length):panels;
    minX=Math.min(-W/2,...shown.map(q=>q.px0))-1.5;
    maxX=Math.max(doorRows.length?doorX1:W/2,...shown.map(q=>q.px1))+1.5;
  }
  extents(Math.max(240, host.clientWidth||600));
  const minY=-4, maxY=H+1.5;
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
        <pattern id="wv-weave" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="3" height="6" fill="rgba(255,240,210,.22)"/></pattern>
      </defs>
      <ellipse cx="${X((minX+maxX)/2)}" cy="${Y(0)}" rx="${pxW*0.55}" ry="${Math.max(10,s*3)}" fill="url(#wv-floor)"/>
      ${doorPart}${fridgeDoors()}
      <rect class="wv-case${fridge?' wv-case-fridge':''}" x="${X(-W/2)}" y="${Y(H)}" width="${W*s}" height="${H*s}" rx="${Math.min(6,s)}"/>
      <g class="wv-dyn"></g>`;
    dyn=svg.querySelector('.wv-dyn');
    // Zone tags hang under each board's front edge, as in the 3D view.
    host.querySelectorAll('.wv-zone').forEach(el=>el.remove());
    zoneEls=surfaces.filter(sf=>sf.row).map(sf=>{
      const el=document.createElement('span');
      el.className='wv-zone'+(sf.kind==='door'?' wv-zone-door':'');
      const text=sf.rack!=null?'Added rack':zoneLabelText(sf.row);
      el.textContent=text;
      el.dataset.shelfIndex=String(sf.index);
      el.hidden=!labelsOn;
      stage.appendChild(el);
      sf.full=false;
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
      el.style.top=(inside?Y(sf.y+sf.gap)+3:overDrawer?Y(sf.y)-(s<6.5?19:25)
        :Y(sf.y)+(sf.kind==='door'?3:Math.max(2.5,s*0.35)+2))+'px';
      el.style.maxWidth=Math.max(40,sf.length*s-(sf.kind==='door'?0:8))+'px';
    });
  }

  function paint(){
    if(!dyn) return;
    if(fridge) return paintFridge();
    const ix0=-W/2+T, ix1=W/2-T, iy0=T, iy1=H-T;
    const b=(x,y)=>project(x,y,D-T);
    const f=(x,y)=>[X(x),Y(y)];
    let out=`<polygon fill="url(#wv-back)" points="${pts([b(ix0,iy1),b(ix1,iy1),b(ix1,iy0),b(ix0,iy0)])}"/>`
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
      out+=`<polygon fill="url(#wv-shadow)" points="${pts([b(ix0,y),b(ix1,y),b(ix1,y-Math.min(3.5,y-iy0)),b(ix0,y-Math.min(3.5,y-iy0))])}"/>`
        +`<polygon fill="url(#wv-board)" points="${pts([f(ix0,y),f(ix1,y),b(ix1,y),b(ix0,y)])}"/>`
        +`<rect class="wv-lip" x="${X(ix0)}" y="${Y(y)}" width="${(ix1-ix0)*s}" height="${Math.max(4,T*s)}"/>`
        +`<rect x="${X(ix0)}" y="${Y(y)}" width="${(ix1-ix0)*s}" height="1" fill="#fff6e4" opacity=".8"/>`;
      const flag=sf.row&&(sf.row.eye?'eye':sf.row.safety&&sf.row.safety.flag);
      if(flag&&ACCENT[flag]) out+=`<rect x="${X(ix0)}" y="${Y(y)+Math.max(4,T*s)-2}" width="${(ix1-ix0)*s}" height="2" fill="${ACCENT[flag]}"/>`;
      out+=`<rect x="${X(ix0)}" y="${Y(y)+Math.max(4,T*s)}" width="${(ix1-ix0)*s}" height="${Math.max(3,s*0.5)}" fill="rgba(60,45,20,.10)"/>`;
    });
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
  function layoutSurface(sf, ghost=null){
    const here=items.filter(i=>i.sk===sf.key&&i!==dragging).sort((a,b)=>a.slot-b.slot);
    here.forEach((i,k)=>{ i.slot=k; i.shelfIndex=sf.index; });
    const hold=ghost&&ghost.key===sf.key?ghost:null;
    const seq=here.map(i=>({ item:i, w:i.wFix }));
    if(hold) seq.splice(clamp(hold.slot,0,seq.length),0,{ item:null, w:hold.w||4 });
    const total=seq.reduce((a,e)=>a+e.w+PACK_GAP,-PACK_GAP);
    const over=!hold&&total>sf.length+0.05;
    const last=seq.length?seq[seq.length-1].w:0;
    const squeeze=total>sf.length&&seq.length>1?Math.max(0.15,(sf.length-last)/(total-last)):1;
    let x=sf.x0;
    seq.forEach(e=>{
      if(e.item) placeItem(e.item, sf, x+e.w/2);
      x+=(e.w+PACK_GAP)*squeeze;
    });
    if(!hold) markFull(sf, over);
  }
  function markFull(sf, over){
    if(sf.full===over) return;
    sf.full=over;
    const z=zoneEls.find(q=>q.sf===sf);
    if(!z) return;
    z.el.classList.toggle('wv-zone-full', over);
    z.el.textContent=z.text+(over?' · full':'');
  }
  function itemBox(item, sf){
    const tall=item.hFix+item.lift>roomOf(sf)+0.05;
    return { wIn:item.wFix, hIn:item.hFix+item.lift, lift:item.lift, tall };
  }
  function placeItem(item, sf, cx, box=null, inside=null){
    const el=item.el;
    const under=!!box&&!inside;
    const { wIn, hIn, lift, tall }=box||itemBox(item, sf);
    item.wIn=wIn;
    item.cell={ cx, w:wIn, lift, sf };
    /* A drawer is looked into through its clear front, so what is in it
       stands on the front plane with no top or side showing. Set back like
       a shelf's things, it rose out over the drawer's rim. */
    const [, by]=sf.kind==='door'?[0,Y(sf.y+(sf.lip||Math.min(2.4,sf.gap*0.35))*0.4)]
      :sf.kind==='drawer'?[0,Y(sf.y)]:project(cx, sf.y, ITEM_Z);
    const wPx=Math.round(wIn*s), hPx=Math.round(hIn*s);
    const held=item.container?insideOf(item).length:0;
    const sig=item.container?`${wPx}x${hPx}:bin:${item.name}:${held}`:`${wPx}x${hPx}:${item.organizer&&item.organizer.type}`;
    if(el.dataset.sig!==sig){
      el.innerHTML=item.container?binSvg(item, wPx, hPx, held):itemSvg(item, wPx, hPx, Math.round(lift*s), item.uid);
      el.dataset.sig=sig;
    }
    el.style.width=wPx+'px';
    el.style.height=hPx+'px';
    el.style.left=Math.round(X(cx)-wPx/2)+'px';
    el.style.top=Math.round(by-hPx)+'px';
    // A bin's clear front is drawn over what stands in it.
    el.style.zIndex=String((under?4:sf.kind==='door'?3:2)+(item.container?1:0));
    el.classList.toggle('wv-tall', !!tall);
    el.classList.toggle('wv-inside', !!inside);
    if(inside) el.tabIndex=-1; else if(!readOnly) el.removeAttribute('tabindex');
    item.base=sf.kind==='door'||sf.kind==='drawer'||inside||item.container?null:{ cx, y:sf.y, h:hIn };
    paintDepth(item);
    const where=sf.row&&(sf.row.lv||sf.row.level)||'';
    const count=items.filter(i=>i.sk===item.sk).length;
    el.setAttribute('aria-label', under?`${item.name}, ${where}, under the riser`:`${item.name}, ${where}, ${item.slot+1} of ${count}`
      +(item.organizer?`, in a ${String(item.organizer.type).replace('-',' ')}`:'')+(tall?', too tall for this spot':''));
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
    /* More than one row holds is the rows behind: everything is drawn
       smaller by the same amount, so each thing in the bin can be seen. */
    const room=Math.max(2,c.w-1.6);
    const total=inside.reduce((a,i)=>a+i.wFix,0);
    const k=Math.min(1,room/total);
    let x=c.cx-total*k/2;
    inside.forEach(i=>{
      placeItem(i, c.sf, x+i.wFix*k/2, { wIn:i.wFix*k, hIn:Math.max(1.2,i.hFix*Math.max(k,0.6)), lift:0, tall:false }, b);
      x+=i.wFix*k;
    });
  }
  /* What stands under a shelf riser: in the riser's own cell, below its
     top, and it goes where the riser goes. */
  function layoutUnder(u, ghost=null){
    const host=u.host, c=host.cell;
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
  function relayout(ghost=null){
    bins.forEach(nameBin);
    surfaces.forEach(sf=>layoutSurface(sf, ghost));
    unders.forEach(u=>layoutUnder(u, ghost));
    bins.forEach(layoutInside);
  }

  /* Each item's top and the side that faces the eye, so it reads as a solid
     thing on the shelf rather than a cut-out. Cans and bottles are round and
     keep their own shading. Repainted as the eye moves. */
  const ROUND=new Set(['can','bottle','produce']);
  function paintDepth(item){
    const el=item.el, g=el&&el.querySelector('.wv-depth');
    if(!g) return;
    if(!item.units||!item.base){ g.innerHTML=''; g.dataset.k=''; return; }
    const { cx, y, h }=item.base;
    const q=v=>Math.round(v*2)/2;
    const off=yy=>{ const [x0,y0]=project(cx, yy, ITEM_Z), [x1,y1]=project(cx, yy, ITEM_Z+ITEM_D); return [q(x1-x0), q(y1-y0)]; };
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
  let dragging=null, press=null, target=null, lastX=0, tilt=0, fullBin=null;
  const handlers={ onDrop:null, canDrop:null, onSelect:null, onSurfaceTap:null, announce:null, onBinFull:null };
  let selected=null;

  function surfaceAt(clientX, clientY, item){
    const r=stage.getBoundingClientRect();
    const xIn=minX+(clientX-r.left-ox)/s, yIn=maxY-(clientY-r.top-oy)/s;
    // Under a shelf riser, when the spot is free.
    if(!item.riserKind) for(const u of unders){
      if(!u.active||u.host===item) continue;
      if(xIn<u.bx0-0.5||xIn>u.bx1+0.5||yIn<u.y-0.5||yIn>u.y+u.gap) continue;
      const base=surfaceOf(u.index);
      if(handlers.canDrop&&base&&!handlers.canDrop(item, base)) break;
      if(!items.some(i=>i!==item&&i.sk===u.key)) return { index:u.index, key:u.key, slot:0, sf:base, under:u };
    }
    // Into a bin, over where it stood when the drag began, while it has room.
    fullBin=null;
    if(goesInBin(item)) for(const b of bins){
      const q=b.box0||b.el.getBoundingClientRect();
      if(clientX<q.left||clientX>q.right||clientY<q.top-8||clientY>q.bottom) continue;
      const base=surfaceByKey(b.sk);
      if(handlers.canDrop&&base&&!handlers.canDrop(item, base)) break;
      if(!holds(b,item)){ fullBin=b; break; }
      return { index:b.shelfIndex, key:`in:${b.id}`, slot:insideOf(b).filter(i=>i!==item).length, sf:base, into:b };
    }
    let bestSf=null, bestD=Infinity;
    surfaces.forEach(sf=>{
      if(handlers.canDrop&&!handlers.canDrop(item, sf)) return;
      const top=sf.y+(sf.kind==='door'?sf.gap:Math.min(sf.gap,H-sf.y));
      const dy=yIn<sf.y?sf.y-yIn:yIn>top?yIn-top:0;
      const dx=xIn<sf.x0?sf.x0-xIn:xIn>sf.x1?xIn-sf.x1:0;
      const d=dx*1.4+dy;
      if(d<bestD){ bestD=d; bestSf=sf; }
    });
    if(!bestSf) return null;
    const others=items.filter(i=>i!==item&&i.sk===bestSf.key).sort((a,b)=>a.slot-b.slot);
    // Before every neighbour whose middle is right of the hand.
    let slot=0, at=bestSf.x0;
    for(const o of others){
      if(xIn>at+o.wFix/2) slot++;
      at+=o.wFix+PACK_GAP;
    }
    return { index:bestSf.index, key:bestSf.key, slot, sf:bestSf };
  }

  function select(item, announce=true){
    if(selected&&selected!==item) selected.el.classList.remove('wv-selected');
    selected=item;
    if(item) item.el.classList.add('wv-selected');
    if(handlers.onSelect) handlers.onSelect(item, item?whereOf(item):'');
    if(item&&announce&&handlers.announce) handlers.announce(`${item.name}, on ${whereOf(item)}. The arrows move it.`);
  }
  const whereOf=item=>{
    const sf=surfaceOf(item.shelfIndex);
    const name=sf&&sf.row&&(sf.row.lv||sf.row.level)||'this level';
    const b=boxOf(item.sk);
    if(b) return `${name}, in ${b.name}`;
    return item.sk&&item.sk.startsWith('u:')?`${name}, under the riser`:/:r\d+$/.test(item.sk||'')?`${name}, added rack`:name;
  };

  function commit(item, key, slot){
    const into=boxOf(key);
    if(into){
      item.sk=key; item.shelfIndex=into.shelfIndex; item.slot=slot;
      relayout();
      return;
    }
    const sf=surfaceByKey(key), u=sf?null:underOf(key);
    if(!sf&&!u) return;
    const others=items.filter(i=>i!==item&&i.sk===key).sort((a,b)=>a.slot-b.slot);
    others.forEach((m,k)=>{ m.slot=k>=slot?k+1:k; });
    item.sk=key; item.shelfIndex=sf?sf.index:u.index; item.slot=slot;
    relayout();
  }

  /* Between choosing a product to add and tapping where it goes, a press
     anywhere on a level names that level (the inventory, viewer3d.js). */
  let picking=null, skipClick=false;
  function surfaceUnder(clientX, clientY){
    const r=stage.getBoundingClientRect();
    const xIn=minX+(clientX-r.left-ox)/s, yIn=maxY-(clientY-r.top-oy)/s;
    return surfaces.find(sf=>xIn>=sf.x0-1.5&&xIn<=sf.x1+1.5&&yIn>=sf.y-1.5&&yIn<=sf.y+(sf.kind==='door'?sf.gap:Math.min(sf.gap,H-sf.y)))||null;
  }
  function onDown(e){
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
      press.from={ key:item.sk, slot:item.slot };
      item.el.classList.add('wv-lifted');
      host.classList.add('wv-dragging');
      lastX=e.clientX;
      bins.forEach(b=>{ b.box0=b===item?null:b.el.getBoundingClientRect(); });
      if(selected&&selected!==item) select(null,false);
    }
    e.preventDefault();
    const r=stage.getBoundingClientRect();
    item.el.style.left=(e.clientX-r.left-press.dx)+'px';
    item.el.style.top=(e.clientY-r.top-press.dy)+'px';
    // It leans into the drag and settles when the hand stops.
    tilt=clamp(tilt*0.6+(e.clientX-lastX)*0.9,-14,14);
    lastX=e.clientX;
    if(!reduce) item.el.style.transform=`translateZ(0) scale(1.08) rotate(${(tilt*0.5).toFixed(1)}deg) perspective(400px) rotateY(${(-tilt).toFixed(1)}deg)`;
    lookAt(e.clientX, e.clientY);
    const next=surfaceAt(e.clientX, e.clientY, item);
    if(next&&(!target||next.key!==target.key||next.slot!==target.slot)){
      target=next;
      highlight=next.key;
      paint();
      // Going under a riser, the shelf keeps the gap the item left, so nothing shifts.
      bins.forEach(b=>b.el.classList.toggle('wv-into', next.into===b));
      relayout(next.under||next.into?{ key:press.from.key, slot:press.from.slot, w:item.wFix }:{ key:next.key, slot:next.slot, w:item.wFix });
    }
  }
  function onUp(e){
    if(!press||e.pointerId!==press.id) return;
    const item=press.item;
    const was=dragging;
    press=null;
    if(!was){ select(selected===item?null:item); return; }
    dragging=null;
    item.el.classList.remove('wv-lifted');
    host.classList.remove('wv-dragging');
    item.el.style.transform='';
    highlight=null;
    bins.forEach(b=>{ b.box0=null; b.el.classList.remove('wv-into'); });
    const to=target; target=null;
    if(to) commit(item, to.key, to.slot); else relayout();
    paint();
    lookHome();
    if(!reduce){ item.el.classList.remove('wv-settle'); void item.el.offsetWidth; item.el.classList.add('wv-settle'); }
    if(to&&handlers.onDrop) handlers.onDrop(item, to.sf);
    if(handlers.announce) handlers.announce(fullBin&&!(to&&to.into)?`${fullBin.name} is full, so ${item.name} is on ${whereOf(item)}.`
      :`${item.name} on ${whereOf(item)}, position ${item.slot+1}.`);
    if(fullBin&&!(to&&to.into)&&handlers.onBinFull) handlers.onBinFull(fullBin);
    fullBin=null;
  }
  function onCancel(e){
    if(!press||e.pointerId!==press.id) return;
    const item=press.item;
    const from=press.from;
    press=null;
    if(!dragging) return;
    dragging=null; target=null; highlight=null;
    bins.forEach(b=>{ b.box0=null; b.el.classList.remove('wv-into'); });
    item.el.classList.remove('wv-lifted'); host.classList.remove('wv-dragging');
    item.el.style.transform='';
    if(from) commit(item, from.key, from.slot); else relayout();
    paint();
  }
  /* A tap on a shelf, not on an item: the viewer opens that shelf's bar. */
  function onStageClick(e){
    if(skipClick){ skipClick=false; return; }
    if(e.target.closest('.wv-item')||picking) return;
    if(selected) select(null,false);
    if(!handlers.onSurfaceTap||readOnly||fridge) return;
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
    const order=surfaces;
    const here=surfaceByKey(item.sk)||surfaceOf(item.shelfIndex);
    let to=here;
    if(dShelf){
      let k=order.indexOf(here)+dShelf;
      while(order[k]&&handlers.canDrop&&!handlers.canDrop(item, order[k])) k+=dShelf;
      to=order[k];
      if(!to){ if(handlers.announce) handlers.announce(`Nothing ${dShelf<0?'above':'below'} ${whereOf(item)}.`); return; }
    }
    const others=items.filter(i=>i!==item&&i.sk===to.key);
    const slot=dShelf?others.length:clamp(item.slot+dSlot,0,others.length);
    if(!dShelf&&slot===item.slot&&item.sk===to.key){
      if(handlers.announce) handlers.announce(`${item.name} is already at the ${dSlot<0?'start':'end'} of ${whereOf(item)}.`);
      return;
    }
    commit(item, to.key, slot);
    if(!reduce){ item.el.classList.remove('wv-settle'); void item.el.offsetWidth; item.el.classList.add('wv-settle'); }
    if(handlers.onDrop) handlers.onDrop(item, to);
    if(handlers.onSelect) handlers.onSelect(item, whereOf(item));
    if(handlers.announce) handlers.announce(`${item.name} on ${whereOf(item)}, position ${slot+1} of ${others.length+1}.`);
    item.el.focus({ preventScroll:true });
  }

  setSize();

  const view={
    kind:'wall', host, items, organizers, surfaces, shelves:surfaces,
    unplacedOrganizerQty:unplaced, mountedElsewhere,
    placements(){
      return items.filter(i=>!i.container).map(i=>{
        const p={ itemId:i.id, shelfIndex:i.shelfIndex, slot:i.slot };
        const m=/:r(\d+)$/.exec(i.sk);
        if(boxOf(i.sk)) p.spot=i.sk;
        else if(i.sk.startsWith('u:')) p.spot=`under:${i.sk.slice(2)}`;
        else if(m) p.spot=`rack:${m[1]}`;
        return p;
      });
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
        mountEl(item);
        relayout();
        if(!reduce){ item.el.classList.add('wv-settle','wv-added'); setTimeout(()=>item.el&&item.el.classList.remove('wv-settle','wv-added'), 1600); }
        return item;
      },
      remove(id){
        const item=items.find(i=>i.id===id&&i.own);
        if(!item) return false;
        if(selected===item) select(null,false);
        items.splice(items.indexOf(item),1);
        item.el.remove(); els.delete(item);
        relayout();
        return true;
      },
    },
    /* The bins, as they are saved beside the placements. */
    containers(){ return bins.map(b=>({ id:b.id, label:b.label, shelfIndex:b.shelfIndex, slot:b.slot })); },
    bin:{
      add(surface){
        const sf=surface&&surface.rack==null?surface:surfaceOf(surface?surface.index:0);
        if(!sf) return null;
        const b=binItem({ id:`bin~${binSeq+1}`, label:'', shelfIndex:sf.index, slot:items.filter(i=>i.sk===sf.key).length });
        b.userData=b; b.itemId=b.id;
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
      put(itemId, id){
        const b=bins.find(q=>q.id===id), item=items.find(i=>i.id===itemId);
        if(!b||!item||!holds(b,item)) return false;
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
          nearby:items.filter(i=>i.sk===b.sk&&goesInBin(i)).sort((a,c)=>a.slot-c.slot).map(i=>({ id:i.id, name:i.name, fits:holds(b,i) })) };
      },
    },
    setSize,
    requestRender(){},
    setZoneLabels(on){ labelsOn=!!on; zoneEls.forEach(({el})=>{ el.hidden=!labelsOn; }); },
    spotlight(shelfIndex,on){ items.forEach(i=>{ if(i.shelfIndex===shelfIndex) i.el.classList.toggle('wv-spot',on); }); },
    /* What the drawing shows, as a string: the viewer compares it before and
       after a shelf edit to tell one the layout answered from one it did not. */
    signature(){ return surfaces.map(sf=>`${sf.index}:${sf.y.toFixed(2)}`).join('|'); },
    _attach(opts){ Object.assign(handlers, opts); },
    _pick(fn){ picking=fn||null; host.classList.toggle('wv-picking',!!picking); },
    _moveSelected:moveSelected,
    _select:select,
    _selected:()=>selected,
    dispose(){
      cancelAnimationFrame(raf);
      stage.removeEventListener('pointermove', onHover);
      host.innerHTML='';
      host.classList.remove('wv','wv-dragging','wv-compact','wv-picking');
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
  const detach=()=>{ view._attach({ onDrop:null, canDrop:null, onSelect:null, onSurfaceTap:null, announce:null, onBinFull:null }); };
  detach.moveSelected=(dShelf,dSlot)=>view._moveSelected(dShelf,dSlot);
  detach.clearSelection=()=>view._select(null,false);
  detach.selected=()=>view._selected();
  detach.pickSurface=fn=>view._pick(fn);
  return detach;
}
