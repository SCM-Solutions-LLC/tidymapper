import * as THREE from 'three';
import { makeLabelSprite } from './labels.js';
import { layOut, stageFor } from './teardownLayout.js';
import { surfaceRotationY } from './surfaceMath.js';

/* The space taken apart (Saawan, 12-24: "Can I look into the boxes to see
   what was placed in there? ... can show a whole breakdown").

   Every box, bin and loose thing comes off its shelf and is laid out with a
   name under it, its contents lifted clear. One chosen comes forward: the
   box at the foot, one of each thing in it above, each named, and the rest
   dimmed behind.

   Nothing here moves anything. Just before a frame each object is posed, and
   straight after it is put back, the way the glide does it (glide.js) and
   outside the glide, so the pieces travel out and home again by the same
   easing and a save, a rebuild or the next drag reads the shelves as they
   were left. */

const NAME_MAX=17, NEAR_NAME_MAX=22;
const LABEL_PX=24;
const EDGE_PX=4;
const FLY_MS=650;
const LOOK=new THREE.Vector3(-0.13,0.17,1).normalize();   // a little from above, to see into things

const reduced=()=>typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
const short=(s,max)=>s.length>max?s.slice(0,max-1).trimEnd()+'…':s;
/* About how wide a name is drawn, px, and a little over for what stands nearer the eye. */
const labelWidth=t=>(16+5.4*t.length)*1.17;
const inch=v=>`${Math.round(v*10)/10} in`;

export function createTeardown({ scene, camera, controls, canvas, items, surfaces, background, glide, visualsOf, organizersOf, thingVisual, requestRender }){
  let atOnce=false;       // drawn again after a change: in place, with no flight
  let on=false, focus=null, parts=[], poses=new Map(), moved=[], away=[], home=null, flight=null;
  let inset={ left:0, right:0, top:0, bottom:0 };
  const group=new THREE.Group();
  group.name='teardown';
  group.visible=false;
  scene.add(group);
  const veil=new THREE.Mesh(new THREE.PlaneGeometry(1,1),
    new THREE.MeshBasicMaterial({ color:background, transparent:true, opacity:0, depthWrite:false, toneMapped:false }));
  veil.name='teardown-veil';
  veil.visible=false;
  group.add(veil);
  const inkMat=new THREE.LineBasicMaterial({ color:0x6d7466, transparent:true, opacity:0.85, depthTest:false });
  let rule=null;
  let labels=[];
  const sprites=new Map();

  const v=new THREE.Vector3(), q=new THREE.Vector3();
  const size=()=>({ w:canvas.clientWidth||640, h:canvas.clientHeight||420 });
  const frame=()=>{ const { w, h }=size(); return { width:Math.max(120,w-inset.left-inset.right), height:Math.max(120,h-inset.top-inset.bottom) }; };
  /* Inches from the camera at which `perPx` inches make one pixel. */
  const distanceFor=perPx=>perPx*size().h/2/Math.tan(THREE.MathUtils.degToRad(camera.fov/2));

  /* ---------- what there is ---------- */

  /* A part as it stands on its shelf, turned to face front: each piece's
     place from the middle of the part's foot. */
  function measure(item){
    const sh=surfaces.find(s=>s.index===item.userData.shelfIndex);
    if(!sh) return null;
    const yaw=surfaceRotationY(sh), cos=Math.cos(yaw), sin=Math.sin(yaw);
    const boxes=organizersOf(item), things=visualsOf(item);
    const open=boxes.length>0;
    const at=(boxes[0]||item).position;
    const lift=open?boxes[0].scale.y*(boxes[0].userData.type==='riser'?0.12:boxes[0].userData.type==='turntable'?0.8:0.85)+0.6:0;
    const list=[...boxes.map(o=>({ o, up:0 })),...things.map(o=>({ o, up:lift }))].map(({ o, up })=>{
      const dx=o.position.x-at.x, dz=o.position.z-at.z;
      return { o, x:dx*cos-dz*sin, y:o.position.y+up, z:dx*sin+dz*cos, turn:o.rotation.y-yaw, w:o.scale.x, h:o.scale.y, d:o.scale.z };
    });
    if(!list.length) return null;
    const x0=Math.min(...list.map(p=>p.x-p.w/2)), x1=Math.max(...list.map(p=>p.x+p.w/2));
    const y0=Math.min(...list.map(p=>p.y-p.h/2)), y1=Math.max(...list.map(p=>p.y+p.h/2));
    list.forEach(p=>{ p.x-=(x0+x1)/2; p.y-=y0; });
    return { item, id:item.userData.itemId, list, boxes, things, w:x1-x0, h:y1-y0, front:Math.max(...list.map(p=>p.z+p.d/2)), surface:sh };
  }

  function sprite(text,strong=false){
    const key=`${strong?'b':'n'}:${text}`;
    if(!sprites.has(key)){
      const s=makeLabelSprite(text,{ size:11, bg:strong?'#2f5d43':'rgba(255,255,255,.94)', color:strong?'#ffffff':'#3b4237' });
      s.center.set(0.5,1);
      s.renderOrder=5;
      s.userData.isLabel=false;
      group.add(s);
      sprites.set(key,s);
    }
    return sprites.get(key);
  }
  function label(text,x,y,z,opts={}){
    const s=sprite(text,opts.strong);
    s.userData.cx=opts.cx==null?0.5:opts.cx;
    s.center.set(s.userData.cx,opts.cy==null?1:opts.cy);
    s.position.set(x,y,z);
    labels.push(s);
  }

  /* ---------- where it goes ---------- */

  const pose=(o,x,y,z,turn,s)=>poses.set(o,{ p:new THREE.Vector3(x,y,z), y:turn, s:s||o.scale.clone() });
  let grid=null, stage=null, staged=[];

  function arrange(){
    poses=new Map();
    labels=[];
    if(rule){ group.remove(rule); rule.geometry.dispose(); rule=null; }
    const max=size().w<520?NAME_MAX-2:NAME_MAX;
    const named=parts.map(p=>short(p.item.userData.name,max));
    grid=layOut(parts.map((p,i)=>({ w:p.w, h:p.h, label:labelWidth(named[i]) })),frame(),{ labelH:LABEL_PX+6 });
    parts.forEach((part,i)=>{
      const at=grid.places[i];
      part.list.forEach(p=>pose(p.o,at.x+p.x,at.y+p.y,p.z,p.turn));
      if(!focus) label(named[i],at.x,at.y-0.4,part.front);
    });
    const before=staged;
    stage=null; staged=[];
    if(focus) bringForward(parts.find(p=>p.id===focus),before);
    group.visible=true;
    sprites.forEach(s=>{ s.visible=labels.includes(s); });
  }

  /* The chosen part, near enough to the camera to fill the frame. What it
     holds is one of each thing, however many of it the shelf shows. */
  function bringForward(part,before){
    const inside=part.item.userData.things||[];
    const shown=inside.map((t,k)=>({ t, o:thingVisual(part.item,k) })).filter(e=>e.o);
    const box=part.boxes[0]||null;
    let bw=0, bh=0, by=0;
    if(box){
      const own=part.list.filter(p=>part.boxes.includes(p.o));
      bw=Math.max(...own.map(p=>p.x+p.w/2))-Math.min(...own.map(p=>p.x-p.w/2));
      by=Math.min(...own.map(p=>p.y-p.h/2));
      bh=Math.max(...own.map(p=>p.y+p.h/2))-by;
    }
    const nameMax=size().w<520?NAME_MAX:NEAR_NAME_MAX, said=shown.map(e=>short(e.t.name,nameMax));
    const labelW=Math.max(64,...said.map(labelWidth));
    stage=stageFor(box?{ w:bw, h:bh }:null,shown.map(e=>({ w:e.o.scale.x, h:e.o.scale.y })),frame(),{ labelW, labelH:LABEL_PX+6 });
    /* What stands out toward the camera is drawn bigger than the plane it was
       measured on, so the camera keeps that much further off. */
    const deep=Math.max(0,...shown.map(e=>e.o.scale.z))/2;
    const far=standOff(), near=Math.min(distanceFor(stage.perPx)*1.1+deep,far*0.72);
    // On the camera's own line of sight, so it comes straight at the reader.
    const c=v.copy(LOOK).multiplyScalar(far-near).clone();
    const setBack=box?deep-box.scale.z/2:0;    // the box's front level with the things'
    part.things.forEach(o=>{ poses.set(o,{ hide:true }); });
    if(box){
      const x0=Math.min(...part.list.filter(p=>part.boxes.includes(p.o)).map(p=>p.x-p.w/2))+bw/2;
      part.list.filter(p=>part.boxes.includes(p.o)).forEach(p=>pose(p.o,c.x+stage.holder.x+p.x-x0,c.y+stage.holder.y+p.y-by,c.z+p.z+setBack,p.turn));
      sizes(box,c,bw,deep);
    }
    shown.forEach(({ o },k)=>{
      const at=stage.places[k];
      // Out of the box the first time; a resize finds it already out.
      if(!o.visible&&!before.includes(o)){
        if(!atOnce) glide.seed(o,(box||part.item).position,0.4);
        o.rotation.y=0;
      }
      pose(o,c.x+at.x,c.y+at.y+o.scale.y/2,c.z,0);
      label(said[k],c.x+at.x,c.y+at.y-0.25,c.z+o.scale.z/2);
    });
    staged=[...part.boxes,...shown.map(e=>e.o)];
    const back=v.copy(LOOK).multiplyScalar((far-near)*0.5);
    veil.position.copy(back);
    veil.scale.set(far*4,far*4,1);
    veil.lookAt(q.copy(back).add(LOOK));
  }

  /* The box measured, the way a drawing does it: a rule under it and one
     beside it. A product's own size; without one, what it is drawn at. */
  function sizes(box,c,bw,front){
    const spec=box.userData.spec||{}, dims=spec.productDims||{};
    const exact=Number(dims.w)>0&&Number(dims.h)>0;
    const w=exact?Number(dims.w):box.scale.x, h=exact?Number(dims.h):box.scale.y;
    const say=n=>exact?inch(n):`about ${Math.round(n)} in`;
    const one=box.scale.x, y=c.y+stage.holder.y, z=c.z+front;
    const mid=c.x+stage.holder.x, x0=mid-bw/2, k=0.35, yy=y-0.45, xr=mid+bw/2+0.6, tall=box.scale.y;
    const pts=[[x0,yy,z],[x0+one,yy,z],[x0,yy-k,z],[x0,yy+k,z],[x0+one,yy-k,z],[x0+one,yy+k,z],
      [xr,y,z],[xr,y+tall,z],[xr-k,y,z],[xr+k,y,z],[xr-k,y+tall,z],[xr+k,y+tall,z]];
    rule=new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts.map(p=>new THREE.Vector3(...p))),inkMat);
    rule.name='teardown-rule';
    rule.renderOrder=4;
    group.add(rule);
    label(`${say(w)} wide`,x0+one/2,yy-0.45,z,{ strong:true });
    label(`${say(h)} high`,xr+0.5,y+tall/2,z,{ strong:true, cx:0, cy:0.5 });
  }

  /* ---------- in and out ---------- */

  function shiftView(){
    const { w, h }=size();
    if(on) camera.setViewOffset(w,h,(inset.right-inset.left)/2,(inset.bottom-inset.top)/2,w,h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  function flyTo(position,target,after){
    const still=reduced()||atOnce;
    flight={ p0:camera.position.clone(), t0:controls.target.clone(), p1:position.clone(), t1:target.clone(), at:null, after };
    if(still) flight.at=-Infinity;
    requestRender();
  }
  const standOff=()=>distanceFor(grid.perPx)*1.03+Math.max(...parts.map(p=>p.front));
  const facing=()=>LOOK.clone().multiplyScalar(standOff());

  function enter(insets,{ now=false }={}){
    if(on) return;
    atOnce=now;
    inset={ ...inset, ...insets };
    parts=items.slice()
      .sort((a,b)=>(a.userData.shelfIndex-b.userData.shelfIndex)||(a.userData.slot-b.userData.slot))
      .map(measure).filter(Boolean);
    if(!parts.length) return;
    on=true; focus=null;
    if(!home) home={ position:camera.position.clone(), target:controls.target.clone(),
      min:controls.minDistance, max:controls.maxDistance };
    const mine=new Set([group]);
    items.forEach(m=>{ mine.add(m); m.userData.displayCopies.forEach(c=>mine.add(c)); organizersOf(m,true).forEach(o=>mine.add(o)); });
    away=scene.children.filter(o=>!mine.has(o)&&!o.isLight&&o.visible);
    away.forEach(o=>{ o.visible=false; });
    controls.minDistance=1; controls.maxDistance=1e5;
    shiftView();
    arrange();
    flyTo(facing(),new THREE.Vector3());
  }
  function bring(id,insets,{ now=false }={}){
    if(!on) return;
    atOnce=now;
    if(insets) inset={ ...inset, ...insets };
    shiftView();
    const next=id&&parts.some(p=>p.id===id)?id:null;
    focus=next;
    arrange();
    flyTo(facing(),new THREE.Vector3());
  }
  function exit({ now=false }={}){
    if(!on) return;
    on=false; focus=null;
    poses=new Map(); labels=[];
    group.visible=false;
    veil.visible=false; veil.material.opacity=0;
    away.forEach(o=>{ o.visible=true; });
    away=[];
    shiftView();
    const h=home;
    const land=()=>{ home=null; controls.minDistance=h.min; controls.maxDistance=h.max; };
    if(now||reduced()){ camera.position.copy(h.position); controls.target.copy(h.target); land(); flight=null; controls.update(); }
    else flyTo(h.position,h.target,land);
    // A press can come before the next frame, and is judged by these.
    scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
    requestRender();
  }
  function resize(insets){
    if(insets) inset={ ...inset, ...insets };
    if(!on) return;
    // A frame with no room in it (hidden, or a pixel wide for a moment) would
    // be laid out miles long, and everything would have to glide back from there.
    if(size().w<40||size().h<40) return;
    shiftView();
    arrange();
    flyTo(facing(),new THREE.Vector3());
  }

  /* ---------- each frame ---------- */

  /* Before controls.update(). True while the camera is on its way. */
  function fly(){
    if(!flight) return false;
    const f=flight, t=performance.now();
    if(f.at==null) f.at=t;
    const k=Math.min(1,(t-f.at)/FLY_MS), e=1-Math.pow(1-k,3);
    camera.position.lerpVectors(f.p0,f.p1,e);
    controls.target.lerpVectors(f.t0,f.t1,e);
    if(k>=1){ flight=null; if(f.after) f.after(); return false; }
    return true;
  }
  controls.addEventListener('start',()=>{
    if(!flight) return;
    const f=flight; flight=null;
    if(f.after){ camera.position.copy(f.p1); controls.target.copy(f.t1); f.after(); }
  });

  function begin(){
    moved=[];
    if(!on) return false;
    poses.forEach((to,o)=>{
      moved.push({ o, p:o.position.clone(), s:o.scale.clone(), y:o.rotation.y, v:o.visible });
      if(to.hide){ o.visible=false; return; }
      o.visible=true;
      o.position.copy(to.p); o.scale.copy(to.s); o.rotation.y=to.y;
    });
    const aim=focus?0.86:0, m=veil.material, was=m.opacity;
    m.opacity=reduced()||atOnce||Math.abs(aim-was)<0.02?aim:was+(aim-was)*0.22;
    veil.visible=m.opacity>0.01;
    const { w, h }=size(), half=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
    camera.updateMatrixWorld();
    for(const s of labels){
      const depth=-v.copy(s.position).applyMatrix4(camera.matrixWorldInverse).z;
      if(!(depth>0)) continue;
      const tall=LABEL_PX/h*2*depth*half;
      s.scale.set(s.scale.x/s.scale.y*tall,tall,1);
      // Kept inside the drawing: the near side of a row stands a little wide of its plan.
      const wide=s.scale.x/s.scale.y*LABEL_PX, at=(v.copy(s.position).project(camera).x+1)/2*w;
      const left=at-wide*s.userData.cx, right=left+wide;
      s.center.x=s.userData.cx+(left<EDGE_PX?left-EDGE_PX:right>w-EDGE_PX?right-w+EDGE_PX:0)/wide;
    }
    return m.opacity!==aim;
  }
  function end(){
    for(const r of moved){ r.o.position.copy(r.p); r.o.scale.copy(r.s); r.o.rotation.y=r.y; r.o.visible=r.v; }
    moved=[];
  }

  /* The part under a point on the page, or the nearest within `radius` px. */
  const ray=new THREE.Raycaster(), ndc=new THREE.Vector2();
  function pick(clientX,clientY,radius=28){
    if(!on) return null;
    const r=canvas.getBoundingClientRect();
    begin();
    const roots=new Map();
    // With one brought forward, only it can be pressed; the rest is behind the veil.
    const front=focus&&parts.find(p=>p.id===focus);
    if(front) staged.forEach(o=>roots.set(o,front));
    else parts.forEach(p=>p.list.forEach(e=>{ if(e.o.visible) roots.set(e.o,p); }));
    roots.forEach((_,o)=>o.updateMatrixWorld(true));
    ndc.set((clientX-r.left)/r.width*2-1,1-(clientY-r.top)/r.height*2);
    ray.setFromCamera(ndc,camera);
    let found=null;
    for(let o=(ray.intersectObjects([...roots.keys()],true)[0]||{}).object;o;o=o.parent) if(roots.has(o)){ found=roots.get(o); break; }
    if(!found&&!front){
      let best=radius;
      parts.forEach(p=>p.list.forEach(({ o })=>{
        if(!o.visible) return;
        v.copy(o.position).project(camera);
        const d=Math.hypot(r.left+(v.x+1)/2*r.width-clientX,r.top+(1-v.y)/2*r.height-clientY);
        if(d<best){ best=d; found=p; }
      }));
    }
    end();
    return found?found.id:null;
  }

  function dispose(){
    veil.geometry.dispose(); veil.material.dispose(); inkMat.dispose();
    if(rule) rule.geometry.dispose();
  }

  return { enter, exit, focus:bring, resize, pick, fly, begin, end, dispose,
    active:()=>on, focused:()=>focus,
    /* How far off the camera stands to see it all, and back to there. */
    stand:()=>on?standOff():0,
    fit:()=>{ if(on) flyTo(facing(),new THREE.Vector3()); },
    /* The camera as the reader left it, for a rebuild made while apart. */
    home:()=>home,
    parts:()=>parts.map(p=>({ id:p.id, item:p.item, surface:p.surface })),
    /* A test seam: where each piece is drawn, and the names on screen. */
    drawn:()=>({ poses:[...poses].filter(([,t])=>!t.hide).map(([o,t])=>({ o, p:t.p, s:t.s })), labels:labels.slice() }) };
}
