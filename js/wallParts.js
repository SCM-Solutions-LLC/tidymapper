/* ============================================================
   The parts of a unit that is not plain shelves, laid out for the
   front-on wall view (js/wallView.js): where each row of the plan is,
   how much room it has, and what is drawn around it.

   Pure numbers, in inches, origin at the middle of the floor line: no
   DOM, node-testable. Each layout follows its 3D builder
   (js/three/layouts/*.js), so a row is the same place and the same
   room in both views.

   A slot is { index, kind, part, x, length, y, gap, depth }: `kind` is
   how things stand there ('shelf' on a top, 'drawer' inside a box),
   `x` the middle of its run and `y` what things stand on.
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

const PLANS={ 'drawer-bank':drawerBank, 'under-bed':underBed };

/* The layouts drawn from parts. Plain shelves, a cabinet and a garage rack
   are boards on one wall and a fridge has its own plan
   (js/three/fridgePlan.js); the wall view draws those itself. */
export const PART_LAYOUTS=Object.keys(PLANS);

export function wallParts(type, geo){
  const plan=PLANS[type];
  return plan?plan(geo):null;
}
