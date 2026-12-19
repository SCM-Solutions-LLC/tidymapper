/* ============================================================
   The parts of a unit that is not plain shelves, laid out for the
   front-on wall view (js/wallView.js): where each row of the plan is,
   how much room it has, and what is drawn around it.

   Pure numbers, in inches, origin at the middle of the floor line: no
   DOM, node-testable. A bank of drawers and a bed follow their 3D
   builders (js/three/layouts/*.js) row for row. The mixed units below
   them (a closet, a counter, a sink cabinet, a workbench, an overhead
   rack) are laid out by what each row IS (its `surface`): the 3D
   builders stack those rows at the plan's heights whatever they are,
   which puts a closet's "left" rod over its "right" one.

   A slot is { index, kind, part, x, length, y, gap, depth }: `kind` is
   how things are held there ('shelf' they stand on, 'drawer' they lie
   in, 'rod' they hang from), `x` the middle of its run, `y` the bottom
   of its room and `gap` the room's height. A rod's slot also has
   `rodY`, the rod itself, at the top of its room.

   Around the slots: `fronts` (drawer boxes; one with no `index` is a
   drawer nothing is planned in), `boards`, `rods`, `open` (boxes seen
   into, going back) and `shapes` (plain rectangles, by class).
   ============================================================ */

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

/* A bank of drawers, top to bottom, under a top that things stand on when
   the plan's first row is that top (layouts/drawer-bank.js). */
function drawerBank({ setup, W, H, D, T, NSH, shelfYs, gapAbove, rowsByShelf }){
  const topRow=rowsByShelf.get(0);
  const hasTop=NSH>1&&!!topRow&&(topRow.surface==='worktop'||!topRow.surface);
  const usable=W-2*T-2;
  const slots=[], fronts=[];
  shelfYs.forEach((y,i)=>{
    if(i===0&&hasTop){
      slots.push({ index:i, kind:'shelf', part:'worktop', x:0, length:usable, y:H, gap:9, depth:D-T });
      return;
    }
    const h=Math.max(3,gapAbove[i]-1);
    slots.push({ index:i, kind:'drawer', part:'drawer', x:0, length:usable, y:y+0.4, gap:h-0.4, depth:Math.max(3,D-T-1) });
    fronts.push({ index:i, x:0, w:W-2*T-0.5, y, h });
  });
  return { look:setup==='toolchest'?'chest':'drawers', slots, fronts, top:hasTop?H+9:H, body:{ x0:-W/2, x1:W/2, y0:0, y1:H }, worktop:hasTop };
}

/* Drawers under a bed: side by side at one height, each as tall as the
   frame less its rails and as deep as the bed (layouts/under-bed.js). */
function underBed({ W, H, D, T, NSH }){
  const frameH=clamp(H*0.72,7,12);
  const mattressH=clamp(H-frameH+2,3,6);
  const count=Math.max(1,NSH);
  const bayW=W/count;
  const slots=[], fronts=[];
  for(let i=0;i<count;i++){
    const x=-W/2+bayW*(i+0.5);
    slots.push({ index:i, kind:'drawer', part:'drawer', x, length:bayW-2, y:T+0.4, gap:frameH-1.9, depth:Math.max(3,D-2) });
    fronts.push({ index:i, x, w:bayW-1.2, y:T, h:frameH-1.5 });
  }
  return { look:'bed', slots, fronts, top:frameH+mattressH, body:{ x0:-W/2, x1:W/2, y0:0, y1:frameH }, mattress:{ y0:frameH, y1:frameH+mattressH } };
}

/* What a row is, by its surface; a row with none takes `fallback`. */
function rolesOf({ NSH, rowOf, rowsByShelf }, fallback){
  const at=rowOf||(j=>j);
  return [...Array(NSH).keys()].map(j=>{
    const index=at(j), row=rowsByShelf.get(index)||null;
    return { j, index, s:(row&&row.surface)||fallback(j) };
  });
}
const DRAWER_H=7;

/* A closet: shelves across the top, the rod under them, the floor under
   the clothes. Each rod row is a stretch of the one rod, side by side,
   which is what "Hanging rod: left" and "right" are. A built-in adds a
   column of open shelves at the left and a bank of drawers under the
   clothes at the right. */
function closet(geo){
  const { type, W, H, D, T, NSH, shelfYs }=geo;
  const system=type==='closet-system';
  const rows=rolesOf(geo, j=>j===0?'shelf':j===NSH-1?'floor':'rod');
  const firstRod=rows.findIndex(r=>r.s==='rod');
  const rodRows=rows.filter(r=>r.s==='rod');
  const drawerRows=rows.filter(r=>r.s==='drawer');
  const floorRows=rows.filter(r=>r.s==='floor');
  const shelfRows=rows.filter(r=>r.s!=='rod'&&r.s!=='drawer'&&r.s!=='floor');
  const tops=firstRod<0?shelfRows:shelfRows.filter(r=>r.j<firstRod);
  const mids=shelfRows.filter(r=>!tops.includes(r));
  const ix0=-W/2+T, ix1=W/2-T;
  const slots=[], fronts=[], boards=[], rods=[], shapes=[];
  /* The lowest top shelf where the plan has it, when that is a place a
     closet shelf can be; the rest of them evenly up to the ceiling. */
  const given=tops.length?shelfYs[tops[tops.length-1].j]:NaN;
  const baseTop=!rodRows.length&&!tops.length?H-T
    :Number.isFinite(given)&&given>=H*0.55&&given<=H-T-8?given:Math.max(H*0.55,H-T-12);
  const shelfD=Math.min(D-T,14);
  const topStep=tops.length?(H-T-baseTop)/tops.length:0;
  tops.forEach((r,k)=>{
    const y=baseTop+(tops.length-1-k)*topStep;
    slots.push({ index:r.index, kind:'shelf', part:'shelf', x:0, length:ix1-ix0-2, y, gap:topStep, depth:shelfD });
    boards.push({ x0:ix0, x1:ix1, y, depth:shelfD });
  });
  /* Open shelves: a column at the left, floor to the top shelf. */
  const colW=mids.length?clamp(W*0.38,14,28):0;
  if(colW){
    const step=(baseTop-T-T)/mids.length;
    mids.forEach((r,k)=>{
      const y=T+(mids.length-1-k)*step;
      slots.push({ index:r.index, kind:'shelf', part:k===mids.length-1?'floor':'shelf', x:ix0+colW/2, length:colW-1.5, y, gap:Math.min(step,30), depth:D-T });
      if(k<mids.length-1) boards.push({ x0:ix0, x1:ix0+colW, y, depth:D-T });
    });
    shapes.push({ cls:'wv-panel', x0:ix0+colW, x1:ix0+colW+T, y0:T, y1:baseTop-T });
  }
  const hx0=colW?ix0+colW+T:ix0, hx1=ix1;
  /* The drawers: under the clothes at the right. A built-in has them
     whether or not the plan names a drawer row (layouts/closet-system.js). */
  const nFronts=drawerRows.length||(system?3:0);
  const bankW=nFronts?Math.min((hx1-hx0)*0.4,26):0;
  const frontH=nFronts?Math.min(DRAWER_H+1,(Math.min(H*0.3,25))/nFronts+(drawerRows.length?2:0)):0;
  const bankTop=T+nFronts*frontH;
  for(let k=0;k<nFronts;k++){
    const r=drawerRows[k]||null, y=T+(nFronts-1-k)*frontH;
    fronts.push({ index:r?r.index:null, x:hx1-bankW/2, w:bankW-0.6, y, h:frontH-0.4 });
    if(r) slots.push({ index:r.index, kind:'drawer', part:'drawer', x:hx1-bankW/2, length:bankW-2.6, y:y+0.4, gap:frontH-0.8, depth:Math.max(3,D-T-1) });
  }
  if(nFronts) shapes.push({ cls:'wv-panel', x0:hx1-bankW-T, x1:hx1-bankW, y0:T, y1:bankTop }, { cls:'wv-panel', x0:hx1-bankW-T, x1:hx1, y0:bankTop, y1:bankTop+T });
  /* The rod, three inches under the shelf, and as much room under it as
     the longest thing hung needs, clear of the drawers and the floor's
     own things. */
  const rodY=baseTop-3;
  const under=Math.max(floorRows.length?T+9:T+1, nFronts?bankTop+T+1:0);
  const hang=clamp(rodY-under,8,30);
  if(rodRows.length){
    const each=(hx1-hx0-2-(rodRows.length-1))/rodRows.length;
    rodRows.forEach((r,k)=>{
      const x=hx0+1+k*(each+1)+each/2;
      slots.push({ index:r.index, kind:'rod', part:'rod', x, length:each, y:rodY-hang, gap:hang, rodY, depth:Math.min(D-T,22) });
    });
    rods.push({ x0:hx0, x1:hx1, y:rodY, marks:rodRows.slice(1).map((r,k)=>hx0+1+(k+1)*(each+1)-0.5) });
  }
  /* The floor: under the clothes, beside the drawers. */
  if(floorRows.length){
    const fx0=hx0+1, fx1=hx1-(nFronts?bankW+T:0)-1;
    const each=(fx1-fx0-(floorRows.length-1))/floorRows.length;
    const room=rodRows.length?clamp(rodY-hang-T,6,24):baseTop-T-T;
    floorRows.forEach((r,k)=>{
      slots.push({ index:r.index, kind:'shelf', part:'floor', x:fx0+k*(each+1)+each/2, length:each, y:T, gap:room, depth:D-T });
    });
  }
  return { look:'closet', slots, fronts, boards, rods, shapes, top:H, body:{ x0:-W/2, x1:W/2, y0:0, y1:H },
    open:[{ x0:-W/2, x1:W/2, y0:0, y1:H, depth:D }] };
}

/* A counter with cabinets over it: the uppers hung on the wall, the
   counter's top to stand things on, drawers under the top and the lower
   cabinet under those. A row is an upper shelf when it comes before the
   counter's own row, or, in a plan with no such row, when the plan has
   it above counter height (layouts/counter.js). */
function counter(geo){
  const { W, H, D, T, shelfYs }=geo;
  const rows=rolesOf(geo, ()=>'shelf');
  const tall=H>=60;
  const counterY=tall?36:H*0.55;
  const upB=tall?Math.min(54,H-18):counterY+Math.min(10,(H-counterY)*0.35);
  const topJ=rows.findIndex(r=>r.s==='worktop');
  const tops=rows.filter(r=>r.s==='worktop');
  const drawerRows=rows.filter(r=>r.s==='drawer');
  const rest=rows.filter(r=>r.s!=='worktop'&&r.s!=='drawer');
  const isUpper=r=>topJ>=0?r.j<topJ:shelfYs[r.j]>=H*0.55;
  const uppers=rest.filter(isUpper), lowers=rest.filter(r=>!isUpper(r));
  const ix0=-W/2+T, ix1=W/2-T, len=ix1-ix0-2, slab=1.5;
  const upD=clamp(D*0.6,6,13);
  const slots=[], fronts=[], boards=[], shapes=[], open=[];
  if(uppers.length){
    const step=(H-T-upB-T)/uppers.length;
    uppers.forEach((r,k)=>{
      const y=upB+T+(uppers.length-1-k)*step;
      slots.push({ index:r.index, kind:'shelf', part:k===uppers.length-1?'floor':'shelf', x:0, length:len, y, gap:step, depth:upD });
      if(k<uppers.length-1) boards.push({ x0:ix0, x1:ix1, y, depth:upD });
    });
    open.push({ x0:-W/2, x1:W/2, y0:upB, y1:H, depth:upD+T });
  }
  const each=(ix1-ix0-2-(tops.length-1))/Math.max(1,tops.length);
  tops.forEach((r,k)=>{
    slots.push({ index:r.index, kind:'shelf', part:'worktop', x:ix0+1+k*(each+1)+each/2, length:each, y:counterY,
      gap:uppers.length?upB-counterY-0.5:Math.min(18,H-counterY), depth:D-1 });
  });
  const under=counterY-slab;
  const frontH=drawerRows.length?Math.min(DRAWER_H,(under-T-(lowers.length?10:0))/drawerRows.length):0;
  drawerRows.forEach((r,k)=>{
    const y=under-(k+1)*frontH;
    fronts.push({ index:r.index, x:0, w:ix1-ix0-0.5, y, h:frontH-0.4 });
    slots.push({ index:r.index, kind:'drawer', part:'drawer', x:0, length:len, y:y+0.4, gap:frontH-0.8, depth:Math.max(3,D-T-1) });
  });
  const lowTop=under-drawerRows.length*frontH-(drawerRows.length?0.4:0);
  if(lowers.length){
    const step=(lowTop-T)/lowers.length;
    lowers.forEach((r,k)=>{
      const y=T+(lowers.length-1-k)*step;
      slots.push({ index:r.index, kind:'shelf', part:k===lowers.length-1?'floor':'shelf', x:0, length:len, y, gap:step, depth:D-T });
      if(k<lowers.length-1) boards.push({ x0:ix0, x1:ix1, y, depth:D-T });
    });
  }
  open.push({ x0:-W/2, x1:W/2, y0:0, y1:lowTop+(drawerRows.length?0:T), depth:D });
  shapes.push({ cls:'wv-worktop', x0:-W/2-0.8, x1:W/2+0.8, y0:under, y1:counterY, rx:2 });
  return { look:'counter', slots, fronts, boards, rods:[], shapes, open, top:uppers.length?H:Math.max(counterY+12,H), body:{ x0:-W/2, x1:W/2, y0:0, y1:under } };
}

/* The cabinet under a sink: the basin over it and the cupboard with the
   trap in the way, a shelf part way up and the floor. A vanity with
   drawers has them down its right side; a plain sink cabinet has none, so
   a row the plan calls a drawer is one more level of the cupboard there
   (layouts/under-sink.js). */
function underSink(geo){
  const { setup, W, H, D, T, NSH }=geo;
  const rows=rolesOf(geo, j=>j===NSH-1?'floor':'shelf').map(r=>r.s==='drawer'&&setup!=='vanitydr'?{ ...r, s:'shelf' }:r);
  const drawerRows=rows.filter(r=>r.s==='drawer');
  const rest=rows.filter(r=>r.s!=='drawer');
  const ix0=-W/2+T, ix1=W/2-T, slab=1.5, under=H-slab;
  const slots=[], fronts=[], boards=[], shapes=[];
  const colW=drawerRows.length&&rest.length?(ix1-ix0)*0.36:drawerRows.length?ix1-ix0:0;
  const frontH=drawerRows.length?Math.min(DRAWER_H+1,(under-T)/drawerRows.length):0;
  drawerRows.forEach((r,k)=>{
    const y=under-(k+1)*frontH, x=ix1-colW/2;
    fronts.push({ index:r.index, x, w:colW-0.6, y, h:frontH-0.4 });
    slots.push({ index:r.index, kind:'drawer', part:'drawer', x, length:colW-2.6, y:y+0.4, gap:frontH-0.8, depth:Math.max(3,D-T-1) });
  });
  /* Under the planned drawers the stack goes on down to the floor, shut. */
  const spare=under-drawerRows.length*frontH-T;
  if(drawerRows.length&&spare>3) fronts.push({ index:null, x:ix1-colW/2, w:colW-0.6, y:T, h:spare-0.4 });
  const cx1=colW?ix1-colW-T:ix1;
  if(colW&&rest.length) shapes.push({ cls:'wv-panel', x0:cx1, x1:cx1+T, y0:T, y1:under });
  if(rest.length){
    /* The trap comes down in the middle of the cupboard, behind its things. */
    const px=(ix0+cx1)/2, bend=T+(under-T)*0.45;
    shapes.push({ cls:'wv-pipe', x0:px-0.8, x1:px+0.8, y0:bend, y1:under-3 },
      { cls:'wv-pipe wv-pipe-trap', x0:px-0.8, x1:px+3.6, y0:bend-2.6, y1:bend, rx:2 },
      { cls:'wv-basin-under', x0:px-Math.min(9,(cx1-ix0)*0.36), x1:px+Math.min(9,(cx1-ix0)*0.36), y0:under-3.4, y1:under, rx:2 });
    const step=(under-T)/rest.length;
    rest.forEach((r,k)=>{
      const y=T+(rest.length-1-k)*step, floor=k===rest.length-1;
      slots.push({ index:r.index, kind:'shelf', part:floor?'floor':'shelf', x:(ix0+cx1)/2, length:cx1-ix0-2, y,
        gap:step, depth:floor?D-T:Math.max(4,(D-T)*0.6) });
      if(!floor) boards.push({ x0:ix0, x1:cx1, y, depth:(D-T)*0.6 });
    });
  }
  const bx=rest.length?(ix0+cx1)/2:0, bw=Math.min(W*0.5,22);
  shapes.push({ cls:'wv-worktop', x0:-W/2-1, x1:W/2+1, y0:under, y1:H, rx:2 },
    { cls:'wv-basin', x0:bx-bw/2, x1:bx+bw/2, y0:H, y1:H+1.5, rx:3 },
    { cls:'wv-tap', x0:bx-0.5, x1:bx+0.5, y0:H+1.5, y1:H+6 }, { cls:'wv-tap', x0:bx-0.5, x1:bx+3.2, y0:H+5.2, y1:H+6, rx:1 });
  return { look:'sink', slots, fronts, boards, rods:[], shapes, top:H+6.5, body:{ x0:-W/2, x1:W/2, y0:0, y1:under },
    open:rest.length?[{ x0:-W/2, x1:cx1+T, y0:0, y1:under, depth:D }]:[] };
}

/* A workbench against a wall: the wall's rows over the bench (a shelf,
   then the pegboard's rail), the bench top, drawers under it at the right
   and what is kept below, on a low shelf and the floor. */
function workbench(geo){
  const { W, H, D, T, shelfYs }=geo;
  const rows=rolesOf(geo, ()=>'shelf');
  const benchY=clamp(H*0.5,30,38), slab=1.5, under=benchY-slab;
  const topJ=rows.findIndex(r=>r.s==='worktop');
  const tops=rows.filter(r=>r.s==='worktop');
  const drawerRows=rows.filter(r=>r.s==='drawer');
  const rest=rows.filter(r=>r.s!=='worktop'&&r.s!=='drawer');
  const onWall=r=>r.s==='pegboard'||(r.s!=='floor'&&(topJ>=0?r.j<topJ:shelfYs[r.j]>=H*0.5));
  /* The shelf is over the pegboard, whichever the plan lists first. */
  const wall=rest.filter(onWall).sort((a,b)=>(a.s==='pegboard')-(b.s==='pegboard')||a.j-b.j);
  const below=rest.filter(r=>!onWall(r));
  const x0=-W/2+1, x1=W/2-1, leg=1.6;
  const slots=[], fronts=[], boards=[], shapes=[];
  shapes.push({ cls:'wv-pegboard', x0:-W/2, x1:W/2, y0:benchY, y1:H, rx:2 });
  const wallBase=benchY+(tops.length?13:2);
  if(wall.length){
    const step=(H-1-wallBase)/wall.length;
    wall.forEach((r,k)=>{
      const y=wallBase+(wall.length-1-k)*step, peg=r.s==='pegboard';
      slots.push({ index:r.index, kind:'shelf', part:peg?'peg':'shelf', x:0, length:x1-x0, y, gap:step-0.6, depth:peg?4:Math.min(D*0.4,10) });
      boards.push({ x0, x1, y, depth:peg?2:Math.min(D*0.4,10), cls:peg?'wv-rail':'' });
    });
  }
  const each=(x1-x0-(tops.length-1))/Math.max(1,tops.length);
  tops.forEach((r,k)=>{
    slots.push({ index:r.index, kind:'shelf', part:'worktop', x:x0+k*(each+1)+each/2, length:each, y:benchY, gap:12, depth:D-1 });
  });
  const lx0=-W/2+leg+1.5, lx1=W/2-leg-1.5;
  const bankW=drawerRows.length?(lx1-lx0)*0.4:0;
  const frontH=drawerRows.length?Math.min(DRAWER_H,(under-8)/drawerRows.length):0;
  drawerRows.forEach((r,k)=>{
    const y=under-(k+1)*frontH, x=lx1-bankW/2;
    fronts.push({ index:r.index, x, w:bankW-0.6, y, h:frontH-0.4 });
    slots.push({ index:r.index, kind:'drawer', part:'drawer', x, length:bankW-2.6, y:y+0.4, gap:frontH-0.8, depth:Math.max(3,D-T-1) });
  });
  if(below.length){
    const bx1=drawerRows.length?lx1-bankW-1:lx1;
    const step=(under-1)/below.length;
    below.forEach((r,k)=>{
      const floor=k===below.length-1, y=floor?0.3:(below.length-1-k)*step;
      slots.push({ index:r.index, kind:'shelf', part:floor?'floor':'shelf', x:(lx0+bx1)/2, length:bx1-lx0, y, gap:step-(floor?0.5:1), depth:D-1 });
      if(!floor) boards.push({ x0:lx0-1.5, x1:bx1+(drawerRows.length?0:1.5), y, depth:D-1 });
    });
  }
  shapes.push({ cls:'wv-leg', x0:-W/2+0.6, x1:-W/2+0.6+leg, y0:0, y1:under }, { cls:'wv-leg', x0:W/2-0.6-leg, x1:W/2-0.6, y0:0, y1:under },
    { cls:'wv-worktop wv-worktop-bench', x0:-W/2-0.6, x1:W/2+0.6, y0:under, y1:benchY, rx:2 });
  return { look:'bench', slots, fronts, boards, rods:[], shapes, top:H, body:{ x0:-W/2, x1:W/2, y0:0, y1:benchY }, ground:true };
}

/* A rack hung from the ceiling. Its height is the drop from the ceiling
   to its deck, and its rows are parts of that one deck from the front
   edge back (layouts/garage.js). Each is drawn a step up and in from the
   one before it, the way the back of a deck is seen over its front. */
function overheadRack(geo){
  const { W, H, D, T, NSH }=geo;
  const rows=rolesOf(geo, ()=>'shelf');
  const drop=clamp(H,12,40);
  const n=Math.max(1,NSH);
  const step=Math.min(5,(drop-6)/n), inset=Math.min(2,W*0.03);
  const slots=[], boards=[], shapes=[];
  rows.forEach((r,k)=>{
    const y=T+k*step, half=W/2-1-k*inset;
    slots.push({ index:r.index, kind:'shelf', part:'deck', x:0, length:half*2, y, gap:Math.max(4,drop-k*step-1), depth:Math.max(4,D/n) });
    if(k) boards.push({ x0:-half-1, x1:half+1, y, depth:1, cls:'wv-deck-back' });
  });
  for(const sx of [-1,1]) shapes.push({ cls:'wv-strut', x0:sx*(W/2-0.5)-0.5, x1:sx*(W/2-0.5)+0.5, y0:T, y1:drop+T });
  shapes.push({ cls:'wv-ceiling', x0:-W/2-1.2, x1:W/2+1.2, y0:drop+T, y1:drop+T+1.2 }, { cls:'wv-deck-slab', x0:-W/2, x1:W/2, y0:0, y1:T, rx:1 });
  return { look:'overhead', slots, fronts:[], boards, rods:[], shapes, top:drop+T+1.2, body:{ x0:-W/2, x1:W/2, y0:0, y1:T }, hung:true };
}

const PLANS={ 'drawer-bank':drawerBank, 'under-bed':underBed, 'closet-rod':closet, 'closet-system':closet,
  'counter':counter, 'under-sink':underSink, 'workbench':workbench, 'overhead-rack':overheadRack };

/* The layouts drawn from parts. Plain shelves, a cabinet and a garage rack
   are boards on one wall and a fridge has its own plan
   (js/three/fridgePlan.js); the wall view draws those itself. */
export const PART_LAYOUTS=Object.keys(PLANS);

export function wallParts(type, geo){
  const plan=PLANS[type];
  return plan?plan({ ...geo, type }):null;
}
