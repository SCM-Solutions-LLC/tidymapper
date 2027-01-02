import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeLabelSprite } from './labels.js';
import { createMoveAbout } from './moveAbout.js';
import { LAYOUT_BUILDERS } from './layouts/index.js';
import { COLORS, ITEM_PALETTE, slug, createMaterials } from './layouts/helpers.js';
import { semanticItemHeight, semanticItemKind, isPotato } from './itemKinds.js';
import { organizerSpecFor, needKeyFor, isVisualNeed, targetScore, visualTypeFor,
  surfaceAcceptsOrganizer, isMountedOrganizer } from './organizerKinds.js';
import { evenShelfFracs } from './viewerOptions.js';
import { roomPlanFor, boardYsFromFracs, gapsAboveFor, cabinetShelfGeometry, hangsDoorRows } from './roomBoards.js';
import { measuredCapacityProfile, naturalItemWidth, naturalOrganizerWidth, visualUnitCount } from './capacity.js';
import { createOrganizerModels, FLOOR_IN, RACK_TIERS, isTallRack, rackTierY } from './organizerModels.js';
import { packShelf, twoDeep, slotForOffset, contentsOf, MIN_ORGANIZER_W, PACK_GAP } from './shelfPack.js';
import { createGlide } from './glide.js';
import { createTeardown } from './teardown.js';
import { toolShape, toolParts, TOOL_ASPECT, trueColor, isBag } from './pieces.js';
import { contentsWith, isGone, lineOf, shownName } from '../arrangeEdits.js';
import { MOST_HIGH, stackedOnId } from '../stacking.js';
import { roughSize } from '../itemLibrary.js';
import { ITEM_NORMAL_OFFSET, depthRankStep, displayJitter, hashString, itemYForSurface, pointOnSurface, surfaceOffsetForPoint, surfaceRotationY } from './surfaceMath.js';

/* Schematic 3D of the organized space: carcass + shelves from the plan's
   geometry, one zone per map row, items as draggable blocks. World units
   are inches. */

export function itemIdFor(shelfIndex, idx, name){ return `${shelfIndex}-${idx}-${slug(name)}`; }

function extrudedShape(points){
  const shape=new THREE.Shape();
  points.forEach(([x,y],i)=>i?shape.lineTo(x,y):shape.moveTo(x,y));
  shape.closePath();
  const geometry=new THREE.ExtrudeGeometry(shape,{depth:0.16,bevelEnabled:true,bevelSize:0.035,bevelThickness:0.035,bevelSegments:2});
  geometry.translate(0,0,-0.08);
  return geometry;
}

/* A box with its edges turned. Every carton, bin, folded towel and tool
   handle was a BoxGeometry, and a razor-edged box is the thing that makes a
   scene read as blocks. A rounded rectangle extruded with a bevel of the
   same radius rounds all twelve edges without an addon. Sizes are in the
   unit box items are authored in; reflow's scale stretches the radius with
   the item, which at these radii reads as a softer or tighter corner and
   not as a fault. Segments are kept low: a shelf holds dozens of these. */
function roundedBox(w,h,d,r=0.06){
  const x=w/2-r, y=h/2-r;
  const shape=new THREE.Shape();
  shape.moveTo(-x,-h/2+r*0);
  shape.absarc(-x+r*0, -y, 0, Math.PI, Math.PI*1.5, false);
  shape.absarc( x, -y, 0, Math.PI*1.5, Math.PI*2, false);
  shape.absarc( x,  y, 0, 0, Math.PI*0.5, false);
  shape.absarc(-x,  y, 0, Math.PI*0.5, Math.PI, false);
  const geometry=new THREE.ExtrudeGeometry(shape,{depth:d-2*r,bevelEnabled:true,bevelSize:r,bevelThickness:r,bevelSegments:3,curveSegments:4});
  geometry.translate(0,0,-(d-2*r)/2);
  return geometry;
}

/* A bottle and a can were a cone frustum and a straight cylinder with a torus
   stuck on the rim — the evaluation that asked for this port recorded them as
   boxes, which they were not, but the complaint underneath it was right: both
   read as tubes. No shoulder, no neck, no seam.

   A lathe turns one profile into the whole silhouette, which is what these two
   shapes actually are. It also costs a mesh rather than adding one, because
   the taper and the rim stop being separate children.

   Profiles run bottom to top in the unit box every item is authored in: y from
   -0.5 to 0.5, radius at most 0.5, so reflow's scale(w, itemH, itemD) lands
   them exactly where the cylinders were. A point at radius 0 caps that end. */
const BOTTLE_PROFILE=[
  [0,-0.5],[0.34,-0.5],[0.44,-0.45],[0.46,-0.31],[0.46,-0.02],
  [0.43,0.08],[0.32,0.21],[0.22,0.30],[0.19,0.35],[0.19,0.40],[0,0.40],
];
const CAN_PROFILE=[
  [0,-0.5],[0.38,-0.5],[0.47,-0.45],[0.48,-0.40],[0.48,0.40],[0.47,0.45],
  [0.40,0.48],[0.40,0.50],[0,0.50],
];
const LATHE_SEGMENTS=20;

/* How far a display copy may stray from its slot. Small on purpose: enough
   that the eye stops reading a machined row, not so much that the shelf looks
   knocked over. Depth is a fraction of the item's own depth; yaw is radians. */
const WOBBLE_DEPTH=0.10;
const WOBBLE_YAW=0.10;
/* A bin packed by hand, as wide as the wall view draws it (wallView.js BIN_W). */
const HAND_BIN_W=12;
/* How far behind the middle of a room's floor the camera aims, as a share
   of the room's depth (see the camera setup in buildScene). */
export const ROOM_AIM_BACK=0.12;

/* A shelf riser, the kind with room under it, as the wall view reads one
   (wallView.js riserKind): any riser that is not a can riser. */
function isShelfRiser(organizer){
  const data=organizer&&organizer.userData;
  return !!data&&data.type==='riser'&&!(data.spec&&data.spec.needType==='can-riser');
}
function lathed(profile){
  return new THREE.LatheGeometry(
    profile.map(([x,y])=>new THREE.Vector2(x,y)), LATHE_SEGMENTS);
}

/* ---------- packaging labels ----------

   A boxed good and a lidded container each carried one flat white strip
   standing in for a label. At any distance a shelf of them reads as a row of
   blank cartons.

   These draw a real label instead: a 64x96 canvas of horizontal colour bands
   derived from the item's own colour, so the label belongs to the box it is
   on. No brand art. Lettering only where the plan or its owner named the
   thing, and then it is that name and nothing else: invented packaging is a
   claim about a product the user never named, so a typical thing standing in
   for a kind of thing (contentsExamples.js) gets bands and no words.

   Deterministic from the item's name, like the shelf wobble: the same tin
   gets the same label in every render, which is what lets a screenshot be
   evidence. */
const LABEL_W=128;
const LABEL_H=192;

export function makePackagingLabel(name,color,print=false){
  if(typeof document==='undefined') return null;
  const canvas=document.createElement('canvas');
  canvas.width=LABEL_W;
  canvas.height=LABEL_H;
  const g=canvas.getContext&&canvas.getContext('2d');
  /* No 2d context is a real possibility on a locked-down or software stack.
     The item keeps its plain face rather than failing to build. */
  if(!g) return null;

  const hash=hashString(name);
  const base=new THREE.Color(color);
  const hsl={h:0,s:0,l:0};
  base.getHSL(hsl);

  /* Paper dominates and the colour is a header band, which is the way round
     a real label works — and the only way round that reads at all here, since
     the label sits on a box of its own hue. Bands the same colour as the box
     they are stuck to disappear into it; that was the first attempt. */
  g.fillStyle='#f6f2e8';
  g.fillRect(0,0,LABEL_W,LABEL_H);

  const header=new THREE.Color().setHSL(hsl.h,Math.min(0.62,Math.max(0.34,hsl.s*1.5)),0.42);
  const headerH=Math.round((0.26+((hash>>>2)&7)/70)*LABEL_H);
  g.fillStyle=`#${header.getHexString()}`;
  g.fillRect(0,0,LABEL_W,headerH);

  /* One accent rule, placed from the hash, so two tins of the same colour are
     still telling apart. */
  const accent=new THREE.Color().setHSL(hsl.h,Math.min(0.7,hsl.s*1.6),0.3);
  const ruleY=Math.round((0.52+((hash>>>6)&7)/60)*LABEL_H);
  g.fillStyle=`#${accent.getHexString()}`;
  g.fillRect(0,ruleY,LABEL_W,Math.max(3,Math.round(LABEL_H*0.045)));

  /* A grey block low down reads as the printed panel every package carries,
     without pretending to be words. */
  g.fillStyle='rgba(94,90,82,0.20)';
  g.fillRect(16,Math.round(LABEL_H*0.72),LABEL_W-32,Math.round(LABEL_H*0.11));

  if(print) printName(g,name,headerH);

  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}

/* The thing's own name in the header band, on two lines when it takes two and
   as large as the band lets it be. */
function printName(g,name,headerH){
  const words=String(name).split(/\s+/).filter(Boolean);
  if(!words.length) return;
  let lines=[words.join(' ')];
  if(words.length>1&&lines[0].length>8){
    const half=lines[0].length/2;
    let at=1, best=Infinity;
    for(let i=1;i<words.length;i++){
      const off=Math.abs(words.slice(0,i).join(' ').length-half);
      if(off<best){ best=off; at=i; }
    }
    lines=[words.slice(0,at).join(' '),words.slice(at).join(' ')];
  }
  let size=Math.min(34,Math.floor(headerH*0.86/lines.length));
  const font=()=>{ g.font=`700 ${size}px "DM Sans", sans-serif`; };
  font();
  const widest=Math.max(...lines.map(l=>g.measureText(l).width));
  size=Math.min(size,Math.floor(size*(LABEL_W-12)/widest));
  if(size<9) return;
  font();
  g.fillStyle='#ffffff';
  g.textAlign='center';
  g.textBaseline='middle';
  lines.forEach((l,i)=>g.fillText(l,LABEL_W/2,headerH/2+(i-(lines.length-1)/2)*size*1.05));
}

/* The label is its own thin plane sitting just proud of the face, rather than
   a texture on the item: the item is scaled non-uniformly per shelf, and a
   map on the body would stretch with it. */
function addLabel(mesh,name,color,{width,height,z,print}){
  const texture=makePackagingLabel(name,color,print);
  if(!texture) return null;
  const material=new THREE.MeshStandardMaterial({map:texture,roughness:0.86,metalness:0});
  const label=new THREE.Mesh(new THREE.PlaneGeometry(width,height),material);
  label.position.set(0,0,z);
  label.castShadow=false;
  label.receiveShadow=true;
  mesh.add(label);
  return label;
}

/* The same label wrapped round a tin or a bottle. Its middle faces the
   front, which on a cylinder's own map is at the seam's far side. */
function addWrap(mesh,name,color,{radius,height,y,print}){
  const texture=makePackagingLabel(name,color,print);
  if(!texture) return;
  texture.wrapS=THREE.RepeatWrapping;
  texture.repeat.x=2;
  texture.offset.x=0.5;
  const wrap=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,height,LATHE_SEGMENTS,1,true),
    new THREE.MeshStandardMaterial({map:texture,roughness:0.86,metalness:0}));
  wrap.position.y=y;
  wrap.receiveShadow=true;
  mesh.add(wrap);
}

function itemMaterial(color){
  return new THREE.MeshStandardMaterial({color,roughness:0.62,metalness:0.02});
}

function addChild(parent,geometry,material,position,rotation){
  const child=new THREE.Mesh(geometry,material);
  if(position) child.position.set(...position);
  if(rotation) child.rotation.set(...rotation);
  child.castShadow=true;
  child.receiveShadow=true;
  parent.add(child);
  return child;
}

const POTATO_COLOR=0xb68d5c;
function createSemanticItem(name,kind,color,print=false){
  const mat=itemMaterial(color);
  let mesh;
  if(kind==='garment'){
    mesh=new THREE.Mesh(extrudedShape([
      [-0.18,0.5],[0.18,0.5],[0.28,0.35],[0.5,0.22],[0.36,-0.02],[0.24,0.06],
      [0.24,-0.5],[-0.24,-0.5],[-0.24,0.06],[-0.36,-0.02],[-0.5,0.22],[-0.28,0.35],
    ]),mat);
    const hangerMat=new THREE.LineBasicMaterial({color:0x7c746c});
    const hangerGeo=new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.3,0.42,0.13),new THREE.Vector3(0,0.61,0.13),
      new THREE.Vector3(0.3,0.42,0.13),new THREE.Vector3(-0.3,0.42,0.13),
    ]);
    mesh.add(new THREE.Line(hangerGeo,hangerMat));
  }else if(kind==='shoe'){
    mesh=new THREE.Mesh(extrudedShape([[-0.5,-0.28],[-0.2,-0.28],[-0.05,0.12],[0.18,0.2],[0.34,0.02],[0.5,-0.08],[0.46,-0.3]]),mat);
  }else if(kind==='bottle'){
    mesh=new THREE.Mesh(lathed(BOTTLE_PROFILE),mat);
    /* The cap is still a separate part in the real object, so it keeps its own
       colour. It sits on the neck the profile ends at, not above the item. */
    addChild(mesh,new THREE.CylinderGeometry(0.21,0.21,0.1,LATHE_SEGMENTS),
      itemMaterial(0xf1eadf),[0,0.45,0]);
    addWrap(mesh,name,color,{radius:0.468,height:0.26,y:-0.16,print});
  }else if(kind==='can'){
    /* The rolled rims are in the profile now, top and bottom, so the torus
       that used to fake the top one is gone rather than doubled. */
    mesh=new THREE.Mesh(lathed(CAN_PROFILE),mat);
    addWrap(mesh,name,color,{radius:0.488,height:0.7,y:0,print});
  }else if(kind==='dish'){
    mesh=new THREE.Mesh(new THREE.CylinderGeometry(0.5,0.5,0.16,24),mat);
    mesh.rotation.x=Math.PI/2;
  }else if(kind==='tool'){
    const shape=toolShape(name), parts=toolParts(shape);
    if(parts){
      mesh=new THREE.Mesh(new THREE.BufferGeometry(),mat);
      parts.forEach(([geometry,own,at,turn])=>addChild(mesh,geometry,own==null?mat:itemMaterial(own),at,turn));
      /* The body is picked up by its own mesh (interact.js casts at the item
         and not its parts), so it takes the outline of the whole. */
      mesh.geometry=roundedBox(0.2,0.2,0.1,0.02);
    }else{
      mesh=new THREE.Mesh(roundedBox(0.2,1,0.2,0.05),mat);
      addChild(mesh,roundedBox(0.78,0.22,0.28,0.05),itemMaterial(0x8a8178),[0,0.42,0]);
    }
    mesh.userData.aspect=TOOL_ASPECT[shape]||0;
  }else if(kind==='produce'){
    // Round, not a carton. A potato has no stem.
    mesh=new THREE.Mesh(new THREE.SphereGeometry(0.5,20,14),mat);
    if(!isPotato(name)) addChild(mesh,new THREE.CylinderGeometry(0.035,0.05,0.16,8),itemMaterial(0x5d7a4a),[0,0.52,0]);
  }else if(kind==='food'){
    mesh=new THREE.Mesh(extrudedShape([
      [-0.42,-0.5],[0.42,-0.5],[0.38,0.34],[0.27,0.5],[-0.27,0.5],[-0.38,0.34],
    ]),mat);
    addLabel(mesh,name,color,{width:0.66,height:0.6,z:0.125,print});
  }else{
    mesh=new THREE.Mesh(roundedBox(1,1,1,kind==='linen'?0.14:0.06),mat);
    if(kind==='linen'){
      addChild(mesh,new THREE.BoxGeometry(0.92,0.04,1.04),itemMaterial(0xf4eee5),[0,0.08,0]);
      addChild(mesh,new THREE.BoxGeometry(0.92,0.04,1.04),itemMaterial(0xf4eee5),[0,-0.15,0]);
    }else if(isBag(name)){
      addChild(mesh,new THREE.TorusGeometry(0.22,0.03,8,20,Math.PI),itemMaterial(0x5b4636),[0,0.48,0]);
      addChild(mesh,roundedBox(1.02,0.3,1.04,0.04),itemMaterial(color).clone(),[0,0.3,0]).material.color.multiplyScalar(0.82);
    }else if(kind==='container'){
      addChild(mesh,roundedBox(1.06,0.09,1.06,0.03),itemMaterial(0xf0e5d6),[0,0.46,0]);
      addChild(mesh,new THREE.BoxGeometry(0.36,0.05,1.08),itemMaterial(0xf8f4ec),[0,0.06,0.01]);
      addLabel(mesh,name,color,{width:0.7,height:0.72,z:0.532,print});
    }else{
      addChild(mesh,new THREE.BoxGeometry(0.82,0.06,1.04),itemMaterial(0xf2eadf),[0,0.32,0]);
    }
  }
  mesh.name=`item-${kind}-${slug(name)}`;
  mesh.castShadow=true;
  mesh.receiveShadow=true;
  return mesh;
}

/* An empty group of a type. Its model needs its size, which the shelf
   decides, so reflow dresses it (organizerModels.js). */
function createOrganizer(type){
  const group=new THREE.Group();
  group.name=`organizer-${type}`;
  group.userData.type=type;
  return group;
}

const KIND_MAX_W={garment:14,shoe:11,linen:12,bottle:6,can:6,dish:8,tool:7,food:8,container:13,'small-item':9};
const KIND_DEPTH={garment:1.2,shoe:4,linen:5,bottle:3.5,can:3.5,dish:2.5,tool:2.5,food:4,container:6,'small-item':4};

/* Metal and glass had nothing to reflect. A MeshStandardMaterial takes almost
   all of its colour from the environment once metalness climbs, so every metal
   fitting in the viewer read flat black — worst on the under-sink drain and
   faucet at metalness 0.75, but visible on all 21 of them. One PMREM pass over
   three's stock room supplies the reflection.

   The reflection is attached per material rather than through scene.environment,
   and the reason is measured, not stylistic:

     - scene.environment lights every material there is, and its only dial is
       scene.environmentIntensity. Every setting of that dial which recovered
       metal also lifted the diffuse surfaces with it — +10% at the lowest
       setting that moved metal at all, +28% at the setting that fixed it. That
       is a relight of the whole scene, not a fix for black metal.
     - material.envMapIntensity does NOT restrain it. With this build (r166),
       IBL arriving via scene.environment is scaled by scene.environmentIntensity
       alone; setting envMapIntensity to 0 on all 85 materials changes the
       rendered frame by not one byte. A per-material trim on top of
       scene.environment is inert, and silently so.

   So material.envMap carries it. Only the materials that need a reflection get
   one, envMapIntensity means what it says again, and a diffuse surface is left
   exactly as it was before the port. This is still one pass over the built
   scene — nothing in the thirteen layout builders is touched. */
const ENV_BLUR=0.04;
const ENV_METAL=1;      /* metalness>=0.3: the fix. Reflection is all it has. */
const ENV_GLASS=0.5;    /* the cabinet and fridge doors, so they read as glass */
const ENV_METAL_MIN=0.3;
const ENV_GLASS_MAX_OPACITY=0.8;

/* The room does not depend on the plan, the layout or the geometry, so it is
   built once per canvas and kept. That matters because changing a shelf count
   rebuilds the whole scene (rebuildScene in js/screens/viewer3d.js) and the
   PMREM pass is the most expensive single step in a build — 80ms on the
   software renderer CI uses. Keyed by canvas because the texture belongs to
   that canvas's GL context and cannot be handed to another one.

   Deliberately outlives the build that first asked for it, and so is NOT
   released in dispose() below: the viewer's canvas is permanent, one target
   is a bounded cost, and re-deriving it per rebuild is not. */
const ENV_BY_CANVAS=new WeakMap();

/* Opaque under the unit, clear at the rim: the floor's alpha, as a radial
   gradient. One texture for every build; it does not depend on the scene. */
let FLOOR_FADE=null;
function floorFade(){
  if(FLOOR_FADE) return FLOOR_FADE;
  const size=256;
  const c=document.createElement('canvas');
  c.width=c.height=size;
  const ctx=c.getContext('2d');
  const g=ctx.createRadialGradient(size/2,size/2,0,size/2,size/2,size/2);
  g.addColorStop(0,'#fff');
  g.addColorStop(0.45,'#fff');
  g.addColorStop(1,'#000');
  ctx.fillStyle=g;
  ctx.fillRect(0,0,size,size);
  FLOOR_FADE=new THREE.CanvasTexture(c);
  return FLOOR_FADE;
}

export function attachEnvironment(renderer, canvas){
  if(canvas&&ENV_BY_CANVAS.has(canvas)) return ENV_BY_CANVAS.get(canvas);
  let room=null,pmrem=null,target=null;
  try{
    pmrem=new THREE.PMREMGenerator(renderer);
    room=new RoomEnvironment();
    target=pmrem.fromScene(room, ENV_BLUR);
  }catch(err){
    /* Not fatal: without this the viewer is exactly the pre-port viewer, and
       every material already carries the look it had then. */
    console.warn('3D: environment map unavailable, metal will read flat', err);
    target=null;
  }finally{
    if(room) room.dispose();
    if(pmrem) pmrem.dispose();
  }
  if(canvas) ENV_BY_CANVAS.set(canvas, target);
  return target;
}

/* Run once the scene is fully built. Adding an organizer rebuilds the scene
   rather than appending to it (rebuildScene in js/screens/viewer3d.js), so
   there is no later material for this to miss. */
export function scopeEnvironment(scene, texture){
  if(!texture) return;
  const seen=new Set();
  scene.traverse(node=>{
    const list=Array.isArray(node.material)?node.material:node.material?[node.material]:[];
    list.forEach(material=>{
      /* Sprites and basic materials have no envMap slot to fill. */
      if(seen.has(material)||!('envMapIntensity' in material)) return;
      seen.add(material);
      const intensity=material.metalness>=ENV_METAL_MIN?ENV_METAL
        :(material.transparent&&material.opacity<ENV_GLASS_MAX_OPACITY)?ENV_GLASS
        :0;
      if(!intensity) return;
      material.envMap=texture;
      material.envMapIntensity=intensity;
      /* envMap changes the compiled program, so this one does need the flag. */
      material.needsUpdate=true;
    });
  });
}

/* Some machines refuse the fancy context but grant a plainer one — a driver
   that can't do MSAA, or Chrome with hardware acceleration off falling back to
   software. Rather than throw on the first miss, walk down to simpler
   attributes, and only give up (with a message the viewer turns into real
   advice) if even a bare context is refused. */
export function createRenderer(canvas){
  const attempts=[
    { antialias:true, powerPreference:'low-power' },
    { antialias:false, powerPreference:'low-power' },
    { antialias:false },
    { antialias:false, failIfMajorPerformanceCaveat:false },
  ];
  let lastError;
  for(const attrs of attempts){
    try{ return new THREE.WebGLRenderer({ canvas, ...attrs }); }
    catch(e){ lastError=e; }
  }
  const err=new Error('WebGL is unavailable in this browser.');
  err.code='webgl-unavailable';
  err.cause=lastError;
  throw err;
}

/* environment:false skips the reflection pass entirely. For harnesses that
   build many throwaway scenes to read geometry out of them — one canvas each,
   so the per-canvas cache above never hits — where paying for a cubemap
   nothing will look at is the whole cost. The viewer itself never sets it. */
export function buildScene({ geometry, map, placements, canvas, layout, organizerPlan={}, containers=[], extras=[], edits={}, representativeItems=true, environment=true, insets=null }){
  /* A cabinet's door rows hang on its door, and so do a reach-in's
     (roomBoards.hangsDoorRows), so its boards are its other rows
     (roomBoards.cabinetShelfGeometry). The viewer converts before it builds;
     a caller that hands over the plan's own geometry is converted here, and
     a converted one passes through unchanged. */
  if(hangsDoorRows(layout)) geometry=cabinetShelfGeometry(geometry, map, layout);
  const W=Math.max(8, Number(geometry.width)||30);
  const rawH=Math.max(10, Number(geometry.height)||60);
  const H=layout&&layout.type==='under-sink'?Math.max(28,Math.min(42,rawH)):rawH;
  const D=Math.max(4, Number(geometry.depth)||14);
  const T=0.75;
  const NSH=Math.max(1, Math.round(Number(geometry.shelfCount))||(map?map.length:5)||5);
  const fracs=(Array.isArray(geometry.shelfYFracs) && geometry.shelfYFracs.length
    ? geometry.shelfYFracs.map(Number).filter(n=>Number.isFinite(n)&&n>=0&&n<=1)
    : []);
  const shelfFracs=fracs.length?fracs:evenShelfFracs(NSH);

  /* Declared before anything that can call requestRender() — reflow() runs
     once during setup, long before the render-loop code further down, and a
     `let` referenced ahead of its own declaration throws (temporal dead
     zone) even though the function that closes over it is only CALLED
     later. A real browser load caught this; no unit test could have. */
  let raf=0, disposed=false;
  let turned=false;     // the reader has moved the view (see cameraPose)
  const renderer=createRenderer(canvas);
  renderer.setPixelRatio(Math.min(devicePixelRatio||1, 2));
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  /* Neutral, not ACES: the filmic curve is built for high-contrast footage
     and pulls a white cabinet down to a grey-green (0xebeee3 rendered near
     0x8a8f80 on its shaded side). Neutral leaves a light colour the colour
     it was given and only rolls off what would clip. */
  renderer.toneMapping=THREE.NeutralToneMapping;
  renderer.toneMappingExposure=1;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  const scene=new THREE.Scene();
  scene.background=new THREE.Color(COLORS.bg);
  scene.userData.capacityProfile=measuredCapacityProfile({width:W,height:H,depth:D});
  const envTarget=environment?attachEnvironment(renderer, canvas):null;

  const S=Math.max(H, W*0.95, D*1.3);
  const camera=new THREE.PerspectiveCamera(42, 1, 1, S*20);
  const isOverhead=layout&&layout.type==='overhead-rack';
  // Ceiling racks live above normal cabinet height. Aim upward so rack and
  // stored items fill frame instead of leaving a large empty floor view.
  /* In a room (walk-in, L) the camera aims past the middle of the floor
     toward the back wall. Aimed at the centre, a deep narrow room drew its
     back wall small, in a far corner, behind the side run's labels: the
     12-14 live run on a real L-shaped pantry showed the side wall and little
     of the back one. */
  const isRoom=layout&&(layout.type==='walkin-u'||layout.type==='l-run');
  const target=new THREE.Vector3(0, isOverhead?H+2:H*0.46, isRoom?-D*ROOM_AIM_BACK:0);
  // Most corner layouts use the right-hand wall. Looking from the front-left
  // keeps that second run visible instead of flattening it into an appendage.
  // The deeper the room is for its width, the more squarely the camera faces
  // the back wall, since the side run then grows long enough to hide it.
  // Walk-ins stay nearly centered so neither side wall blocks the aisle.
  const lSwing=0.68*Math.min(1, Math.max(0.4, W/D));
  const cameraX=layout&&layout.type==='walkin-u'?-0.08:
    layout&&layout.type==='l-run'?(layout.lSide==='left'?lSwing:-lSwing):
    /* A cabinet and a fridge have a side to look past: from the usual angle
       the left wall stood in front of the first third of every shelf. */
    layout&&(layout.type==='cabinet'||layout.type==='fridge')?-0.42:-0.68;
  /* A fridge is drawn with its doors swung open, which the envelope above
     does not count, so the camera stands a little further back. */
  /* A room's camera keeps its old standpoint as the aim moves back, so the
     front of the room is framed as before and only the angle changes. */
  const cameraDistance=S*(isOverhead?0.98:layout&&layout.type==='fridge'?1.75:1.55)+(isRoom?D*ROOM_AIM_BACK:0);
  camera.position.copy(new THREE.Vector3(cameraX, 0.38, 1).normalize().multiplyScalar(cameraDistance).add(target));

  const controls=new OrbitControls(camera, canvas);
  controls.target.copy(target);
  controls.enableDamping=true;
  controls.dampingFactor=0.08;
  controls.minDistance=S*0.22;
  controls.maxDistance=S*3.2;
  controls.maxPolarAngle=Math.PI*0.52;
  controls.update();

  /* Three lights. The sky fills every face, with a warm bounce from below
     in place of the old grey-green one, which is what tinted the inside of
     every case olive. The key throws the one shadow. The fill comes from the
     viewer's side with no shadow, because the inside of a cabinet is in the
     key's shadow by construction and used to be lit by the bounce alone. */
  scene.add(new THREE.HemisphereLight(0xffffff, 0xece3d3, 2.1));
  const fill=new THREE.DirectionalLight(0xfff6ea, 0.9);
  fill.position.set(-W*2.4, H*0.9, D*2.6);
  scene.add(fill);
  const dir=new THREE.DirectionalLight(0xffffff, 1.1);
  dir.position.set(W, H*1.4, D*2.2);
  dir.castShadow=true;
  dir.shadow.mapSize.set(2048,2048);
  dir.shadow.radius=5;
  dir.shadow.bias=-0.0004;
  dir.shadow.normalBias=0.04;
  dir.shadow.camera.near=1;
  dir.shadow.camera.far=S*5;
  dir.shadow.camera.left=-S;
  dir.shadow.camera.right=S;
  dir.shadow.camera.top=S;
  dir.shadow.camera.bottom=-S;
  scene.add(dir);

  /* A round floor that fades into the background. The square one ended in
     a hard horizon across the middle of the frame and a corner at the edge. */
  const ground=new THREE.Mesh(
    new THREE.CircleGeometry(S*1.9, 64),
    new THREE.MeshStandardMaterial({color:COLORS.floor,roughness:1,transparent:true,alphaMap:floorFade(),depthWrite:false}));
  ground.name='floor';
  ground.renderOrder=-1;
  ground.rotation.x=-Math.PI/2;
  ground.position.y=-0.18;
  ground.receiveShadow=true;
  scene.add(ground);

  /* The board heights, by the one clamp roomBoards shares with the screen's
     size arithmetic: never in the floor slab, never within 3.2 inches of the
     ceiling, and a fraction past 0.86 means the floor. */
  const shelfYs=boardYsFromFracs(shelfFracs, H);
  const gapAbove=gapsAboveFor(shelfYs, H);

  const rowsByShelf=new Map();
  map.forEach(row=>{ rowsByShelf.set(row.shelfIndex, row); });

  /* For a walk-in or an L-run: which wall each row is on and which of the
     NSH boards per wall it sits on. Null for every unit, whose rows and
     boards are one list and whose builder never reads it. */
  const room=roomPlanFor({ map, layout, N:NSH, boardYs:shelfYs, rowsByShelf });

  const mats=createMaterials();
  const layoutType=(layout&&layout.type)||'shelves';
  const builder=LAYOUT_BUILDERS[layoutType]||LAYOUT_BUILDERS.shelves;
  const { surfaces, floorY }=builder({
    scene,
    geo:{ W, H, D, T, NSH, shelfYs, gapAbove, fracs:shelfFracs },
    map, rowsByShelf, mats,
    layout: layout||{ type:'shelves' },
    room,
  });
  // A wall-hung run says where the floor is, some way below its lowest board.
  if(Number.isFinite(floorY)) ground.position.y=floorY-0.18;

  const items=[];
  const organizers=[];
  const handBins=[];     // drawn like organizers, but not on the plan's list of them
  const models=createOrganizerModels();
  const claimedPlanOrganizers=new Set();
  /* Rows that already carry an organizer nobody bought. A style of "woven
     baskets" or a drawer's implied divider used to give EVERY item on the
     row its own, so a 32-item walk-in drew 32 baskets and the summary read
     "32 × Baskets" as though they were on the list. One per row says what
     the style says, a basket in that zone, and no more. Purchases are not
     capped here: their quantity is the plan's and is counted against the row
     by the claim above. */
  const claimedRowOrganizers=new Set();
  /* Every plan organizer starts owing its full quantity, whether or not any row
     ever asks for it.

     matchingNeed returns the single best-scoring need for a row, so when three
     needs share a targetZone — "Middle shelf" for a turntable, a can riser and
     two airtight containers — the first one encountered won every tie on every
     row and the other two could never be placed anywhere. Not on a wider shelf,
     not with a smaller product. They were simply invisible.

     Worse, the "does not fit" warning counted only needs some row had claimed,
     so the products that failed hardest were the ones it stayed quiet about: a
     sample plan with 10 purchased units showed 4 and admitted to 2.

     Seeding remaining here, and hiding a need from the matcher once it is fully
     assigned, lets the runners-up win the rows the winner no longer wants — and
     makes the leftover count the truth about everything on the list. */
  const planOrganizerRemaining=new Map();
  (organizerPlan.productNeeds||[]).forEach(need=>{
    if(!isVisualNeed(need)) return;   // a label set is bought, not placed
    const key=needKeyFor(need);
    if(key&&!planOrganizerRemaining.has(key)) planOrganizerRemaining.set(key,Math.max(1,Number(need.qty)||1));
  });
  /* Rows are walked in order, and until now the first row that overlapped a
     need's target at all could claim it. "Below the bench" scored one point
     against the "Bench drawers" row on the word bench, and because that row
     comes first the bins meant for the floor were filed in a drawer and then
     reported as not fitting it. The 09-03 change to targetScore stopped the
     words every level shares from counting; this stops a partial match from
     pre-empting the exact one further down. Each need's best possible score
     is taken up front, and a row is only offered a need it scores that well
     for. Whatever is still owed after every row has had its say goes to the
     second pass below. */
  const rowSurfaceKind=row=>(row&&row.surface)||(layout&&layout.surfaceFor&&layout.surfaceFor(row.shelfIndex))||'shelf';
  const bestScoreByNeed=new Map();
  (organizerPlan.productNeeds||[]).forEach(need=>{
    const type=visualTypeFor(need);
    if(!type) return;
    let best=0;
    map.forEach(row=>{
      if(!surfaceAcceptsOrganizer(rowSurfaceKind(row),type)) return;
      best=Math.max(best,targetScore(need.targetZone,row));
    });
    bestScoreByNeed.set(needKeyFor(need),best);
  });
  /* ---------- the bins packed by hand ----------

     The wall view lets its owner put things into a bin and name it
     (js/wallView.js): saved as `containers`, with `spot:'in:<bin id>'` on
     what each holds. This view used to stand those things on the bin's shelf
     and draw no bin. A bin is drawn here as one thing, a clear bin with what
     was put in it inside, and goes where it is moved; what it holds goes
     with it (see placements below). `own~n` is a thing added by name, and
     `<item id>~n` one of several a line of the plan stands for. */
  const bins=new Map();
  (Array.isArray(containers)?containers:[]).forEach(c=>{
    if(c&&c.id&&!bins.has(String(c.id))) bins.set(String(c.id),{ ...c, id:String(c.id), holds:[] });
  });
  const ownById=new Map((Array.isArray(extras)?extras:[]).filter(d=>d&&d.id&&d.name).map(d=>[String(d.id),d]));
  const planNames=new Map();
  map.forEach(row=>(row.items||[]).forEach((it,idx)=>planNames.set(itemIdFor(row.shelfIndex,idx,it.name),it)));
  const binOf=p=>p&&typeof p.spot==='string'&&p.spot.startsWith('in:')?bins.get(p.spot.slice(3))||null:null;
  placements.slice().sort((a,b)=>(a.slot||0)-(b.slot||0)).forEach(p=>{
    const bin=binOf(p);
    const id=String(p.itemId);
    const thing=bin&&(ownById.get(id)||planNames.get(id)||planNames.get(id.replace(/~\d+$/,'')));
    if(thing&&!isGone(edits,id)) bin.holds.push({ p, name:shownName(edits,id,thing.name) });
  });
  const binned=new Set([...bins.values()].flatMap(b=>b.holds.map(h=>String(h.p.itemId))));
  /* What a line of the plan is drawn as once its own entry is in a bin: one
     of the rest of it still on a shelf, when there is one. */
  const looseUnit=id=>placements.find(p=>String(p.itemId).replace(/~\d+$/,'')===id&&String(p.itemId)!==id&&!binned.has(String(p.itemId))&&!onTop.has(String(p.itemId))&&!isGone(edits,p.itemId));
  /* Put on top of another thing in the wall view (spot 'on:<item id>',
     js/stacking.js): what it stands on. One of the several a line stands for
     is drawn there by itself, and the rest of the line stays on its shelf. */
  const onTop=new Map();
  placements.forEach(p=>{
    const id=String(p.itemId), on=stackedOnId(p.spot);
    if(on&&!binned.has(id)&&!isGone(edits,id)&&(ownById.has(id)||planNames.has(id.replace(/~\d+$/,'')))) onTop.set(id,on);
  });
  const upOnTop=[];        // units drawn by themselves

  /* Everything a drawn thing knows about itself. `things` is what it is made
     of (js/contentsExamples.js): itself, or a few typical ones for a line
     that only names a kind, which is what `example` says. What its owner
     changed (js/arrangeEdits.js) goes over the plan's own words. */
  function addItem({ id, name:planName, kind, size, flags, shelfIndex, slot, lane=0, tight=false, underHost=null, things=null, color, h, depth }){
    const edit=edits[lineOf(id)]||null;
    const name=edit&&edit.name||planName;
    const made=things?{ example:false, things }:contentsWith(edit,planName);
    if(edit&&!made.example&&made.things.length&&kind!=='garment'){
      // Drawn as what it now is: olive oil renamed to rice is not a bottle.
      const now=made.things[0].kind||semanticItemKind(made.things[0].name,kind==='small-item'?'drawer':'shelf');
      if(now!==kind){ kind=now; h=semanticItemHeight(kind,size); depth=Math.min(KIND_DEPTH[kind]||5,D*0.55); }
    }
    const list=made.things.map(t=>({ name:t.name, kind:kind==='garment'?kind:t.kind||semanticItemKind(t.name,kind==='small-item'?'drawer':'shelf') }));
    /* The one in hand keeps the kind the plan's own name gives it; the typical
       thing drawn most like that comes first, to be the one it is called. */
    if(made.example) list.sort((a,b)=>(b.kind===kind?1:0)-(a.kind===kind?1:0));
    const first=list[0];
    color=(first&&trueColor(first.name))??color;
    const mesh=createSemanticItem(first&&first.kind===kind?first.name:name,kind,color,!made.example);
    const { aspect }=mesh.userData;
    mesh.scale.set(1,h,depth);
    mesh.userData={ itemId:id, name, planName, flags, size, kind, aspect, shelfIndex, slot, lane, tight, underHost,
      things:list, example:made.example, listed:!!(things||(edit&&edit.things)),
      baseColor:color, baseH:h, displayCopies:[], visualUnitCount:1 };
    scene.add(mesh);
    const shortName=name.length>18?name.slice(0,17)+'…':name;
    const label=makeLabelSprite(shortName, { size:10, bg:'rgba(255,255,255,.92)' });
    label.center.set(0.5,0);
    label.visible=false;
    mesh.userData.label=label;
    scene.add(label);
    items.push(mesh);
    return mesh;
  }

  const laneIn=at=>Number.isInteger(at.lane)&&at.lane>0?at.lane:0;
  /* The plan's own shelves, thing by thing, with a stand-in for one that is
     not drawn on its own (in a bin, or taken off). What size each thing has
     is settled here, once (settleSizes), wherever it has been moved since. */
  const homes=[];
  const standIn=(it,row,idx,data)=>homes.push({ home:row.shelfIndex, idx, m:{ scale:{ y:data.baseH }, userData:{ itemId:'', things:[], size:it.size, organizer:null, ...data } } });
  let colorI=0;
  map.forEach(row=>{
    (row.items||[]).forEach((it,idx)=>{
      const planId=itemIdFor(row.shelfIndex, idx, it.name);
      const units=[...onTop.keys()].filter(q=>q!==planId&&lineOf(q)===planId);
      if(onTop.has(planId)&&looseUnit(planId)) units.push(planId);
      units.forEach(q=>upOnTop.push({ id:q, line:planId, it, kind:semanticItemKind(it.name,(row&&row.surface)||'shelf') }));
      const elsewhere=units.includes(planId)||binned.has(planId)||!!(edits[planId]&&edits[planId].gone==='one');
      const rest=elsewhere?looseUnit(planId):null;
      if(elsewhere&&!rest){   // all of it is in a bin
        const kind=semanticItemKind(it.name,(row&&row.surface)||'shelf');
        standIn(it,row,idx,{ kind, baseH:semanticItemHeight(kind,it.size), away:true });
        return;
      }
      /* Taken off the drawing by its owner. The box the plan bought for it
         goes too: handed on, it would turn up round some other thing. */
      const gone=isGone(edits,planId);
      const id=rest?String(rest.itemId):planId;
      const placed=placements.find(p=>p.itemId===id);
      const surfaceKind=(row&&row.surface)||(layout&&layout.surfaceFor&&layout.surfaceFor(row.shelfIndex))||'shelf';
      const kind=semanticItemKind(it.name,surfaceKind);
      const h=semanticItemHeight(kind,it.size);
      const dealt=ITEM_PALETTE[(colorI++)%ITEM_PALETTE.length];
      const color=isPotato(it.name)?POTATO_COLOR:dealt;
      const mesh=gone?null:addItem({ id, name:it.name, kind, size:it.size, flags:it.flags||[], color, h,
        depth:Math.min(KIND_DEPTH[kind]||5,D*0.55),
        shelfIndex: placed?placed.shelfIndex:row.shelfIndex,
        slot: placed?placed.slot:idx, lane:placed?laneIn(placed):0, tight:!!(placed&&placed.tight),
        /* Put under a shelf riser in the wall view (spot 'under:<host id>').
           Honoured by reflow while the host is on the same shelf with a
           shelf riser; dragging the item clears it (interact.js). */
        underHost: placed&&placed.shelfIndex===row.shelfIndex&&typeof placed.spot==='string'
          &&placed.spot.startsWith('under:')?placed.spot.slice(6):null });
      if(mesh) homes.push({ home:row.shelfIndex, idx, m:mesh });
      else standIn(it,row,idx,{ kind, baseH:h });
      const at=homes[homes.length-1].m;
      /* Only needs that still owe something are offered to the matcher, so a
         satisfied need stops shadowing the ones behind it. */
      const availableNeeds=(organizerPlan.productNeeds||[])
        .filter(need=>(planOrganizerRemaining.get(needKeyFor(need))||0)>0)
        .filter(need=>targetScore(need.targetZone,row)>=(bestScoreByNeed.get(needKeyFor(need))||0));
      let organizerSpec=organizerSpecFor({
        surface:surfaceKind,row,itemKind:kind,
        space:organizerPlan.space,
        styles:organizerPlan.styles,
        prefs:organizerPlan.prefs,
        productNeeds:availableNeeds,
        existingText:organizerPlan.existingText,
        existingUses:organizerPlan.existingUses,
      });
      if(organizerSpec&&organizerSpec.source==='plan'){
        const key=organizerSpec.needKey||organizerSpec.productId||`${organizerSpec.type}:${organizerSpec.label||''}`;
        const claim=`${row.shelfIndex}:${key}`;
        if(claimedPlanOrganizers.has(claim)) organizerSpec=null;
        else{
          claimedPlanOrganizers.add(claim);
          if(!planOrganizerRemaining.has(key)) planOrganizerRemaining.set(key,Math.max(1,Number(organizerSpec.qty)||1));
          const surface=surfaces.find(entry=>entry.index===row.shelfIndex);
          const dims=organizerSpec.productDims||{};
          const naturalW=Number(dims.w)||naturalOrganizerWidth(organizerSpec.type,organizerSpec.maxDims||{});
          const capacity=Math.max(1,Math.floor((((surface&&surface.length)||W)+1)/(naturalW+1)));
          const remaining=planOrganizerRemaining.get(key);
          const assigned=Math.min(remaining,capacity);
          organizerSpec={...organizerSpec,qty:assigned,requestedTotal:Math.max(1,Number(organizerSpec.qty)||1)};
          planOrganizerRemaining.set(key,remaining-assigned);
          if(assigned<1) organizerSpec=null;
        }
      }else if(organizerSpec){
        if(claimedRowOrganizers.has(row.shelfIndex)) organizerSpec=null;
        else claimedRowOrganizers.add(row.shelfIndex);
      }
      if(organizerSpec&&!mesh) at.userData.organizer={ userData:{ type:organizerSpec.type, spec:organizerSpec } };
      if(organizerSpec&&mesh){
        const organizer=createOrganizer(organizerSpec.type);
        organizer.userData.spec=organizerSpec;
        organizer.userData.displayCopies=[];
        /* Read by the viewer's summary (groupOrganizers): where it came
           from, which row it sits on, and whether the user asked for it. */
        organizer.userData.source=organizerSpec.source;
        organizer.userData.shelfIndex=row.shelfIndex;
        organizer.userData.addedByUser=!!organizerSpec.addedByUser;
        mesh.userData.organizer=organizer;
        scene.add(organizer);
        organizers.push(organizer);
      }
    });
  });

  // The things added by name that stand on a shelf of their own.
  const surfaceAt=i=>surfaces.find(sh=>sh.index===i)||surfaces[0];
  upOnTop.forEach(({ id, it, kind })=>{
    const placed=placements.find(p=>String(p.itemId)===id), sh=surfaceAt(placed.shelfIndex);
    addItem({ id, name:it.name, kind, size:it.size, flags:it.flags||[], h:semanticItemHeight(kind,it.size), depth:Math.min(KIND_DEPTH[kind]||5,D*0.55),
      color:isPotato(it.name)?POTATO_COLOR:ITEM_PALETTE[(colorI++)%ITEM_PALETTE.length], shelfIndex:sh.index, slot:Number(placed.slot)||0 });
  });
  ownById.forEach((d,id)=>{
    if(binned.has(id)) return;
    const placed=placements.find(p=>String(p.itemId)===id);
    const sh=placed&&surfaceAt(placed.shelfIndex);
    if(!sh) return;
    const kind=semanticItemKind(d.name,sh.kind==='drawer'?'drawer':sh.kind==='rod'?'rod':'shelf');
    const rough=kind==='garment'?null:roughSize(d.name,d.size);
    addItem({ id, name:String(d.name), kind, size:d.size||'m', flags:[], color:ITEM_PALETTE[(colorI++)%ITEM_PALETTE.length],
      h:rough?rough.h:semanticItemHeight(kind,d.size), depth:Math.min(KIND_DEPTH[kind]||5,D*0.55),
      shelfIndex:sh.index, slot:Number(placed.slot)||0, lane:laneIn(placed), tight:!!placed.tight }).userData.ownW=rough?rough.w:0;
  });
  bins.forEach(bin=>{
    const sh=surfaceAt(bin.shelfIndex);
    if(!sh) return;
    const label=String(bin.label||'').trim();
    // Drawn as the first thing in it, not as a box called "Bin".
    const kind=bin.holds.length?semanticItemKind(bin.holds[0].name,'shelf'):'container';
    const mesh=addItem({ id:bin.id, name:label||'Bin', kind, size:'m', flags:[], color:ITEM_PALETTE[(colorI++)%ITEM_PALETTE.length],
      h:bin.holds.length?semanticItemHeight(kind,'m'):6, depth:4, shelfIndex:sh.index, slot:Number(bin.slot)||0, lane:laneIn(bin), tight:!!bin.tight,
      things:bin.holds.length?bin.holds.map(h=>({ name:h.name, kind:null })):[{ name:label||'Bin', kind:null }] });
    mesh.userData.bin=bin;
    mesh.userData.things=bin.holds.length?mesh.userData.things:[];
    const organizer=createOrganizer('clear-bin');
    organizer.userData.spec={ type:'clear-bin', source:'own', qty:1, label:'', maxDims:{ w_in:HAND_BIN_W, d_in:13 }, productDims:null };
    organizer.userData.displayCopies=[];
    organizer.userData.source='own';
    organizer.userData.shelfIndex=sh.index;
    mesh.userData.organizer=organizer;
    scene.add(organizer);
    handBins.push(organizer);
  });
  items.forEach(m=>{ m.userData.onHost=onTop.get(m.userData.itemId)||null; });
  /* What a thing stands on: that very thing, or the line it is one of, which
     is drawn as one. Nothing when that is not on a surface things stand on. */
  const NONE=new Map();
  function hosts(){
    const up=items.filter(m=>m.userData.onHost);
    if(!up.length) return NONE;
    const out=new Map(), used=new Set();
    up.forEach(m=>{
      const id=m.userData.onHost;
      const host=items.find(h=>h!==m&&h.userData.itemId===id)||items.find(h=>h!==m&&!h.userData.onHost&&lineOf(h.userData.itemId)===lineOf(id));
      if(host&&!used.has(host)){ used.add(host); out.set(m,host); }
    });
    return out;
  }
  const hostOf=m=>hosts().get(m)||null;
  function ridersOf(item){
    const map=hosts(), out=[];
    for(let on=item;map.size&&out.length<MOST_HIGH;){
      const next=[...map.keys()].find(m=>map.get(m)===on);
      if(!next||next===item||out.includes(next)) break;
      out.push(next); on=next;
    }
    return out;
  }
  const holdsUp=sh=>!!sh&&!['door','rod','pegboard'].includes(sh.kind)&&!sh.lies;
  /* The stacks on a shelf, the lowest things first: each and what it is on. */
  function stacksOn(sh, onShelf){
    if(!holdsUp(sh)) return new Map();
    const out=new Map();
    const map=hosts();
    if(!map.size) return out;
    onShelf.filter(m=>!map.has(m)&&!m.userData.isUnder).forEach(foot=>ridersOf(foot).forEach(m=>out.set(m,map.get(m))));
    return out;
  }

  /* ---------- second pass: what the named level could not hold ----------

     A need is owed to the level its target names, and the pass above honours
     that. But a level is one row, and a row has as many organizer slots as it
     has items and as much width as the builder gave it: three trays for a
     top drawer on a 24-inch bank leave two with nowhere to go, and the view
     then warned about them. The plan is a suggestion of where; the view can
     say "and the rest go here". The leftovers are offered to every other row
     whose surface can carry the organizer, best-matching row first, and only
     where the product's own height and depth clear that row. What no row can
     take stays owed, and the warning below still counts it. */
  const OPEN_HEADROOM=24;
  const surfaceClearance=sh=>{
    const gapRaw=sh.gap||gapAbove[sh.index]||8;
    const gap=sh.openAbove?Math.max(gapRaw,OPEN_HEADROOM):gapRaw;
    return Number.isFinite(sh.clearance)?sh.clearance:gap-T;
  };
  const surfaceDepth=sh=>Math.max(1,Number(sh.depth)||D);
  const mountedElsewhere=[];
  (organizerPlan.productNeeds||[]).forEach(need=>{
    const type=visualTypeFor(need);
    const key=needKeyFor(need);
    if(!type||!key) return;
    if((planOrganizerRemaining.get(key)||0)<=0) return;
    const dims=need.productDims||{};
    const naturalW=Number(dims.w)||naturalOrganizerWidth(type,need.maxDims||{});
    const wantH=Number(dims.h)||0;
    const wantD=Number(dims.d)||Number(need.maxDims&&need.maxDims.d_in)||0;
    const candidates=map
      .filter(row=>surfaceAcceptsOrganizer(rowSurfaceKind(row),type))
      .map(row=>({row,score:targetScore(need.targetZone,row)}))
      .sort((a,b)=>b.score-a.score||a.row.shelfIndex-b.row.shelfIndex);
    for(const {row} of candidates){
      const remaining=planOrganizerRemaining.get(key)||0;
      if(remaining<=0) break;
      const claim=`${row.shelfIndex}:${key}`;
      if(claimedPlanOrganizers.has(claim)) continue;
      const surface=surfaces.find(entry=>entry.index===row.shelfIndex);
      if(!surface) continue;
      /* A purchase outranks a bin the plan's vocabulary implied: every item
         in a drawer is drawn with a divider, and every pantry item with a
         basket once the plan says "reuse your baskets", so a row is rarely
         free by that test. An item carrying one of those gives it up. */
      /* By the shelf the plan put it on, not where it now stands: a box must
         not turn up round something because it was moved. */
      const here=homes.filter(q=>q.home===row.shelfIndex&&!q.m.userData.away).map(q=>q.m);
      const free=here.find(m=>!m.userData.organizer)
        ||here.find(m=>m.userData.organizer.userData.spec.source!=='plan');
      if(!free) continue;
      if(wantH&&wantH>surfaceClearance(surface)) continue;
      if(wantD&&wantD>surfaceDepth(surface)) continue;
      const capacity=Math.floor(((surface.length||W)+1)/(naturalW+1));
      if(capacity<1) continue;
      const assigned=Math.min(remaining,capacity);
      claimedPlanOrganizers.add(claim);
      planOrganizerRemaining.set(key,remaining-assigned);
      const spec={
        type,source:'plan',maxDims:need.maxDims||null,
        qty:assigned,requestedTotal:Math.max(1,Number(need.qty)||1),label:need.purpose||'',
        productId:need.productId||null,productName:need.productName||null,
        productDims:need.productDims||null,fit:need.fit||'unknown',
        targetZone:need.targetZone||'',needKey:key,needType:need.type||'',spilled:true,
        addedByUser:!!need.addedByUser,
      };
      if(!items.includes(free)){ free.userData.organizer={ userData:{ type, spec } }; continue; }
      const organizer=createOrganizer(type);
      organizer.userData.spec=spec;
      organizer.userData.displayCopies=[];
      organizer.userData.source='plan';
      organizer.userData.shelfIndex=row.shelfIndex;
      organizer.userData.addedByUser=!!need.addedByUser;
      const displaced=free.userData.organizer;
      if(displaced){
        scene.remove(displaced);
        organizers.splice(organizers.indexOf(displaced),1);
      }
      free.userData.organizer=organizer;
      scene.add(organizer);
      organizers.push(organizer);
    }
    /* Still owed, and nothing in this scene can hold a rack: it hangs on a
       door or a wall the view does not draw. Reported apart from the
       shelf-bound leftovers, because "the levels they were meant for are
       full" is the wrong sentence for it. */
    const left=planOrganizerRemaining.get(key)||0;
    if(left>0&&isMountedOrganizer(type)&&!surfaces.some(sh=>surfaceAcceptsOrganizer(sh.kind,type))){
      mountedElsewhere.push({type,qty:left,label:need.productName||need.purpose||''});
      planOrganizerRemaining.set(key,0);
    }
  });

  const shelves=surfaces;

  function cloneDisplayVisual(item){
    // Three.js deep-clones userData through JSON. The draggable item's data
    // contains scene objects, so exclude it while cloning the lightweight
    // render tree and restore it immediately afterward.
    const data=item.userData;
    item.userData={};
    const copy=item.clone(true);
    item.userData=data;
    copy.userData={isDisplayCopy:true};
    return copy;
  }

  /* One more of what this is: the next of the things it is made of, or, once
     each has been drawn, another of one already there. */
  function addCopy(item){
    const { displayCopies:copies, things, name, kind, example, baseColor }=item.userData;
    const k=copies.length+1, n=things.length;
    // Repeated contents share geometry and materials. This keeps large rooms
    // full without multiplying GPU resources for every shirt, bottle, or shoe.
    const thing=n>1&&k<n?things[k]:null;
    let copy;
    if(thing){
      const color=trueColor(thing.name)??ITEM_PALETTE[(ITEM_PALETTE.indexOf(baseColor)+k+ITEM_PALETTE.length)%ITEM_PALETTE.length];
      copy=createSemanticItem(thing.name,thing.kind,color,!example);
      copy.userData={ isDisplayCopy:true, aspect:copy.userData.aspect };
      if(envTarget) scopeEnvironment(copy, envTarget.texture);
    }else{
      const from=n>1&&k%n?copies[k%n-1]:item;
      copy=cloneDisplayVisual(from);
      copy.userData.aspect=from.userData.aspect;
      if(kind==='garment'){
        // A row of shirts is not one shirt several times over.
        copy.material=from.material.clone();
        copy.material.color.offsetHSL(((k*37)%11-5)/60,0,((k*53)%9-4)/38);
      }
    }
    copy.name=`display-copy-${k}-${slug(name)}`;
    copy.userData.thing=n?k%n:0;
    copy.visible=false;
    scene.add(copy);
    copies.push(copy);
    return copy;
  }
  function ensureDisplayCopies(item,count){
    const copies=item.userData.displayCopies;
    while(copies.length<Math.max(0,count-1)) addCopy(item);
    copies.forEach((copy,index)=>{ copy.visible=index<count-1; });
    return [item,...copies.slice(0,Math.max(0,count-1))];
  }
  /* How much smaller than its neighbours each of the things in one box is.
     Only ever smaller, so nothing reaches past the place it was given. */
  function shareOf(item,k){
    const { things }=item.userData;
    if(!things||things.length<2) return { w:1, h:1 };
    const rough=things.map(t=>roughSize(t.name)||{ w:4, h:6 });
    const own=rough[k%things.length];
    const top=Math.max(...rough.map(r=>r.h)), wide=Math.max(...rough.map(r=>r.w));
    return { w:Math.max(0.78,Math.min(1,own.w/wide)), h:Math.max(0.6,Math.min(1,own.h/top)) };
  }
  /* A copy at its own size, foot where the plain one's was. The first is the
     one a hand picks up, and keeps the size it was given. */
  function ownSize(item,visual,k,w,h){
    const share=k?shareOf(item,k):{ w:1, h:1 };
    const width=w*share.w, aspect=visual.userData.aspect;
    return { w:width, h:Math.max(0.8,Math.min(h*share.h,aspect?width*aspect:Infinity)) };
  }
  /* The k-th of the things something is made of, drawn or not yet. */
  function thingVisual(item,k){
    if(!k) return item;
    const copies=item.userData.displayCopies;
    while(copies.length<k) addCopy(item);
    const copy=copies[k-1];
    if(!copy.visible){
      const size=ownSize(item,copy,k,item.scale.x,item.scale.y);
      copy.scale.set(size.w,size.h,item.scale.z);
      copy.position.copy(item.position);
      copy.rotation.set(copy.userData.kindTurn||0,0,0);
    }
    return copy;
  }

  /* An item under a riser: as wide and deep as the gap lets it be, at the
     riser's place on the shelf, with its label just above the riser's top. */
  function placeUnder(m,sh,{ offset, out=0, w, h, d }){
    const kind=m.userData.kind||'container';
    const visuals=ensureDisplayCopies(m,1);
    if(m.userData.organizer) m.userData.organizer.visible=false;
    const iw=Math.max(1,Math.min(naturalItemWidth(kind,m.userData.size),w*0.8,KIND_MAX_W[kind]||10));
    const ih=Math.max(1,Math.min(m.userData.baseH||m.scale.y,h));
    const id=Math.max(1,Math.min(KIND_DEPTH[kind]||6,d*0.5));
    const at=pointOnSurface(sh,offset,ITEM_NORMAL_OFFSET+out);
    visuals[0].scale.set(iw,ih,id);
    visuals[0].position.set(at.x,itemYForSurface(sh,ih),at.z);
    visuals[0].rotation.y=surfaceRotationY(sh);
    visuals[0].userData.depthRank=0;
    m.userData.visualUnitCount=1;
    const lp=pointOnSurface(sh,offset,ITEM_NORMAL_OFFSET+out+id/2+0.5);
    m.userData.label.position.set(lp.x,itemYForSurface(sh,ih)+ih/2+0.5,lp.z);
  }

  function ensureOrganizerCopies(organizer,count){
    const copies=organizer.userData.displayCopies;
    while(copies.length<Math.max(0,count-1)){
      const data=organizer.userData;
      organizer.userData={};
      const copy=organizer.clone(true);
      organizer.userData=data;
      copy.userData={isOrganizerCopy:true,type:data.type,spec:data.spec};
      copy.name=`organizer-copy-${copies.length+1}-${data.type}`;
      scene.add(copy);
      copies.push(copy);
    }
    copies.forEach((copy,index)=>{ copy.visible=index<count-1; });
    return [organizer,...copies.slice(0,Math.max(0,count-1))];
  }

  /* What stands under a shelf riser takes no slot of its own: it is drawn in
     the riser's gap, the way the wall view packs it. One per riser. */
  function tuckedUnder(onShelf){
    const underOf=new Map();
    onShelf.forEach(m=>{
      const id=m.userData.underHost;
      if(!id) return;
      const host=onShelf.find(h=>h!==m&&h.userData.itemId===id&&!h.userData.underHost&&isShelfRiser(h.userData.organizer));
      if(host&&!underOf.has(host)) underOf.set(host,m);
    });
    return underOf;
  }

  /* One shelf's row, measured and packed (shelfPack.js): what each thing in
     `here` is drawn as and where along the shelf it stands. Moves nothing,
     so a drag can also ask how the row stands without the thing in hand. */
  function planRow(sh, here, underOf, settling=false){
    const n=Math.max(1,here.length);
    /* `gap` is the pitch to the next board, and for a surface with nothing
       above it (a garage rack's top shelf, a wall shelf) the builder says so
       and the headroom is open. maxH keeps a little air under the next board
       so items read as sitting on the shelf; the fit verdict further down
       asks the physical question and uses the clearance. */
    const gapRaw=sh.gap||gapAbove[sh.index]||8;
    const gap=sh.openAbove?Math.max(gapRaw,OPEN_HEADROOM):gapRaw;
    const maxH=Math.max(1.6,gap-1.4);
    const usable=sh.length||(W-2*T-2);
    const cell=usable/n;
    /* How deep this particular surface is. For a cabinet or a reach-in the
       room depth IS the shelf depth, but for a walk-in or an L-run, D is
       the depth of the ROOM: 72 inches of floor, against shelves the
       builder makes 8 to 18 inches deep. Clamping to D let an organizer
       render far past the shelf it was sitting on. Builders whose surfaces
       differ from the room publish `depth`; the rest are the room. */
    const shelfD=surfaceDepth(sh);
    /* A drawer is drawn pulled out less far than its box is deep, and
       an organizer with no product behind it is drawn to the surface.
       Draw it to the drawer as drawn; judge it against the box. */
    const drawD=Number(sh.drawDepth)||shelfD;
    const rows=here.map(m=>{
      const kind=m.userData.kind||'container';
      const organizer=m.userData.organizer||null;
      const row={ m, kind, organizer, under:null };
      if(!organizer){
        row.unitGap=sh.kind==='rod'?0.8:1.1;
        // Never wall to wall: a thing on a short run still has room to slide.
        row.unitW=Math.min(naturalItemWidth(kind,m.userData.size),KIND_MAX_W[kind]||10,usable*0.86);
        row.units=representativeItems?visualUnitCount({
          availableWidth:cell*0.86,kind,size:m.userData.size,surface:sh.kind,organizerType:null,
        }):1;
        const { fix }=m.userData;
        if(!settling&&fix) Object.assign(row,{ unitW:fix.w, units:fix.n, unitGap:fix.gap });
        return row;
      }
      const spec=organizer.userData.spec;
      const type=organizer.userData.type;
      const maxDims=spec.maxDims||{};
      const productDims=spec.productDims||{};
      const rack=type==='riser'&&spec.needType==='can-riser';
      row.spec=spec; row.type=type; row.rack=rack;
      row.naturalW=Number(productDims.w)||naturalOrganizerWidth(type,maxDims);
      // What the product actually claims to be, before any clamping.
      row.requestedD=Number(productDims.d)||Number(maxDims.d_in)||0;
      row.d=Number(productDims.d)||Math.min(
        Number(maxDims.d_in)||Math.max(5,(sh.itemDepth||6)*1.28),Math.max(5,drawD*0.94));
      const typicalH=type==='turntable'?1.3:rack?12:type==='riser'?5.5:type==='divider'?2.4:type==='tray'?1.8:type==='basket'?6.5:6;
      const baseH=Math.min(typicalH,Number(maxDims.h_in)||Math.max(2,maxH*0.62),
        Math.max(0.8,type==='riser'&&!rack?maxH*0.5:maxH-0.8));
      row.under=underOf&&underOf.get(m)||null;
      const underH=row.under?Math.min(row.under.userData.baseH||row.under.scale.y,Math.max(1.6,maxH*0.45)):0;
      /* A riser with something under it stands tall enough to clear it. */
      row.h=Math.max(Number(productDims.h)||baseH,
        row.under?Math.min(underH+1.2,Math.max(0.8,maxH-0.8)):0);
      row.requestedQty=Math.max(1,Number(spec.qty)||1);
      row.available=spec.source==='plan'?usable:cell;
      row.fitQty=Math.max(1,Math.floor((row.available+1)/(row.naturalW+1)));
      row.visibleQty=Math.min(row.requestedQty,row.fitQty);
      row.unitW=type==='turntable'?Math.min(row.naturalW,row.d):Math.min(row.naturalW,Number(productDims.w)?row.naturalW:usable);
      row.pack={
        type, qty:row.visibleQty,
        minW:Number(productDims.w)?row.unitW:Math.min(row.unitW,MIN_ORGANIZER_W[type]||row.unitW),
        levels:type==='clear-bin'&&!sh.openAbove?Math.max(1,Math.floor(maxH/Math.max(1,row.h))):1,
        shares:type==='riser'&&!rack,
      };
      const { fix }=m.userData;
      if(!settling&&fix){
        row.unitGap=fix.gap; row.unitW=fix.w; row.d=fix.d; row.visibleQty=fix.drawn;
        row.h=row.under?Math.max(fix.h,Math.min(underH+1.2,Math.max(0.8,maxH-0.8))):fix.h;
        row.pack={ type, qty:fix.drawn, across:fix.across, high:fix.high, free:fix.top?fix.w-fix.top:0 };
      }
      return row;
    });
    const columns=packShelf(rows.map(r=>({ unitW:r.unitW, units:r.units, gap:r.unitGap, organizer:r.pack })),usable,{ keep:!settling });
    return { rows, columns, gap, maxH, usable, shelfD, drawD, over:columns.length&&columns[0].over||0 };
  }

  /* ---------- the front of a shelf and the back ----------

     Saawan, 12-24: "what if the shelf is deep enough and wanted to have
     something in the front of the shelf and something in the back". A thing
     can be sent behind (`lane`, as the wall view saves it), and then the rest
     come to the front edge and it stands at the back. Only where there is
     room: what is in front of it and it, front to back, are no deeper than
     the shelf. One there is no room for stays in front and keeps its wish, so
     it goes back once the way is clear. */
  const EDGE=0.25;         // from a thing to the shelf's edge, and between the two rows
  const looseDepth=(sh,kind,shelfD)=>Math.min(sh.itemDepth||shelfD*0.55,KIND_DEPTH[kind]||6);
  const liesOn=(sh,kind)=>!!sh.lies&&(kind==='bottle'||kind==='can');

  /* ---------- a thing keeps its size ----------

     Saawan, 12-24: "when moving the objects, they should not necessarily
     change the size and shape". Every size used to come from the shelf a
     thing stood on at that moment, so a move made it taller, narrower, or
     one jar where there were three, and its new neighbours with it. Now the
     shelf the plan chose gives a thing its size, once, before anything that
     was moved is put where it is. After that a shelf can be too full
     (packShelf `keep`, overOf), and nothing on it is made to fit. */
  function settleSizes(){
    const byHome=new Map();
    homes.forEach(q=>byHome.set(q.home,(byHome.get(q.home)||[]).concat(q)));
    byHome.forEach((list,index)=>{
      const sh=surfaces.find(s=>s.index===index);
      if(!sh) return;
      const plan=planRow(sh,list.sort((a,b)=>a.idx-b.idx).map(q=>q.m),null,true);
      // Three rows were planned from how deep each thing is: no thing here is deeper than its row.
      const rowD=list.some(q=>q.m.userData.lane>1)?(plan.drawD-EDGE*4)/3:Infinity;
      plan.rows.forEach((row,i)=>{
        const col=plan.columns[i], { userData }=row.m;
        if(row.organizer){
          userData.fix={ w:col.unitW, h:row.h, d:row.type==='turntable'?col.unitW:row.d, gap:col.gap, across:col.across, high:col.high,
            drawn:Math.min(row.visibleQty,col.across*col.high), maxH:plan.maxH, top:col.top?col.top.width:0 };
          return;
        }
        const host=col.on!=null?plan.rows[col.on]:null, base=userData.baseH||row.m.scale.y;
        userData.fix={ w:col.unitW, n:col.units, gap:col.gap,
          h:liesOn(sh,row.kind)?Math.min(base,plan.shelfD*0.8):sh.kind==='rod'?base:Math.max(1.2,Math.min(base,plan.maxH-(host?host.h:0))),
          d:host?Math.min(host.d*0.6,KIND_DEPTH[row.kind]||6):liesOn(sh,row.kind)?Math.min(KIND_DEPTH[row.kind]||6,plan.shelfD*0.55):Math.min(rowD,looseDepth(sh,row.kind,plan.shelfD)) };
      });
    });
    /* What its owner added has no shelf of the plan's: a single thing at the
       size its name says, and a bin that any shelf here can take. */
    const boards=surfaces.filter(s=>s.kind==='shelf'), on=boards.length?boards:surfaces;
    const least=f=>Math.min(...on.map(f));
    items.forEach(m=>{
      const u=m.userData;
      if(u.fix) return;
      if(!u.bin){
        u.fix={ w:Math.max(1.5,Math.min(u.ownW||naturalItemWidth(u.kind,u.size),KIND_MAX_W[u.kind]||10)), n:1, gap:1.1, h:u.baseH, d:KIND_DEPTH[u.kind]||6 };
        return;
      }
      const head=least(s=>{ const g=s.gap||gapAbove[s.index]||8; return (s.openAbove?Math.max(g,OPEN_HEADROOM):g)-1.4; });
      u.fix={ w:Math.min(HAND_BIN_W,least(s=>s.length||W)), h:Math.max(3,Math.min(6,head-0.8)), d:Math.max(5,Math.min(13,least(s=>(Number(s.drawDepth)||surfaceDepth(s))*0.94))),
        gap:PACK_GAP, across:1, high:1, drawn:1, maxH:Math.max(4,head), top:0 };
    });
  }

  /* Things standing in front of others are far enough forward to clear them,
     past the shelf's edge if that is what it takes. */
  function pushForward(plan, isBack){
    const { columns, drawD }=plan, back=columns.filter(isBack);
    columns.forEach(c=>{
      if(isBack(c)||c.on!=null) return;
      const behind=back.filter(b=>Math.abs(b.center-c.center)<(b.width+c.width)/2-0.05);
      if(!behind.length) return;
      const clear=-drawD/2+EDGE*2+Math.max(...behind.map(b=>b.deep))+c.deep/2-ITEM_NORMAL_OFFSET;
      c.out=Math.max(c.out,Math.min(clear,drawD/2));
    });
    columns.forEach(c=>{ if(c.on!=null) c.out=columns[c.on].out; });
  }
  /* More than fits side by side stands two deep, where the shelf is deep
     enough for that. Clothes on a rod are pushed together instead: a hanger
     is an inch or two, whatever the width of the shirt on it. */
  function crowd(sh, plan){
    if(sh.kind==='rod'){ plan.over=Math.max(0,plan.over-plan.usable); return; }
    const row=plan.columns.filter(c=>c.on==null);
    row.forEach(c=>{ c.back=plan.rows[plan.columns.indexOf(c)].m.userData.lane>0; });
    plan.over=twoDeep(row,plan.usable,hasBack(sh)?plan.drawD-EDGE*3:0);
    if(!row.some(c=>c.rank)){ row.forEach((c,i)=>{ c.rank=i%2; }); }
    row.forEach(c=>{ c.out=(c.rank?-1:1)*Math.max(0,(plan.drawD-c.deep)/2-EDGE)-ITEM_NORMAL_OFFSET; });
    plan.columns.forEach(c=>{
      if(c.on==null) return;
      const host=plan.columns[c.on], part=host.width/2, side=plan.columns.indexOf(c)<c.on?-1:1;
      c.center=host.center+side*part/2; host.top.center=host.center-side*part/2;
    });
    pushForward(plan,c=>c.rank===1);
  }
  const hasBack=sh=>!['door','rod','pegboard'].includes(sh.kind)&&!sh.lies&&(Number(sh.drawDepth)||surfaceDepth(sh))>=8;
  function planShelf(sh, here, underOf){
    let backs=hasBack(sh)?here.filter(m=>m.userData.lane>0):[];
    const forced=[];
    for(;;){
      const fronts=here.filter(m=>!backs.includes(m));
      const plan=planRow(sh,fronts,underOf);
      const { drawD }=plan;
      const deepOf=row=>row.m.userData.fix.d;
      plan.behind=new Set(backs);
      plan.columns.forEach((col,i)=>{ col.deep=deepOf(plan.rows[i]); });
      plan.columns.forEach(col=>{
        const from=col.on==null?col:plan.columns[col.on];
        col.out=backs.length?Math.max(0,(drawD-from.deep)/2-EDGE)-ITEM_NORMAL_OFFSET:0;
      });
      if(plan.over){
        // No room side by side: all of it together, two deep.
        const all=backs.length?planRow(sh,here,underOf):plan;
        all.behind=plan.behind;
        all.columns.forEach((col,i)=>{ col.deep=deepOf(all.rows[i]); });
        all.over=all.over||plan.over;
        crowd(sh,all);
        return all;
      }
      if(!backs.length) return plan;
      // Along the shelf, how much of its depth the front row takes.
      const front=plan.columns.filter(c=>c.on==null).map(c=>({ a:c.center-c.width/2, b:c.center+c.width/2, deep:c.deep })).sort((p,q)=>p.a-q.a);
      const half=plan.usable/2, taken=[], late=[];
      /* With a third row on the shelf, the one in the middle stands just
         behind the front, and leaves the back row its depth. */
      const far=Math.max(...backs.map(m=>m.userData.lane)), isMid=m=>far>1&&m.userData.lane<far;
      const mids=backs.filter(isMid), last=backs.filter(m=>!isMid(m));
      const lastD=mids.length?Math.max(...last.map(m=>m.userData.fix.d))+EDGE:0, middle=[];
      [...(mids.length?planRow(sh,mids,underOf).rows:[]),...planRow(sh,last,underOf).rows].forEach(row=>{
        const deep=deepOf(row), mid=isMid(row.m), own=mid?middle:taken;
        const shut=front.concat(mid?[]:middle).filter(f=>f.deep+deep+(mid?lastD:0)+EDGE*3>drawD).concat(own).sort((p,q)=>p.a-q.a);
        const open=[];
        let x=-half;
        shut.forEach(s=>{ if(s.a-x>0.5) open.push([x,s.a]); x=Math.max(x,s.b); });
        if(half-x>0.5) open.push([x,half]);
        // Behind where it stood: between the two it stood between.
        const k=fronts.filter(m=>m.userData.slot<row.m.userData.slot).length;
        const near=!front.length?0:(k?(front[k-1]||front[front.length-1]).b:-half)/2+(front[k]?front[k].a:half)/2;
        let best=null;
        open.forEach(([a,b])=>{
          const col=packShelf([{ unitW:row.unitW, units:row.units, gap:row.unitGap, organizer:row.pack }],b-a,{ keep:true })[0];
          if(col.squeezed) return;
          const at=Math.max(a+col.width/2,Math.min(b-col.width/2,near));
          if(!best||Math.abs(at-near)<Math.abs(best.center-near)) best=Object.assign(col,{ center:at });
        });
        /* No room behind, and its owner said to put it there anyway. */
        if(!best&&row.m.userData.tight){
          best=packShelf([{ unitW:row.unitW, units:row.units, gap:row.unitGap, organizer:row.pack }],plan.usable,{ keep:true })[0];
          best.center=Math.max(best.width/2-half,Math.min(half-best.width/2,near));
          forced.push(best);
        }
        if(!best){ late.push(row.m); return; }
        best.deep=deep;
        best.out=-Math.max(0,(drawD-deep)/2-EDGE)-ITEM_NORMAL_OFFSET;
        const stood={ a:best.center-best.width/2-0.5, b:best.center+best.width/2+0.5, deep:0 };
        if(mid){
          stood.deep=Math.max(0,...front.filter(f=>f.a<stood.b&&f.b>stood.a).map(f=>f.deep))+EDGE+deep;
          best.out=drawD/2-EDGE-stood.deep+deep/2-ITEM_NORMAL_OFFSET;
        }
        own.push(stood);
        plan.rows.push(row); plan.columns.push(best);
      });
      if(!late.length){
        if(forced.length) pushForward(plan,c=>plan.behind.has(plan.rows[plan.columns.indexOf(c)].m));
        return plan;
      }
      forced.length=0;
      backs=backs.filter(m=>!late.includes(m));
    }
  }

  /* Whether a thing stands at the back, and whether it could; null on a shelf
     with no back to speak of. */
  function depthOf(item){
    const sh=surfaces.find(s=>s.index===item.userData.shelfIndex);
    if(!sh||!hasBack(sh)||item.userData.isUnder||hostOf(item)) return null;
    if(item.userData.atBack) return { back:true, can:true, inches:surfaceDepth(sh) };
    const { lane:was, tight }=item.userData;
    item.userData.lane=1; item.userData.tight=false;
    const onShelf=items.filter(m=>m.userData.shelfIndex===sh.index), underOf=tuckedUnder(onShelf), tucked=new Set([...underOf.values(),...stacksOn(sh,onShelf).keys()]);
    const plan=planShelf(sh,onShelf.filter(m=>!tucked.has(m)).sort((a,b)=>a.userData.slot-b.userData.slot),underOf);
    const can=plan.behind.has(item)&&!plan.over;
    item.userData.lane=was; item.userData.tight=tight;
    return { back:false, can, inches:surfaceDepth(sh) };
  }
  function setDepth(item, back, anyway=false){
    const at=depthOf(item);
    if(!at||(back&&!at.can&&!anyway)) return false;
    // The back is behind every row there is.
    item.userData.lane=back?Math.max(1,...items.filter(m=>m!==item&&m.userData.shelfIndex===item.userData.shelfIndex).map(m=>m.userData.lane||0)):0;
    item.userData.tight=!!back&&!at.can;
    reflow();
    return true;
  }

  /* The place in a shelf's row that a thing let go at `offset` takes. */
  function slotFor(sh, offset, item){
    const onShelf=items.filter(m=>m!==item&&m.userData.shelfIndex===sh.index);
    const underOf=tuckedUnder(onShelf), tucked=new Set([...underOf.values(),...stacksOn(sh,onShelf).keys(),...ridersOf(item)]);
    const here=onShelf.filter(m=>!tucked.has(m)).sort((a,b)=>a.userData.slot-b.userData.slot);
    if(!here.length) return 0;
    const plan=planShelf(sh,here,underOf), at=new Map(plan.rows.map((r,i)=>[r.m,plan.columns[i].center]));
    const fronts=here.filter(m=>!plan.behind.has(m));
    const k=slotForOffset(fronts.map(m=>at.get(m)),offset);
    let slot=k?here.indexOf(fronts[k-1])+1:0;
    // Among those behind that spot, by where they stand.
    while(slot<here.length&&plan.behind.has(here[slot])&&at.get(here[slot])<offset) slot++;
    return slot;
  }

  /* Put one drawn unit on its shelf: `along` it, `out` from its middle, its
     foot `up` from the board. */
  function stand(visual, sh, { along, out=0, up=0, w, h, d, yaw=0 }){
    const at=pointOnSurface(sh,along,ITEM_NORMAL_OFFSET+out);
    visual.scale.set(w,h,d);
    visual.position.set(at.x,itemYForSurface(sh,h)+up,at.z);
    visual.rotation.y=surfaceRotationY(sh)+yaw;
  }

  function drawOrganized(sh, row, col, plan){
    const { m, kind, organizer, spec, type, rack, under }=row;
    const { maxH, shelfD }=plan, { fix }=m.userData;
    const orgW=col.unitW, orgH=row.h, orgD=row.d;
    const pitch=orgW+col.gap;
    const drawn=Math.min(row.visibleQty,col.across*col.high);
    const organizerVisuals=ensureOrganizerCopies(organizer,drawn);
    organizerVisuals.forEach((visual,k)=>{
      const level=Math.floor(k/col.across);
      const inRow=Math.min(col.across,drawn-level*col.across);
      models.dress(visual,type,orgW,orgH,orgD,spec);
      stand(visual,sh,{ along:col.center+((k%col.across)-(inRow-1)/2)*pitch, out:col.out, up:level*orgH, w:orgW, h:orgH, d:orgD });
    });

    const tall=rack&&isTallRack(orgH);
    const spots=contentsOf({
      type, tall, tiers:RACK_TIERS, tierY:rack?t=>rackTierY(orgH,t):null,
      w:orgW, h:orgH, d:orgD, floor:FLOOR_IN[type]||0.45,
      across:col.across, high:Math.min(col.high,Math.ceil(drawn/col.across)), pitch,
      kind, size:m.userData.size, baseH:m.userData.baseH||m.scale.y, maxH:Math.max(fix.maxH,orgH+1.2),
      top:fix.top?{ center:col.top?col.top.center-col.center:0, width:fix.top }:null,
      want:m.userData.listed?m.userData.things.length:0,
    });
    /* A list its owner made is drawn as many as it says; an empty one is an
       empty box. */
    const held=m.userData.listed?Math.min(spots.length,Math.max(1,m.userData.things.length)):spots.length;
    const visuals=ensureDisplayCopies(m,representativeItems||m.userData.listed?held:1);
    if(m.userData.listed) m.visible=m.userData.things.length>0;
    let topY=0;
    visuals.forEach((visual,k)=>{
      const s=spots[k];
      /* Copy 0 IS the draggable item, so it takes no wobble. */
      const wobble=k?displayJitter(m.userData.itemId||m.userData.name,k):null;
      if(kind==='bottle'||kind==='can') visual.rotation.x=0;
      const own=ownSize(m,visual,k,s.w,s.h);
      stand(visual,sh,{ along:col.center+s.x, out:col.out+s.z, up:s.y, w:own.w, h:own.h, d:s.d, yaw:wobble?wobble.yaw*WOBBLE_YAW:0 });
      visual.userData.depthRank=0;
      topY=Math.max(topY,s.y+s.h);
    });
    m.userData.visualUnitCount=visuals.length;

    organizer.visible=true;
    organizer.userData.requestedQty=row.requestedQty;
    organizer.userData.visibleQty=row.visibleQty;
    organizer.userData.unplaced=Math.max(0,row.requestedQty-row.visibleQty);
    /* An organizer travels with its item, so after a drag it sits on
       the item's new row; the summary counts zones from this. */
    organizer.userData.shelfIndex=sh.index;
    /* The question is whether the product AS SOLD fits, so compare the depth
       it claims, not the depth it was clamped to. Height is the same
       question: does the product clear the board above, not does it clear it
       with the drawing's air to spare. A drawer says its own interior height
       here, because there is no board above a drawer's contents, only the
       drawer box. */
    organizer.userData.fits=row.requestedQty<=row.fitQty&&row.naturalW<=row.available&&
      (!row.requestedD||row.requestedD<=shelfD)&&orgH<=Math.max(maxH,surfaceClearance(sh));
    if(under) placeUnder(under,sh,{ offset:col.center, out:col.out, w:orgW, h:orgH*0.74, d:orgD });
    return { labelY:Math.max(topY,orgH*col.high), front:orgD/2 };
  }

  function drawLoose(sh, row, col, plan){
    const { m, kind }=row;
    const { maxH, drawD }=plan, { fix }=m.userData;
    const unitCount=col.units, w=col.unitW;
    /* On a bottle rack a bottle lies on its side, neck out: it is as tall
       there as it is wide, and its length runs front to back. */
    const lies=liesOn(sh,kind);
    /* Up on a riser it stands at the riser's height, under the same board. */
    const host=col.on!=null?plan.rows[col.on]:null;
    const up=host?host.h:0;
    /* Clothes off the rod are folded to the shelf; everything else is as tall
       here as anywhere. */
    const itemH=lies?w:kind==='garment'&&sh.kind!=='rod'?Math.max(1.2,Math.min(fix.h,maxH-up)):fix.h;
    const itemD=fix.d;
    const visuals=ensureDisplayCopies(m,unitCount);
    /* Two ranks where the shelf is deep enough for one, so a stocked shelf
       reads as depth rather than as a line of identical fronts. Odd copies
       go to the back rank, which puts them in the gaps the even ones leave;
       the lateral spacing is unchanged, so no extra maths is needed to
       make them peek through. */
    const rankStep=plan.behind.size?0:depthRankStep({ surface:sh,shelfDepth:drawD,itemDepth:itemD,unitCount,inOrganizer:!!host });
    visuals.forEach((visual,k)=>{
      /* Copy 0 IS the draggable item. It stays canonical (front rank, no
         wobble) so dragging and every test that reads an item's position see
         exactly where it is. Only display copies move. */
      const wobble=k?displayJitter(m.userData.itemId||m.userData.name,k):null;
      const back=k&&rankStep&&k%2?rankStep:0;
      if(kind==='bottle'||kind==='can') visual.rotation.x=lies?Math.PI/2:0;
      const own=lies?{ w, h:itemH }:ownSize(m,visual,k,w,itemH);
      stand(visual,sh,{
        along:col.center+(k-(unitCount-1)/2)*(w+col.gap),
        out:col.out-back+(wobble?wobble.depth*itemD*WOBBLE_DEPTH:0), up, w:own.w, h:own.h, d:itemD,
        yaw:wobble?wobble.yaw*WOBBLE_YAW:0,
      });
      if(lies) visual.scale.set(w,fix.h,w);
      visual.userData.depthRank=back?1:0;
    });
    m.userData.visualUnitCount=unitCount;
    return { labelY:up+itemH, front:itemD/2 };
  }

  function reflow(){
    // What is on a thing goes where that goes.
    items.filter(m=>!m.userData.onHost).forEach(foot=>ridersOf(foot).forEach(m=>Object.assign(m.userData,{ shelfIndex:foot.userData.shelfIndex, slot:foot.userData.slot+0.5, lane:0, topY:0 })));
    surfaces.forEach(sh=>{
      const onShelf=items.filter(m=>m.userData.shelfIndex===sh.index);
      const underOf=tuckedUnder(onShelf);
      const tucked=new Set(underOf.values());
      onShelf.forEach(m=>{ m.userData.isUnder=tucked.has(m); });
      const stacks=stacksOn(sh,onShelf);
      stacks.forEach((_,m)=>tucked.add(m));
      const here=onShelf.filter(m=>!tucked.has(m))
        .sort((a,b)=>a.userData.slot-b.userData.slot);
      here.forEach((m,i)=>{ m.userData.slot=i; });
      const n=here.length;
      if(!n) return;
      const plan=planShelf(sh,here,underOf);
      sh.overBy=plan.over;
      onShelf.forEach(m=>{ m.userData.atBack=plan.behind.has(m); });
      plan.rows.forEach((row,i)=>{
        const col=plan.columns[i];
        const { labelY, front }=row.organizer?drawOrganized(sh,row,col,plan):drawLoose(sh,row,col,plan);
        row.m.userData.topY=labelY;
        row.m.userData.stoodAt={ along:row.organizer?col.top?col.top.center:col.center:col.center, out:col.out };
        const lift=n>3?(i%2)*2.2:0;
        const center=col.top?col.top.center:col.center;
        const at=pointOnSurface(sh,center,ITEM_NORMAL_OFFSET+col.out+front+0.5);
        /* A thing on a rod hangs, so its label sits by its own middle. */
        const m=row.m;
        m.userData.label.position.set(at.x,
          sh.kind==='rod'||sh.kind==='pegboard'?m.position.y+m.scale.y/2+0.5+lift:sh.y+labelY+0.5+lift, at.z);
      });
      stacks.forEach((host,m)=>{
        const { stoodAt, topY:up }=host.userData, { fix, kind }=m.userData;
        const h=kind==='garment'?Math.max(1.2,Math.min(fix.h,6)):fix.h;
        ensureDisplayCopies(m,1);
        if(kind==='bottle'||kind==='can') m.rotation.x=0;
        stand(m,sh,{ along:stoodAt.along, out:stoodAt.out, up, w:fix.w, h, d:Math.min(fix.d,Math.max(3,host.userData.fix.d)) });
        Object.assign(m.userData,{ stoodAt, topY:up+h, visualUnitCount:1 });
        const at=pointOnSurface(sh,stoodAt.along,ITEM_NORMAL_OFFSET+stoodAt.out+fix.d/2+0.5);
        m.userData.label.position.set(at.x, sh.y+up+h+0.5, at.z);
      });
    });
    requestRender();
  }

  /* By how many inches a thing where it now stands is more than its shelf
     holds: across the shelf, under the board above, past the front edge. Null
     when it fits. Asked after a move, for the owner to say whether it stays. */
  function overOf(item){
    const sh=surfaces.find(s=>s.index===item.userData.shelfIndex), u=item.userData;
    if(!sh||u.isUnder||!u.fix) return null;
    const flat=sh.kind==='rod'||sh.kind==='pegboard', lies=liesOn(sh,u.kind)&&!u.organizer;
    const more=v=>(v>0.25?v:0);
    const over={ wide:more(sh.overBy||0), tall:flat?0:more(Math.max(u.topY,...ridersOf(item).map(m=>m.userData.topY||0))-surfaceClearance(sh)), deep:flat?0:more((lies?u.fix.h:u.fix.d)-surfaceDepth(sh)) };
    return over.wide||over.tall||over.deep?over:null;
  }

  /* ---------- carrying ----------

     Everything that is one thing to the hand: the item, the copies drawn
     with it, and the organizer it travels in. A drag used to lift the item
     alone, hide its copies and leave its bin standing on the shelf until it
     was dropped. */
  const shownCopies=o=>(o.userData.displayCopies||[]).filter(c=>c.visible);
  function groupOf(item){
    return [item,...ridersOf(item)].flatMap(m=>{
      const org=m.userData.organizer;
      return [m,...shownCopies(m),...(org&&org.visible?[org,...shownCopies(org)]:[])];
    });
  }
  /* Take what reflow just put on its shelf to `offset` along `to`, `lift`
     inches up. Relative to where it stands, so its parts keep their places. */
  function carry(item, to, offset, lift=0){
    const from=surfaces.find(s=>s.index===item.userData.shelfIndex);
    if(!from) return;
    const target=to||from;
    const group=groupOf(item);
    const box=item.userData.organizer||item;
    const own=surfaceOffsetForPoint(box.position,from);
    const a=pointOnSurface(from,own,ITEM_NORMAL_OFFSET);
    const b=pointOnSurface(target,offset==null?own:offset,ITEM_NORMAL_OFFSET);
    const turn=surfaceRotationY(target)-surfaceRotationY(from);
    const dy=target===from?lift:itemYForSurface(target,item.scale.y)-itemYForSurface(from,item.scale.y)+lift;
    const cos=Math.cos(turn), sin=Math.sin(turn);
    const move=v=>{
      const x=v.x-a.x, z=v.z-a.z;
      v.set(b.x+x*cos+z*sin, v.y+dy, b.z-x*sin+z*cos);
    };
    group.forEach(o=>{ move(o.position); o.rotation.y+=turn; });
    if(item.userData.label) move(item.userData.label.position);
    requestRender();
  }

  /* ---------- gliding ---------- */
  const glide=createGlide();
  const visualsOf=item=>[item,...item.userData.displayCopies].filter(o=>o.visible);
  function organizersOf(item,all=false){
    const org=item.userData.organizer;
    return org?[org,...org.userData.displayCopies].filter(o=>all||o.visible):[];
  }
  const apart=createTeardown({ scene, camera, controls, canvas, items, surfaces, background:COLORS.bg, glide,
    visualsOf, organizersOf, thingVisual, requestRender:()=>requestRender() });
  const around=createMoveAbout({ moved:()=>onTurn(), fitFor:dir=>fitDistance(dir), camera, controls, surfaces, items, apart, requestRender:()=>requestRender(),
    box:new THREE.Box3(new THREE.Vector3(-W/2,0,-D/2),new THREE.Vector3(W/2,H,D/2)) });
  function setCarried(item){ glide.quick(item?groupOf(item).concat(item.userData.label||[]):[]); }
  function gliding(){
    const list=[];
    items.forEach(m=>{ list.push(m,...m.userData.displayCopies); if(m.userData.label) list.push(m.userData.label); });
    organizers.concat(handBins).forEach(o=>{ list.push(o,...o.userData.displayCopies); });
    return list;
  }

  settleSizes();
  upOnTop.forEach(({ line })=>{
    const m=items.find(q=>!q.userData.onHost&&lineOf(q.userData.itemId)===line&&q.userData.fix);
    if(m&&!m.userData.organizer) m.userData.fix.n=Math.max(1,m.userData.fix.n-1);
  });
  reflow();
  /* Everything still owed, not just what some row got partway through. A need
     no row ever matched used to be excluded here, which is how the warning
     under-reported the exact products that failed completely. */
  const unplacedOrganizerQty=[...planOrganizerRemaining.values()]
    .reduce((sum,remaining)=>sum+Math.max(0,remaining),0);
  scene.userData.unplacedOrganizerQty=unplacedOrganizerQty;
  scene.userData.mountedElsewhere=mountedElsewhere;

  /* ---------- headroom for the labels ----------

     The distance chosen above frames the cabinet body, and for a seven-foot
     pantry that put the top of the cabinet on the top edge of the canvas.
     Labels sit ABOVE what they name: the zone label above its shelf, the item
     labels that come up when a sidebar row is hovered above the items on it.
     So the top shelf's item labels drew off the canvas, clipped along their
     top edge: measured on the sample plan, their tops projected to 1.01 in
     normalised device coordinates, where the frame ends at 1. Nearly every
     other setup's scene had the same overhang; nobody saw it because the
     item labels are hidden until the hover that reveals them.

     Every label, shown or hidden, is projected here and the camera backed
     off along its own line of sight until the highest fits with a little
     margin. It only ever moves out, so a scene that already fits is left
     alone. The vertical field of view is fixed, so none of this depends on
     the canvas aspect and it can run before setSize(). Along the line of
     sight a point `rise` above the centre and `front` in front of the target
     projects to rise / ((front + d) · tan(fov/2)); the d where that equals
     the limit is the least the camera can stand back. */
  function fitLabelsInFrame(){
    const LABEL_TOP_LIMIT=0.94;
    const labels=[];
    scene.traverse(node=>{ if(node.userData && node.userData.isLabel) labels.push(node); });
    if(!labels.length) return;
    camera.updateMatrixWorld();
    const right=new THREE.Vector3(), up=new THREE.Vector3(), back=new THREE.Vector3();
    camera.matrixWorld.extractBasis(right, up, back);
    const halfTan=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
    const rel=new THREE.Vector3();
    let dist=camera.position.distanceTo(controls.target);
    for(const label of labels){
      rel.copy(label.position).sub(controls.target);
      rel.y+=label.scale.y*(1-label.center.y);
      const rise=rel.dot(up);
      if(rise<=0) continue;
      const front=-rel.dot(back);
      dist=Math.max(dist, rise/(LABEL_TOP_LIMIT*halfTan)-front);
    }
    dist=Math.min(dist, controls.maxDistance);
    camera.position.copy(back).multiplyScalar(dist).add(controls.target);
    controls.update();
  }
  fitLabelsInFrame();
  const openAt=camera.position.distanceTo(controls.target);

  /* A builder that draws past its box (a fridge or a cabinet with a door
     swung open) names the points it reaches out to, and on a narrow
     canvas the camera backs off until that fits across. A phone showed the
     open fridge doors cut off at both edges. Like the label fit above it
     only ever moves out, so a wide canvas is left as it was. */
  function fitWidthInFrame(){
    const points=scene.userData.framePoints;
    if(!Array.isArray(points)||!points.length) return;
    camera.updateMatrixWorld();
    const right=new THREE.Vector3(), up=new THREE.Vector3(), back=new THREE.Vector3();
    camera.matrixWorld.extractBasis(right, up, back);
    const halfTanH=Math.tan(THREE.MathUtils.degToRad(camera.fov/2))*camera.aspect;
    const rel=new THREE.Vector3();
    let dist=camera.position.distanceTo(controls.target);
    const start=dist;
    for(const [x,y,z] of points){
      rel.set(x,y,z).sub(controls.target);
      const front=-rel.dot(back);
      dist=Math.max(dist, Math.abs(rel.dot(right))/(0.92*halfTanH)-front);
    }
    if(dist<=start) return;
    /* A full-width door swung toward the camera on a phone can need more
       room than the orbit allows, so the limit grows with it. */
    controls.maxDistance=Math.max(controls.maxDistance, dist*1.05);
    camera.position.copy(back).multiplyScalar(dist).add(controls.target);
    controls.update();
  }

  /* A phone's drawing has buttons over its top and down its right side, and
     the opening view was sized for a wide canvas: six of the ten spaces opened
     with their sides cut off, and three with the top shelf under the buttons
     (Saawan's phone review, 12-24). There the whole unit is fitted into what
     the buttons leave free, and the picture is slid to the middle of that.
     `insets` says what they cover, in px; a wide canvas has room for both. */
  const PHONE_PX=600, FIT=0.95;
  let covered={ top:0, right:0, bottom:0, left:0 }, slidView=false;
  const slidBy=new THREE.Vector2();   // the same slide, as a share of half the frame, for the labels
  function readInsets(w){
    const r=w<=PHONE_PX&&insets?insets():null;
    covered={ top:0, right:0, bottom:0, left:0, ...(r||{}) };
  }
  function placeView(){
    const { width:w, height:h }=renderer.getSize(viewSize);
    const x=(covered.right-covered.left)/2, y=(covered.bottom-covered.top)/2;
    const on=!apart.active()&&!!(x||y);
    if(on) camera.setViewOffset(w,h,x,y,w,h); else if(slidView) camera.clearViewOffset();
    slidView=on;
    slidBy.set(on?2*x/w:0, on?-2*y/h:0);
  }
  const viewSize=new THREE.Vector2();
  /* How far back, along `dir`, the whole unit fits in the free part. */
  function fitDistance(dir){
    const { width:w, height:h }=renderer.getSize(viewSize);
    const back=dir.clone().normalize(), right=new THREE.Vector3(0,1,0).cross(back).normalize(), up=back.clone().cross(right);
    const tan=Math.tan(THREE.MathUtils.degToRad(camera.fov/2))*FIT;
    const tanV=tan*Math.max(0.4,(h-covered.top-covered.bottom)/h), tanH=tan*camera.aspect*Math.max(0.4,(w-covered.left-covered.right)/w);
    const points=(scene.userData.framePoints||[]).slice();
    for(const x of [-W/2,W/2]) for(const y of [0,H]) for(const z of [-D/2,D/2]) points.push([x,y,z]);
    const rel=new THREE.Vector3();
    let dist=0;
    for(const p of points){
      rel.fromArray(p).sub(target);
      const front=rel.dot(back);
      dist=Math.max(dist, Math.abs(rel.dot(right))/tanH+front, Math.abs(rel.dot(up))/tanV+front);
    }
    return dist;
  }
  function fitUnitInFrame(w){
    if(w>PHONE_PX) return;
    const dir=camera.position.clone().sub(controls.target), dist=fitDistance(dir);
    if(dist<=dir.length()) return;
    controls.maxDistance=Math.max(controls.maxDistance, dist*1.05);
    camera.position.copy(dir.setLength(dist)).add(controls.target);
    controls.update();
  }

  function setSize(){
    const w=canvas.clientWidth||canvas.parentElement.clientWidth||640;
    const h=canvas.clientHeight||Math.min(innerHeight*0.68, 560)||420;
    renderer.setSize(w, h, false);
    camera.aspect=w/h;
    readInsets(w);
    placeView();
    camera.updateProjectionMatrix();
    if(apart.active()){ apart.resize(); requestRender(); return; }
    /* The opening view, fitted afresh, is what "zoomed in" is measured from.
       Once the reader has moved, a resize leaves them where they are. */
    const near=camera.position.distanceTo(controls.target);
    /* From the start again on a phone: both fits only ever move out, and the
       first one runs before the buttons have settled into fewer rows. */
    if(!turned&&w<=PHONE_PX) camera.position.sub(controls.target).setLength(openAt).add(controls.target);
    if(!turned||!around.zoomed()){ fitWidthInFrame(); fitUnitInFrame(w); }
    if(!turned||camera.position.distanceTo(controls.target)>near) around.settle();
    requestRender();
  }
  setSize();

  /* ---------- zone labels ----------

     The names are drawn by default, which is the whole point of them, but a
     scene with thirteen sprites in it goes to soup fast. Two rules keep it
     readable, both applied per frame because both depend on where the camera
     is right now:

       facing   a walk-in has three storage walls, so at any angle roughly a
                third of the labels belong to a wall the camera is behind.
                Sprites ignore depth (depthTest:false, so they are never buried
                inside a shelf), which means without this they float over the
                front of the room advertising a wall nobody is looking at.

       size     a sprite is sized in world units, so one authored size came
                out 6px tall on a phone looking at a pantry and 26px on a
                desktop looking at a drawer bank, where four names covered
                most of the drawers. Every label is held at one height on
                screen instead, whatever the unit and however far the camera.

     A third keeps each one whole. A label is as wide as its name and starts
     at the unit's left edge, and the field of view is fixed vertically, so a
     phone's canvas (352 pixels across at 390) sees far less width than a
     desktop's at the same label size. Long names ran off the side: "binet:
     top shelf", and a drawer bank's names past the right edge; 16 of the 37
     setups cut at least one. A label wider than the frame is shrunk to fit
     it, and one hanging off either side slides back in along the camera's
     right. Its height, which is what ties it to its shelf, never moves.

     `zoneLabelsOn` is the user's switch and wins over all three. */
  const zoneLabels=[];
  scene.traverse(node=>{ if(node.userData && node.userData.isZoneLabel) zoneLabels.push(node); });
  let zoneLabelsOn=true;
  const camDir=new THREE.Vector3();
  const camRight=new THREE.Vector3();
  const camUp=new THREE.Vector3();
  const inView=new THREE.Vector3();
  const LABEL_SIDE_LIMIT=0.96;
  /* On-screen height of a zone label's pill, in CSS px. The sprite's canvas
     is (13 + 7) · 1.35 units tall for 13px type, so 25px draws 12px text. */
  const LABEL_PX=25;

  function setZoneLabels(on){
    zoneLabelsOn=!!on;
    if(!zoneLabelsOn&&!apart.active()) zoneLabels.forEach(l=>{ l.visible=false; });
    requestRender();
  }

  function updateZoneLabels(){
    /* A name held in hand or chosen is drawn to the unit's scale, which close
       up is a banner. Never more than a shelf's name on screen. */
    const tall=renderer.domElement.clientHeight;
    items.forEach(m=>{
      const l=m.userData.label;
      if(!l||!l.visible||!tall) return;
      const b=l.userData.baseScale||(l.userData.baseScale=l.scale.clone());
      const most=LABEL_PX*1.2/tall*2*camera.position.distanceTo(l.position)*Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
      l.scale.copy(b).multiplyScalar(Math.min(1,most/b.y));
    });
    if(!zoneLabelsOn || !zoneLabels.length) return;
    /* Close up, each thing wears its own tag and the shelf is named beside the
       buttons (viewer3dAround.js). The shelves' names, pushed in from out of
       frame, only piled up over them. */
    if(around.zoomed()){ zoneLabels.forEach(l=>{ l.visible=false; }); return; }
    camera.getWorldDirection(camDir);
    camera.updateMatrixWorld();
    camRight.setFromMatrixColumn(camera.matrixWorld, 0);
    camUp.setFromMatrixColumn(camera.matrixWorld, 1);
    shownLabels.length=0;
    const halfTanV=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
    const halfTanH=halfTanV*camera.aspect;
    const frameH=renderer.domElement.clientHeight;
    for(const label of zoneLabels){
      const n=label.userData.faceNormal;
      // camDir points from the camera into the scene; a surface is visible
      // when its outward normal opposes that.
      label.visible=!n || n.dot(camDir) < -0.12;
      const base=label.userData.baseScale;
      const anchor=label.userData.basePosition;
      if(!anchor || !label.visible) continue;
      /* A sprite is drawn flat to the camera, so in view space its width is
         its x scale and the frame's half width at its depth is
         depth · tan(fov/2) · aspect. */
      inView.copy(anchor).applyMatrix4(camera.matrixWorldInverse);
      const depth=-inView.z;
      if(depth<=0){ label.position.copy(anchor); continue; }
      /* One height on screen for every label (see `size` above); the width
         fit below still wins in a frame too narrow for the whole name. */
      if(base && frameH>0){
        const h=LABEL_PX/frameH*2*depth*halfTanV;
        label.scale.set(base.x*h/base.y, h, 1);
      }
      const half=LABEL_SIDE_LIMIT*depth*halfTanH;
      if(label.scale.x>2*half){
        const fit=2*half/label.scale.x;
        label.scale.set(label.scale.x*fit, label.scale.y*fit, 1);
      }
      const room=half-label.scale.x/2;
      // The frame's middle, when the picture is slid clear of the buttons.
      const mid=slidBy.x*depth*halfTanH;
      const x=Math.min(mid+room, Math.max(mid-room, inView.x));
      label.position.copy(anchor).addScaledVector(camRight, x-inView.x);
      /* The label's box in normalised device coordinates, for the pass
         below: labels sit at different depths, so the screen is the only
         place two of them can be compared. */
      const hw=label.scale.x/2/(depth*halfTanH);
      const ndcY=inView.y/(depth*halfTanV);
      const perY=1/(depth*halfTanV);
      shownLabels.push({
        label, depth, shift:0,
        x0:x/(depth*halfTanH)-hw, x1:x/(depth*halfTanH)+hw,
        y0:ndcY-label.scale.y*label.center.y*perY,
        y1:ndcY+label.scale.y*(1-label.center.y)*perY,
      });
    }
    separateZoneLabels(halfTanV, frameH);
  }

  /* Holding a label at a readable size and sliding it into a narrow frame
     both move it toward its neighbours, and neither rule looked at them. On
     a phone two closet labels, "Upper shelf: right side" and "Upper rod",
     were drawn 17px apart, one pill over the other, and 13 of the 37 setups
     had a pair like it (QA retest, 2026-12-10).

     Labels are taken top to bottom by where their builders put them, which
     is the same every frame, so nothing swaps places mid-orbit. One that
     lands on a label already placed drops just below it, by the least that
     clears it. If that walks the lowest off the bottom of the frame, the
     second pass lifts it back in and carries up only the ones in its way.
     A label with room where it was built is never touched. */
  const shownLabels=[];
  const LABEL_GAP_PX=3;
  const LABEL_BOTTOM_LIMIT=-0.97;
  const overlapsX=(a,b)=>a.x0<b.x1 && b.x0<a.x1;
  function separateZoneLabels(halfTanV, frameH){
    const list=shownLabels;
    if(list.length>1 && frameH>0){
      const gap=LABEL_GAP_PX/frameH*2;
      const move=(e,dy)=>{ e.y0+=dy; e.y1+=dy; e.shift+=dy; };
      list.sort((a,b)=>b.y1-a.y1);
      for(let i=1;i<list.length;i++){
        const e=list[i];
        for(let guard=0;guard<list.length;guard++){
          let hit=null;
          for(let j=0;j<i;j++){
            const p=list[j];
            if(overlapsX(e,p) && e.y1>p.y0-gap && e.y0<p.y1+gap && (!hit || p.y0<hit.y0)) hit=p;
          }
          if(!hit) break;
          move(e, hit.y0-gap-e.y1);
        }
      }
      for(let i=list.length-1;i>=0;i--){
        const e=list[i];
        let floor=LABEL_BOTTOM_LIMIT+slidBy.y;
        for(let j=i+1;j<list.length;j++){
          const p=list[j];
          if(overlapsX(e,p) && p.y1+gap>floor && p.y0<e.y1+gap) floor=p.y1+gap;
        }
        if(e.y0<floor) move(e, floor-e.y0);
      }
      for(const e of list){
        if(e.shift) e.label.position.addScaledVector(camUp, e.shift*e.depth*halfTanV);
      }
    }
    list.length=0;
  }

  if(envTarget) scopeEnvironment(scene, envTarget.texture);

  /* The loop used to run forever at whatever the display refresh rate is,
     rendering an unchanged scene the whole time anyone left the tab open on
     it. Render on demand instead: a frame is scheduled only when something
     could actually look different. OrbitControls' own 'change' event covers
     the camera (drag, wheel, and damping's decay, which keeps firing 'change'
     from inside its own update() until the motion settles below its epsilon,
     which is what keeps this self-sustaining through a coast-to-stop rather
     than freezing one frame in). Everything that moves the scene without
     moving the camera — reflow(), setSize(), setZoneLabels(), and every
     pointer/keyboard interaction in interact.js — calls requestRender()
     itself; see the comments at each call site. */
  function renderFrame(){
    if(disposed) return;
    const flying=apart.fly();
    controls.update();
    const going=around.tick(flying);
    if(slidView===apart.active()) placeView();
    if(!apart.active()) updateZoneLabels();
    /* Drawn on the way to where things are, then put back where they are:
       nothing outside this function ever reads a place in between. */
    const fading=apart.begin();
    const moving=glide.apply(gliding());
    renderer.render(scene, camera);
    drawnFrom.copy(camera.position);
    glide.restore();
    apart.end();
    around.drawn();
    if(moving||flying||fading||going) requestRender();
  }
  function requestRender(){
    if(disposed) return;
    cancelAnimationFrame(raf);
    raf=requestAnimationFrame(renderFrame);
  }
  /* A turn coasts for some 120 frames, and in about half of them nothing on
     screen moves by a pixel anyone could see. Those are not worth drawing: the
     coast stops once the view is this near to where it was last drawn. Measured
     from the last drawing, not the last step, so a slow turn still adds up. In
     px for something as far from the middle as the camera is, so the things on
     the shelves have moved far less. */
  const SEEN_PX=0.15;
  const drawnFrom=new THREE.Vector3(Infinity,0,0);
  function onViewChange(){
    const tall=renderer.domElement.height/renderer.getPixelRatio();
    const px=camera.position.distanceTo(drawnFrom)/camera.position.distanceTo(controls.target)
      *tall/2/Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
    if(!(px<SEEN_PX)) requestRender();
  }
  controls.addEventListener('change', onViewChange);
  requestRender();

  /* Where the reader has turned the drawing to, so a rebuild (a shelf added,
     a product placed) can hand it to the next scene instead of snapping back
     to the opening view. Null until they turn it: an untouched view still
     frames a changed unit afresh. Kept as a direction and a share of the
     unit's size, because the size may be what changed. */
  const onTurn=()=>{ if(!apart.active()) turned=true; };
  controls.addEventListener('start', onTurn);
  function cameraPose(){
    if(!turned) return null;
    const at=apart.home();     // taken apart, the camera is not where the reader left it
    const v=at?at.position.clone().sub(at.target):camera.position.clone().sub(controls.target);
    return { layout:layoutType, dir:v.clone().normalize().toArray(), dist:v.length()/S, slid:around.slid(at) };
  }
  function setCameraPose(pose){
    if(!pose||pose.layout!==layoutType) return;
    turned=true;
    camera.position.fromArray(pose.dir).multiplyScalar(Math.min(controls.maxDistance,Math.max(controls.minDistance,pose.dist*S))).add(controls.target);
    if(pose.slid) around.slideTo(pose.slid);
    controls.update();
    requestRender();
  }

  function dispose(){
    disposed=true;
    controls.removeEventListener('start', onTurn);
    cancelAnimationFrame(raf);
    controls.removeEventListener('change', onViewChange);
    controls.dispose();
    const geometries=new Set(),materials=new Set(),textures=new Set();
    scene.traverse(o=>{
      if(o.geometry) geometries.add(o.geometry);
      if(o.material){
        (Array.isArray(o.material)?o.material:[o.material]).forEach(m=>materials.add(m));
      }
    });
    geometries.forEach(geometry=>geometry.dispose());
    materials.forEach(material=>{
      if(material.map) textures.add(material.map);
      material.dispose();
    });
    textures.forEach(texture=>texture.dispose());
    /* Note: deliberately NOT forcing context loss here. canvas.getContext is
       idempotent per canvas, and #v3d-canvas is permanent (go() only toggles
       screens), so reopening the viewer reuses the one context this canvas
       ever gets — there is nothing accumulating to reclaim. Calling
       forceContextLoss/loseContext instead bricks the canvas: the next open
       cannot obtain a context at all, which is the very failure it looks like
       it would prevent. */
    apart.dispose();
    around.dispose();
    models.dispose();
    renderer.dispose();
  }

  return { scene, renderer, camera, controls, items, organizers, shelves, surfaces, reflow, setSize, dispose,
    requestRender, slotFor, depthOf, setDepth, overOf, ridersOf, carry, setCarried, cameraPose, setCameraPose,
    unplacedOrganizerQty, mountedElsewhere, setZoneLabels, zoneLabelsOn(){ return zoneLabelsOn; },
    /* The space taken apart, box by box (teardown.js). */
    apart,
    /* Closer, further and along, by drag or by button (moveAbout.js). */
    around,
    /* The bins packed by hand, where they now stand, and the places of
       everything drawn here, what is in a bin included. */
    containers(){
      return items.filter(m=>m.userData.bin).map(m=>{
        const { holds:_holds, lane:_lane, tight:_tight, ...bin }=m.userData.bin, { shelfIndex, slot, lane, tight }=m.userData;
        return { ...bin, shelfIndex, slot, ...(lane?{ lane }:{}), ...(lane&&tight?{ tight }:{}) };
      });
    },
    placements(){
      const out=[];
      items.forEach(m=>{
        const { itemId, shelfIndex, slot, lane, tight, bin, isUnder, underHost, onHost }=m.userData;
        if(bin) bin.holds.forEach(h=>out.push({ itemId:h.p.itemId, shelfIndex, slot:h.p.slot, spot:`in:${bin.id}` }));
        else out.push({ itemId, shelfIndex, slot, ...(lane?{ lane }:{}), ...(lane&&tight?{ tight }:{}), ...(isUnder?{ spot:`under:${underHost}` }:onHost?{ spot:`on:${onHost}` }:{}) });
      });
      return out;
    } };
}
