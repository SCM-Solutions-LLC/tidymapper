/* Where everything goes when the space is taken apart. Pure arithmetic in
   inches, no three.js: x to the right, y up, both from the middle.

   The overview lays every box, bin and loose thing out side by side, in the
   order they stand from the top level down, on as many rows as makes them
   largest in the frame. One brought forward stands at the foot of its own
   stage with what was in it in rows above. */

const GAP_X=0.5, GAP_Y=2, ROOM_X=3;

/* Greedy rows no wider than `room`. */
function wrap(widths,room){
  const rows=[[]];
  let used=0;
  widths.forEach((w,i)=>{
    const row=rows[rows.length-1];
    if(row.length&&used+GAP_X+w>room){ rows.push([i]); used=w; }
    else{ used+=(row.length?GAP_X:0)+w; row.push(i); }
  });
  return rows;
}

/**
 * @param {Array<{w:number,h:number,label?:number}>} parts sizes in inches, and how wide each name is, px
 * @param {{width:number,height:number}} frame the clear part of the drawing, px
 * @param {{labelW?:number,labelH?:number}} px how much room a name takes, px
 * @returns {{ places:Array<{x:number,y:number}>, w:number, h:number, perPx:number }}
 *   `y` is where each part's foot stands; `perPx` is inches to a pixel.
 */
export function layOut(parts,frame,{ labelW=112, labelH=30 }={}){
  if(!parts.length) return { places:[], w:0, h:0, perPx:1 };
  const measure=(room,perPx)=>{
    const cells=parts.map(p=>Math.max(p.w+ROOM_X,Math.min(p.label||labelW,frame.width)*perPx));
    const rows=wrap(cells,room);
    const label=labelH*perPx;
    const rowH=rows.map(r=>Math.max(...r.map(i=>parts[i].h))+label+GAP_Y);
    const rowW=rows.map(r=>r.reduce((n,i)=>n+cells[i],0)+GAP_X*(r.length-1));
    const w=Math.max(...rowW), h=rowH.reduce((a,b)=>a+b,0);
    return { cells, rows, rowH, rowW, label, w, h, need:Math.max(w/frame.width,h/frame.height) };
  };
  const total=parts.reduce((n,p)=>n+p.w+ROOM_X+GAP_X,0);
  let best=null;
  for(let k=1;k<=parts.length;k++){
    let perPx=0.02, m=null;
    // A name is a fixed size on screen, so its room depends on the answer.
    for(let i=0;i<24;i++){ m=measure(Math.max(total/k,frame.width*perPx),perPx); if(Math.abs(m.need-perPx)<perPx*0.01) break; perPx=Math.max(m.need,perPx*1.0001); }
    if(!best||m.need<best.m.need) best={ m, perPx:m.need };
  }
  const { m }=best;
  const places=[];
  let y=m.h/2;
  m.rows.forEach((r,n)=>{
    y-=m.rowH[n];
    let x=-m.rowW[n]/2;
    for(const i of r){ places[i]={ x:x+m.cells[i]/2, y:y+m.label+GAP_Y/2 }; x+=m.cells[i]+GAP_X; }
  });
  return { places, w:m.w, h:m.h, perPx:best.perPx };
}

/**
 * One part brought forward: the holder at the foot, its things above it.
 * @param {{w:number,h:number}|null} holder null for a thing that stands loose
 * @param {Array<{w:number,h:number}>} things one of each
 */
export function stageFor(holder,things,frame,{ labelW=112, labelH=30, sizeW=104 }={}){
  const most=Math.max(1,Math.min(things.length,Math.floor(frame.width/labelW)));
  let best=null;
  for(let cols=1;cols<=most;cols++){
    let perPx=0.01, w=0, h=0, cell=0, rows=[], label=0, foot=0, side=0;
    for(let i=0;i<24;i++){
      label=labelH*perPx;
      cell=Math.max(...things.map(t=>t.w))+1.2;
      cell=Math.max(cell,labelW*perPx);
      rows=[];
      for(let n=0;n<things.length;n+=cols) rows.push(things.slice(n,n+cols));
      foot=holder?holder.h+label+1.6:0;
      h=foot+rows.reduce((a,r)=>a+Math.max(...r.map(t=>t.h))+label+1,0);
      // Its height is written to the right of the holder, which moves over for it.
      side=holder?1.6+sizeW*perPx:0;
      w=Math.max(cell*Math.min(cols,things.length),holder?holder.w+side:0);
      const need=Math.max(w/frame.width,h/frame.height);
      if(Math.abs(need-perPx)<perPx*0.01) break;
      perPx=Math.max(need,perPx*1.0001);
    }
    // One thing by itself fills the frame past sense; it is shown at two thirds.
    if(!holder&&things.length===1) perPx*=1.5;
    if(!best||perPx<best.perPx) best={ cols, perPx, w, h, cell, rows, label, foot, side };
  }
  const places=[];
  let y=-best.h/2+best.foot;
  /* Filled from the top row down, so a short last row sits by the box. */
  const heights=best.rows.map(r=>Math.max(...r.map(t=>t.h))+best.label+1);
  let top=y+heights.reduce((a,b)=>a+b,0);
  best.rows.forEach((r,n)=>{
    top-=heights[n];
    r.forEach((_,i)=>places.push({ x:(i-(r.length-1)/2)*best.cell, y:top+best.label }));
  });
  return { holder:{ x:-best.side/2, y:-best.h/2+best.label }, places, w:best.w, h:best.h, perPx:best.perPx };
}
