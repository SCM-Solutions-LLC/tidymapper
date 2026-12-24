/* Things glide to their places instead of jumping there.

   Every move in the viewer sets a position outright: a drop re-lays the
   shelf, an arrow button puts a jar on the board below, and on screen the
   jar was in one place and then in another. This eases only what is drawn.
   Just before a frame each object is set part-way between where it was last
   drawn and where it is, and straight after the frame it is put back, so
   anything that reads a position (a drop, a save, the next tap) always reads
   the real one.

   Nothing moves for a reader who has asked for less motion. */

const SETTLE_MS=85;    // time constant: about a third of a second to arrive
const CARRIED_MS=32;   // what is in the hand keeps up with it
const NEAR=0.02;       // inches; closer than this is there

const reduced=()=>typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createGlide({ now=()=>performance.now(), still=reduced }={}){
  const drawn=new WeakMap();
  let real=[];
  let last=0;
  let quick=new Set();

  const turn=(from,to)=>{
    let d=(to-from)%(Math.PI*2);
    if(d>Math.PI) d-=Math.PI*2; else if(d<-Math.PI) d+=Math.PI*2;
    return d;
  };

  /* Returns true while something is still on its way. */
  function apply(objects){
    const t=now();
    const dt=Math.min(48,Math.max(1,last?t-last:16));
    const skip=still();
    let moving=false;
    real=[];
    for(const o of objects){
      if(!o.visible){ drawn.delete(o); continue; }
      const was=drawn.get(o);
      if(!was||skip){
        drawn.set(o,{ p:o.position.clone(), s:o.scale.clone(), y:o.rotation.y });
        continue;
      }
      const dy=turn(was.y,o.rotation.y);
      const far=was.p.distanceTo(o.position)>NEAR||was.s.distanceTo(o.scale)>NEAR||Math.abs(dy)>0.004;
      if(!far){
        was.p.copy(o.position); was.s.copy(o.scale); was.y=o.rotation.y;
        continue;
      }
      const k=1-Math.exp(-dt/(quick.has(o)?CARRIED_MS:SETTLE_MS));
      was.p.lerp(o.position,k);
      was.s.lerp(o.scale,k);
      was.y+=dy*k;
      real.push({ o, p:o.position.clone(), s:o.scale.clone(), y:o.rotation.y });
      o.position.copy(was.p); o.scale.copy(was.s); o.rotation.y=was.y;
      moving=true;
    }
    last=moving?t:0;
    return moving;
  }
  function restore(){
    for(const r of real){ r.o.position.copy(r.p); r.o.scale.copy(r.s); r.o.rotation.y=r.y; }
    real=[];
  }
  /* Start something that was not on screen from a place, at a share of its
     size: a thing coming out of a box comes from the box. */
  function seed(o,from,k=1){ drawn.set(o,{ p:from.clone(), s:o.scale.clone().multiplyScalar(k), y:o.rotation.y }); }
  return { apply, restore, seed, quick(list){ quick=new Set(list); } };
}
