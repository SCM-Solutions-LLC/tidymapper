/* How one shelf's things stand side by side, and how an organizer's own
   things stand inside it. Pure arithmetic in inches, no three.js.

   The drawing used to give every item an equal cell and centre every
   purchased organizer on the middle of the shelf, whatever else stood there.
   The sample pantry's snack shelf drew two clear bins and a riser through
   each other, with the snacks standing in the bins' walls. Here every entry
   on a shelf has a width of its own, the widths are packed along the shelf,
   and nothing is drawn where something else is. */

export const PACK_GAP=1;

/* The narrowest an organizer with no product chosen may be drawn. A plan's
   maxDims is the largest that fits, not a size: any catalog product down to
   about these widths answers it. A chosen product keeps its own width. */
export const MIN_ORGANIZER_W={ 'clear-bin':6.5, tray:9, basket:8, divider:9, turntable:9, riser:11, 'door-rack':12, 'hook-rack':10 };

/* Things that keep their sizes give up air before they are said not to fit. */
const TIGHT_GAP=0.1;

const widthOf=c=>c.on!=null?0:c.organizer?c.across*c.unitW+(c.across-1)*c.gap:c.units*c.unitW+(c.units-1)*c.gap;

/**
 * @param {Array<{unitW:number, units?:number, gap?:number, organizer?:{type:string,qty:number,minW?:number,levels?:number,shares?:boolean}|null}>} entries in slot order
 * @param {number} usable inches of shelf
 *   An organizer that says how it stands (`across`, `high`) keeps that.
 * @param {{gap?:number, keep?:boolean}} [opts] `keep`: every size is settled, so nothing
 *   is made smaller, fewer or restacked. What does not fit then overlaps evenly
 *   along the shelf, and each column says by how many inches it is `over`.
 * @returns columns in the same order: centre, width, and how each is drawn.
 *   organizers: across x high; bare things: units. `on` is the index of the
 *   riser a bare thing stands on, when the shelf has no room beside it.
 */
export function packShelf(entries,usable,{ gap=PACK_GAP, keep=false }={}){
  const cols=entries.map(e=>({
    organizer:e.organizer||null, unitW:e.unitW, gap:e.gap==null?gap:e.gap,
    units:Math.max(1,e.units||1), on:null,
    across:e.organizer?Math.max(1,e.organizer.across||e.organizer.qty):0, high:e.organizer&&e.organizer.high||1,
  }));
  const standing=()=>cols.filter(c=>c.on==null);
  const total=()=>standing().reduce((n,c)=>n+widthOf(c),0)+gap*Math.max(0,standing().length-1);
  const over=()=>total()-usable>1e-6;
  if(keep) return packKept(cols,usable,gap,over);

  // 1. Fewer copies of a loose thing. They stand for "several", not a count.
  while(over()){
    const c=cols.filter(k=>!k.organizer&&k.units>1).sort((a,b)=>b.units-a.units)[0];
    if(!c) break;
    c.units--;
  }
  // 2. Bins that stack, stacked.
  for(const c of cols){
    if(!over()) break;
    const levels=c.organizer&&c.organizer.levels||1;
    if(!c.organizer||c.across<2||levels<2) continue;
    c.high=Math.min(levels,c.organizer.qty);
    c.across=Math.ceil(c.organizer.qty/c.high);
  }
  // 3. Organizers nobody has picked a product for, toward the narrow end.
  if(over()){
    const slack=cols.map(c=>c.organizer?Math.max(0,c.unitW-(c.organizer.minW||c.unitW))*c.across:0);
    const room=slack.reduce((a,b)=>a+b,0);
    if(room>0){
      const share=Math.min(1,(total()-usable)/room);
      cols.forEach((c,i)=>{ if(slack[i]) c.unitW-=slack[i]*share/c.across; });
    }
  }
  // 4. A loose thing beside a shelf riser goes up on it.
  if(over()){
    for(let i=0;i<cols.length&&over();i++){
      if(cols[i].organizer) continue;
      const host=[i-1,i+1].find(j=>cols[j]&&cols[j].organizer&&cols[j].organizer.shares&&!cols.some(c=>c.on===j));
      if(host!=null) cols[i].on=host;
    }
  }
  // 5. Fewer of an organizer drawn than are on the list.
  while(over()){
    const c=cols.filter(k=>k.organizer&&k.across>1).sort((a,b)=>b.across-a.across)[0];
    if(!c) break;
    c.across--;
  }
  // 6. More than the shelf holds, whatever is done: all of it a little smaller.
  const squeeze=over()?usable/total():1;
  if(squeeze<1) cols.forEach(c=>{ c.unitW*=squeeze; c.gap*=squeeze; });
  const g=gap*squeeze;

  const list=standing();
  const used=list.reduce((n,c)=>n+widthOf(c),0)+g*Math.max(0,list.length-1);
  const air=Math.max(0,usable-used)/Math.max(1,list.length);
  let x=-usable/2+air/2;
  for(const c of list){
    c.width=widthOf(c);
    c.center=x+c.width/2;
    x+=c.width+g+air;
  }
  /* Those up on a riser share its top with what it already held, in slot
     order: each gets an equal part of the board. */
  cols.forEach((c,j)=>{
    const guests=cols.map((k,i)=>i).filter(i=>cols[i].on===j);
    if(!guests.length) return;
    const order=[...guests,j].sort((a,b)=>a-b);
    const part=c.width/order.length;
    order.forEach((i,n)=>{
      const mid=c.center-c.width/2+part*(n+0.5);
      if(i===j) c.top={ center:mid, width:part };
      else Object.assign(cols[i],{ center:mid, width:part, unitW:Math.min(cols[i].unitW,part-0.4) });
    });
  });
  cols.forEach(c=>{ c.squeezed=squeeze<1; });
  return cols;
}

/* The same row when everything in it already has its size: first a loose thing
   goes back up on the riser that has a place for it, then the air between
   things closes up, and only then is the shelf too full. */
function packKept(cols,usable,gap,over){
  for(let i=0;i<cols.length&&over();i++){
    if(cols[i].organizer) continue;
    const host=[i-1,i+1].find(j=>cols[j]&&cols[j].organizer&&!cols.some(c=>c.on===j)&&widthOf(cols[i])<=(cols[j].organizer.free||0));
    if(host!=null) cols[i].on=host;
  }
  const list=cols.filter(c=>c.on==null);
  const wide=list.reduce((n,c)=>n+widthOf(c),0), between=Math.max(0,list.length-1);
  const least=wide+TIGHT_GAP*between, by=least-usable>0.05?least-usable:0;
  const g=between?Math.min(gap,Math.max(TIGHT_GAP,(usable-wide)/between)):0;
  const air=by?0:Math.max(0,usable-wide-g*between)/Math.max(1,list.length);
  /* Too full: the first and the last stay on the shelf, and what is between
     them closes over itself by the same share everywhere. */
  const first=list.length?widthOf(list[0])/2:0, last=list.length?widthOf(list[list.length-1])/2:0;
  const share=by?Math.max(0,usable-first-last)/Math.max(1e-6,least-first-last):1;
  let x=0;
  for(const c of list){
    c.width=widthOf(c);
    c.center=by?(list.length>1?-usable/2+first+(x+c.width/2-first)*share:0):-usable/2+air/2+x+c.width/2;
    x+=c.width+g+air;
  }
  cols.forEach((c,j)=>{
    const guest=cols.find(k=>k.on===j);
    if(!guest) return;
    const part=c.width/2, before=cols.indexOf(guest)<j?-1:1;
    c.top={ center:c.center-before*part/2, width:part };
    Object.assign(guest,{ center:c.center+before*part/2, width:part });
  });
  cols.forEach(c=>{ c.over=by; c.squeezed=by>0; });
  return cols;
}

/**
 * A row that is too long for its shelf, stood two deep. Going along the
 * shelf, each thing takes the front or the back, whichever lets it start
 * sooner; two that are together deeper than the shelf cannot share a place.
 * @param {Array<{width:number, deep:number, back?:boolean}>} cols in slot order; `back`: its owner wants it behind
 * @param {number} usable inches of shelf
 * @param {number} depth inches from its front edge to its back
 * @returns {number} inches it is still too long by. Each column is given its
 *   `center` and its `rank` (1 is the back).
 */
export function twoDeep(cols,usable,depth,gap=TIGHT_GAP){
  const placed=[[],[]];
  const startIn=(c,rank)=>Math.max(0,...placed[rank].map(p=>p.b+gap),...placed[1-rank].filter(p=>p.deep+c.deep>depth).map(p=>p.b+gap));
  let end=0;
  for(const c of cols){
    const front=startIn(c,0), behind=startIn(c,1);
    c.rank=c.back||behind<front-1e-6?1:0;
    const a=c.rank?behind:front;
    c.center=a+c.width/2;
    placed[c.rank].push({ b:a+c.width, deep:c.deep });
    end=Math.max(end,a+c.width);
  }
  const by=end-usable>0.05?end-usable:0;
  const lo=Math.min(...cols.map(c=>c.center)), hi=Math.max(...cols.map(c=>c.center));
  const first=lo, last=end-hi, share=by&&hi>lo?Math.max(0,usable-first-last)/(hi-lo):1;
  cols.forEach(c=>{ c.center=by?-usable/2+first+(c.center-lo)*share:c.center-end/2; });
  return by;
}

/* Which place in the row a thing dropped at `offset` takes: after everything
   whose middle is to its left. `centers` is the row as packed without it, so
   the answer does not change as the others move aside to make room. */
export function slotForOffset(centers,offset){
  let slot=0;
  while(slot<centers.length&&centers[slot]<offset) slot++;
  return slot;
}

/* ---------- inside an organizer ---------- */

/* A representative packet, jar or tin at its own size, not at the size of a
   whole category standing alone on a shelf. */
const CONTENT_W={ bottle:2.7, can:2.9, food:4, container:4, linen:5, produce:3, 'small-item':3, tool:2.4, shoe:4.4, dish:5, garment:6 };
const CONTENT_D={ bottle:2.7, can:2.9, food:2.6, container:4.4, linen:6, produce:3, 'small-item':3, tool:1.6, shoe:7, dish:2, garment:1.2 };
const SIZE_K={ s:0.88, m:1, l:1.3 };
const MOST=9;

/**
 * Where the things in one organizer stand, relative to the middle of its
 * column on the shelf: x along it, y the height each one's foot is at,
 * z toward the viewer. The first is the one a hand picks up.
 */
export function contentsOf({ type, tall=false, tierY=null, tiers=3, w, h, d, floor=0, across=1, high=1, pitch=0, kind, size='m', baseH=6, maxH=99, top=null, want=0, by=1 }){
  // Asked for more things than stand there full size, they are drawn smaller.
  if(want){
    let best=[];
    for(const less of [1,0.85,0.7,0.55]){
      const spots=contentsOf({ type,tall,tierY,tiers,w,h,d,floor,across,high,pitch,kind,size,baseH:baseH*less,maxH,top,by:less });
      if(spots.length>best.length) best=spots;
      if(best.length>=want) break;
    }
    /* More than stands in it at all, because its owner said so: heaped. */
    const layer=best.length, lift=Math.max(...best.map(s=>s.h))*0.8;
    while(best.length<want){
      const k=best.length, under=best[k%layer], up=Math.floor(k/layer);
      best.push({ ...under, x:under.x+(up%2?0.5:-0.5), y:under.y+up*lift });
    }
    return best;
  }
  const k=(SIZE_K[size]||1)*by;
  let cw=(CONTENT_W[kind]||4)*k, cd=(CONTENT_D[kind]||4)*k;
  const out=[];
  const fit=(room,each,most)=>Math.max(1,Math.min(most,Math.floor((room+0.25)/(each+0.25))));

  if(type==='turntable'){
    const R=w/2-0.35;
    cw=Math.min(cw,R*0.95); cd=Math.min(cd,cw*1.2);
    const rr=R-Math.max(cw,cd)/2;
    const n=rr<cw*0.6?1:Math.max(1,Math.min(5,Math.floor(2*Math.PI*rr/(cw*1.22))));
    for(let i=0;i<n;i++){
      const a=i/n*Math.PI*2;
      out.push({ x:n===1?0:Math.sin(a)*rr, y:floor, z:n===1?0:Math.cos(a)*rr, w:cw, h:Math.min(baseH,maxH-floor), d:cd });
    }
    return out;
  }
  if(type==='riser'&&tierY){
    cw=Math.min(cw,w-0.8);
    const n=fit(w-0.8,cw,4), stepD=d/tiers;
    const head=tall?tierY(1)-tierY(0)-0.9:Infinity;
    for(let t=0;t<tiers;t++) for(let i=0;i<n&&out.length<12;i++){
      out.push({
        x:(i-(n-1)/2)*Math.min(cw+0.35,(w-0.8)/n), y:tierY(t),
        z:tall?d/2-0.5-cd/2:d/2-stepD*(t+0.5),
        w:cw, h:Math.max(1.2,Math.min(baseH*0.8,head,maxH-tierY(t))), d:Math.min(cd,tall?d-1:stepD-0.2),
      });
    }
    return out;
  }
  if(type==='riser'){
    const room=(top?top.width:w)-0.5, mid=top?top.center:0;
    cw=Math.min(cw*1.05,room);
    const n=fit(room,cw,4);
    for(let i=0;i<n;i++) out.push({ x:mid+(i-(n-1)/2)*(cw+0.4), y:h, z:0.6, w:cw, h:Math.max(1.2,Math.min(baseH,maxH-h)), d:Math.min(cd,d*0.6) });
    return out;
  }

  // A box: one group of things per box, front row first.
  const inW=w-(type==='basket'?1.6:1)-(type==='divider'?0.6:0), inD=d-(type==='basket'?1.6:1);
  const boxes=across*high;
  const lids=high>1?h-floor-0.4:Infinity;
  cw=Math.min(cw,inW); cd=Math.min(cd,inD);
  let n=type==='divider'?3:fit(inW,cw,4);
  if(type==='divider') cw=Math.min(cw,inW/3-0.5);
  const ranks=boxes*n*2<=MOST&&inD>=cd*2+0.6&&type!=='divider'?2:1;
  n=Math.max(1,Math.min(n,Math.ceil(MOST/(boxes*ranks))));
  const step=type==='divider'?w/3:Math.min(cw+0.35,inW/n);
  const tallest=Math.max(1,Math.min(baseH,lids,maxH-floor,type==='divider'?Math.max(1.6,h*1.1):h*1.5));
  for(let r=0;r<ranks;r++) for(let b=0;b<boxes;b++) for(let i=0;i<n;i++){
    const col=b%across, level=Math.floor(b/across);
    out.push({
      x:(col-(across-1)/2)*pitch+(i-(n-1)/2)*step,
      y:level*h+floor,
      z:ranks===2?(r?-1:1)*inD/4:Math.max(0,inD/2-cd/2-0.4)*0.5,
      w:cw, h:tallest*(i%2?0.92:1), d:ranks===2?Math.min(cd,inD/2-0.2):cd,
    });
  }
  return out;
}
