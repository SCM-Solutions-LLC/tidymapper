import * as THREE from 'three';

/* Getting round the drawing close up.

   The view could only turn about the middle of the unit, so zoomed in there
   was no way to the top or bottom shelf, and with a mouse nearly every press
   landed on a thing and picked it up (Saawan, 12-24: "hard to look at other
   shelves when you're zoomed in"). It works like a map or a photo now: seen
   whole, a drag turns it; zoomed in, a drag slides it, and the zoom goes to
   where the pointer is. The other button, or two fingers, does the other one.
   The same moves are buttons (screens/viewer3dAround.js): closer, further, a
   shelf at a time, and the whole space again.

   The view stays on the unit: how far it may slide grows with the zoom and is
   nothing at the opening view, so zooming out always comes back to the
   middle. */

const FLY_MS=450;
const CLOSE=1.15;      // this much nearer than the opening view counts as zoomed in
const FREE=1.6;        // and by here every corner of the unit can be reached
const LEVEL=0.2;       // how far down it looks into a shelf, as a sine
const FRONT_LIFT=0.12; // square on, but from a little above, so a shelf has a top
const STEP=1.45;       // one press of a zoom button

const reduced=()=>typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));

export function createMoveAbout({ camera, controls, surfaces, items, box, apart, requestRender, moved, fitFor }){
  const centre=controls.target.clone();
  let rest=camera.position.distanceTo(controls.target);
  let flight=null, listener=null, told='', onFrame=null;

  controls.enablePan=true;
  controls.zoomToCursor=true;

  const distance=()=>camera.position.distanceTo(controls.target);
  const closeness=()=>rest/distance();
  const zoomed=()=>!apart.active()&&closeness()>CLOSE;

  /* One stop for each place things stand, in the plan's order. */
  const inside=new THREE.Box3();
  const stops=surfaces.slice().sort((a,b)=>a.index-b.index).filter(s=>s.hitbox).map(s=>{
    const b=new THREE.Box3().setFromObject(s.hitbox);
    // The room over a top shelf is not part of the unit, nor worth a look.
    if(!inside.copy(b).intersect(box).isEmpty()) b.copy(inside);
    return { name:(s.row&&(s.row.level||s.row.lv))||'', at:b.getCenter(new THREE.Vector3()), size:b.getSize(new THREE.Vector3()) };
  });
  const reach=box.clone();
  stops.forEach(s=>reach.expandByPoint(s.at));

  /* What a drag does follows how near the view is. Read by the controls when a
     press starts, so it never changes under a finger. */
  function mapDrags(){
    const slide=apart.active()||zoomed();
    controls.mouseButtons.LEFT=slide?THREE.MOUSE.PAN:THREE.MOUSE.ROTATE;
    controls.mouseButtons.RIGHT=slide?THREE.MOUSE.ROTATE:THREE.MOUSE.PAN;
    controls.touches.ONE=slide?THREE.TOUCH.PAN:THREE.TOUCH.ROTATE;
    controls.touches.TWO=slide?THREE.TOUCH.DOLLY_ROTATE:THREE.TOUCH.DOLLY_PAN;
  }

  const to=new THREE.Vector3(), by=new THREE.Vector3();
  function within(t,d){
    if(apart.active()){
      // Laid out flat round the middle: as much play as the zoom has hidden.
      const stand=apart.stand(), tall=Math.tan(THREE.MathUtils.degToRad(camera.fov/2))*Math.max(0,stand-d);
      const wide=tall*camera.aspect;
      return to.set(clamp(t.x,-wide,wide),clamp(t.y,-tall,tall),clamp(t.z,-tall,tall));
    }
    const free=clamp((rest/d-1)/(FREE-1),0,1);
    for(const k of ['x','y','z'])
      to[k]=clamp(t[k],centre[k]+(Math.min(reach.min[k],centre[k])-centre[k])*free,centre[k]+(Math.max(reach.max[k],centre[k])-centre[k])*free);
    return to;
  }

  function flyTo(target,d,low=Infinity,from=null){
    moved();      // by button is still by hand: a rebuild keeps this view
    const dir=from?from.clone().normalize():camera.position.clone().sub(controls.target).normalize();
    /* Into a shelf the look is nearly level: from the opening view's height
       the board above hides the back half of it. */
    if(dir.y>low){ const flat=Math.hypot(dir.x,dir.z)||1, k=Math.sqrt(1-low*low)/flat; dir.set(dir.x*k,low,dir.z*k); }
    d=clamp(d,controls.minDistance,controls.maxDistance);
    const t1=within(target,d).clone();
    flight={ p0:camera.position.clone(), t0:controls.target.clone(), p1:t1.clone().addScaledVector(dir,d), t1, at:reduced()?-Infinity:null };
    requestRender();
  }

  /* Each frame, once the controls have moved the camera. True while flying. */
  function tick(busy){
    mapDrags();
    if(busy){ flight=null; return false; }
    let going=false;
    if(flight){
      const f=flight, t=performance.now();
      if(f.at==null) f.at=t;
      const k=Math.min(1,(t-f.at)/FLY_MS), e=1-Math.pow(1-k,3);
      camera.position.lerpVectors(f.p0,f.p1,e);
      controls.target.lerpVectors(f.t0,f.t1,e);
      going=k<1;
      if(!going) flight=null;
    }else{
      by.copy(within(controls.target,distance())).sub(controls.target);
      if(by.lengthSq()>1e-8){ controls.target.add(by); camera.position.add(by); }
    }
    tell();
    return going;
  }

  /* The stop the view is on: the nearest to what it is aimed at, or where it
     is on its way to. */
  function current(){
    const aim=flight?flight.t1:controls.target;
    let best=-1, least=Infinity;
    stops.forEach((s,i)=>{ const d=s.at.distanceToSquared(aim); if(d<least){ least=d; best=i; } });
    return best;
  }
  let on=-1;      // the stop a button went to, kept while the view stays there
  function state(){
    const close=zoomed()||!!(flight&&rest/flight.p1.distanceTo(flight.t1)>CLOSE);
    const at=close?(on>=0?on:current()):-1;
    return { zoomed:close, apart:apart.active(), at, name:at>=0?stops[at].name:'', count:stops.length };
  }
  function tell(){
    if(!listener) return;
    const s=state(), key=JSON.stringify(s);
    if(key!==told){ told=key; listener(s); }
  }

  function zoom(k){
    const d=(flight?flight.p1.distanceTo(flight.t1):distance());
    flyTo(flight?flight.t1:controls.target,d/(k>0?STEP:1/STEP));
  }
  function goTo(i){
    const s=stops[i];
    if(!s) return;
    on=i;
    const half=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
    const across=Math.max(s.size.x,s.size.z)/2/(half*camera.aspect*0.9), up=s.size.y/2/(half*0.6);
    flyTo(s.at,Math.min(rest/FREE,Math.max(across,up)),LEVEL);
  }
  /* A shelf up or down. From the whole view the first press goes in: Down to
     the first of them, Up to the last. */
  function step(n){
    if(!stops.length) return;
    const s=state();
    goTo(s.zoomed?clamp(s.at+n,0,stops.length-1):n>0?0:stops.length-1);
  }
  function whole(){
    on=-1;
    if(apart.active()) apart.fit(); else flyTo(centre,rest);
  }

  /* Square on, seen whole: the way a cabinet is looked at in the kitchen. Never
     so near that it counts as zoomed in. */
  function front(){
    if(apart.active()) return;
    on=-1;
    const dir=new THREE.Vector3(0,FRONT_LIFT,1), d=Math.max(fitFor?fitFor(dir):rest,rest/CLOSE*1.02);
    controls.maxDistance=Math.max(controls.maxDistance,d*1.05);
    flyTo(centre,d,Infinity,dir);
  }

  const onStart=()=>{ flight=null; on=-1; };
  controls.addEventListener('start',onStart);

  return { tick, zoom, step, whole, front, state, zoomed, goTo,
    stops:()=>stops.map(s=>s.name),
    /* The opening view, set again when the frame changes shape. */
    settle(){ if(!apart.active()) rest=Math.max(camera.position.distanceTo(controls.target),1); },
    /* Where the reader has slid to, as a share of the unit, for a rebuild. */
    slid(home){ return (home?home.target:controls.target).clone().sub(centre).toArray(); },
    slideTo(a){ to.fromArray(a).add(centre); by.copy(to).sub(controls.target); controls.target.add(by); camera.position.add(by); },
    /* The things in sight: where the foot of each is on a drawing w by h. */
    boxes(w,h){
      const out=[], p=new THREE.Vector3(), r=new THREE.Vector3();
      for(const item of items){
        const org=item.userData.organizer;
        const boxed=!!(org&&org.visible), lead=boxed?org:item;
        if(!lead.visible) continue;
        const all=[lead,...(lead.userData.displayCopies||[]).filter(o=>o.visible)];
        const mid=p.set(0,0,0);
        all.forEach(o=>mid.addScaledVector(o.position,1/all.length));
        r.set(all.reduce((s,o)=>s+o.scale.x,0)/2,0,0).applyQuaternion(camera.quaternion).add(mid);
        const at=mid.clone().project(camera), side=r.project(camera);
        const foot=mid.clone().setY(Math.min(...all.map(o=>o.position.y-o.scale.y/2))).project(camera);
        if(at.z>1||Math.abs(at.x)>1||Math.abs(at.y)>1) continue;
        out.push({ item, boxed, x:(at.x+1)/2*w, y:(1-foot.y)/2*h, w:Math.abs(side.x-at.x)*w });
      }
      return out;
    },
    onFrame(fn){ onFrame=fn; requestRender(); },
    drawn(){ if(onFrame) onFrame(); },
    onChange(fn){ listener=fn; told=''; tell(); },
    dispose(){ controls.removeEventListener('start',onStart); listener=null; onFrame=null; } };
}
