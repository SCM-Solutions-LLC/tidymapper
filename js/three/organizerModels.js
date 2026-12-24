import * as THREE from 'three';

/* The organizers, modelled in inches.

   They used to be a handful of boxes authored in a unit cube and stretched
   to size, so a wall was 4.5% of whatever the bin measured: a wide bin got
   thick ends, a shallow one thin fronts, and every corner was square. Here
   each one is built at the size it will be drawn, from a wall thickness, a
   corner radius and a wire gauge that stay the same whatever that size is.

   The finished geometry is then divided by its own width, height and depth,
   so a model still fills the unit cube and the scene still sets its size by
   scale: everything that reads an organizer's scale as its inches (the fit
   checks, the drag, the tests) goes on doing so.

   One geometry per type and size, and one mesh per material, however many
   times it is drawn. */

const key=(...n)=>n.map(v=>Number(v).toFixed(2)).join('x');

/* ---------- small parts, in inches, y up, standing on y=0 ---------- */

function roundRect(path,w,d,r){
  const x=w/2, y=d/2, c=Math.max(0.01,Math.min(r,x-0.01,y-0.01));
  path.moveTo(-x+c,-y);
  path.lineTo(x-c,-y); path.absarc(x-c,-y+c,c,-Math.PI/2,0,false);
  path.lineTo(x,y-c);  path.absarc(x-c,y-c,c,0,Math.PI/2,false);
  path.lineTo(-x+c,y); path.absarc(-x+c,y-c,c,Math.PI/2,Math.PI,false);
  path.lineTo(-x,-y+c);path.absarc(-x+c,-y+c,c,Math.PI,Math.PI*1.5,false);
  return path;
}

/* A flat shape stood up from y0 by h, with a softened edge. */
function raise(shape,y0,h,soft=0.05){
  const b=Math.min(soft,h/3);
  const g=new THREE.ExtrudeGeometry(shape,{depth:Math.max(0.001,h-2*b),curveSegments:6,
    bevelEnabled:b>0,bevelSize:b,bevelThickness:b,bevelOffset:-b,bevelSegments:2});
  g.translate(0,0,b);
  g.rotateX(-Math.PI/2);
  g.translate(0,y0,0);
  return g;
}
const plate=(w,d,r,y0,h,soft)=>raise(roundRect(new THREE.Shape(),w,d,r),y0,h,soft);
function ring(w,d,r,t,y0,h,soft){
  const shape=roundRect(new THREE.Shape(),w,d,r);
  shape.holes.push(roundRect(new THREE.Path(),w-2*t,d-2*t,Math.max(0.05,r-t)));
  return raise(shape,y0,h,soft);
}
/* Narrower at the foot than the rim, the way a moulded bin draws. */
function taper(g,h,foot){
  const p=g.attributes.position;
  for(let i=0;i<p.count;i++){
    const k=foot+(1-foot)*Math.max(0,Math.min(1,p.getY(i)/h));
    p.setX(i,p.getX(i)*k); p.setZ(i,p.getZ(i)*k);
  }
  g.computeVertexNormals();
  return g;
}
const at=(g,x,y,z)=>g.translate(x,y,z);
function bar(w,h,d,x,y,z){
  const s=new THREE.Shape();
  roundRect(s,w,h,Math.min(w,h)*0.22);
  const b=Math.min(0.05,d/4);
  const g=new THREE.ExtrudeGeometry(s,{depth:d-2*b,curveSegments:3,bevelEnabled:true,bevelSize:b,bevelThickness:b,bevelOffset:-b,bevelSegments:1});
  g.translate(0,0,-(d-2*b)/2);
  return at(g,x,y,z);
}
/* Wire bent through points, its corners rounded. */
function wire(points,gauge=0.1){
  const path=new THREE.CurvePath();
  const v=points.map(p=>new THREE.Vector3(...p));
  let from=v[0];
  for(let i=1;i<v.length-1;i++){
    const a=v[i-1], b=v[i], c=v[i+1];
    const r=Math.min(0.55,a.distanceTo(b)/2.2,b.distanceTo(c)/2.2);
    const p=b.clone().lerp(a,r/a.distanceTo(b)), q=b.clone().lerp(c,r/b.distanceTo(c));
    path.add(new THREE.LineCurve3(from,p));
    path.add(new THREE.QuadraticBezierCurve3(p,b,q));
    from=q;
  }
  path.add(new THREE.LineCurve3(from,v[v.length-1]));
  return new THREE.TubeGeometry(path,Math.max(1,(v.length-1)*7),gauge,6,false);
}
function lathe(profile,segments=48){
  return new THREE.LatheGeometry(profile.map(([x,y])=>new THREE.Vector2(x,y)),segments);
}

function merge(list){
  const parts=list.map(g=>g.index?g.toNonIndexed():g);
  const out=new THREE.BufferGeometry();
  for(const [name,size] of [['position',3],['normal',3],['uv',2]]){
    const total=parts.reduce((n,g)=>n+g.attributes[name].count*size,0);
    const data=new Float32Array(total);
    let i=0;
    for(const g of parts){ data.set(g.attributes[name].array,i); i+=g.attributes[name].array.length; }
    out.setAttribute(name,new THREE.BufferAttribute(data,size));
  }
  list.forEach(g=>g.dispose());
  parts.forEach(g=>g.dispose());
  return out;
}

/* ---------- the models: material name -> its parts ---------- */

/* The floor inside each, above the shelf it stands on: where its contents
   rest. Shared with the scene so a jar stands on the tray and not in it. */
export const FLOOR_IN={ 'clear-bin':0.2, basket:0.35, tray:0.25, divider:0.25, turntable:0.72 };

/* The can rack is three sloped tiers when it is tall enough to be one, and
   a stepped riser when it is not. */
export const RACK_TIERS=3;
export const isTallRack=h=>h>=9;
export function rackTierY(h,tier){
  return isTallRack(h) ? 0.5+tier*(h-1.4)/RACK_TIERS : h*(tier+1)/RACK_TIERS;
}

const BUILD={
  'clear-bin'(w,h,d){
    const r=Math.min(1,w*0.12,d*0.12);
    return {
      clear:[taper(ring(w-0.3,d-0.3,r,0.14,0.08,h-0.2,0.02),h,0.95), plate((w-0.4)*0.95,(d-0.4)*0.95,r*0.9,0.03,0.14)],
      clearRim:[ring(w,d,r+0.05,0.3,h-0.26,0.26), bar(Math.min(3.6,w*0.4),0.34,0.6,0,h-0.2,d/2-0.05)],
      paper:[bar(Math.min(4.2,w*0.5),Math.min(1.5,h*0.3),0.07,0,h*0.46,d/2*0.977)],
    };
  },
  tray(w,h,d){
    const r=Math.min(0.9,w*0.1,d*0.1);
    return { tray:[taper(ring(w,d,r,0.2,0,h),h,0.94), plate(w*0.93,d*0.93,r,0,0.22), ring(w,d,r,0.34,h-0.2,0.2)] };
  },
  basket(w,h,d){
    const r=Math.min(1.6,w*0.16,d*0.16);
    const grip=Math.min(3.4,w*0.32);
    return {
      weave:[taper(ring(w-0.35,d-0.35,r,0.32,0,h-0.2,0.04),h,0.9), plate((w-0.4)*0.9,(d-0.4)*0.9,r,0,0.3)],
      rope:[ring(w,d,r+0.15,0.55,h-0.62,0.62,0.24), taper(ring(w-0.1,d-0.1,r,0.45,0,0.5,0.2),h,0.9)],
      paper:[bar(Math.min(3.8,w*0.36),Math.min(1.6,h*0.28),0.08,0,h*0.5,d/2*0.965)],
      dark:[bar(grip,0.5,0.1,0,h*0.79,d/2-0.09)],
    };
  },
  divider(w,h,d){
    const r=Math.min(0.5,w*0.05), t=0.32, wall=[];
    for(const x of [-1/6,1/6]) wall.push(bar(t*0.8,h*0.82,d-t*1.5,w*x,h*0.45,0));
    wall.push(bar(w/3-t*0.6,h*0.82,t*0.8,w/3,h*0.45,-d*0.08));
    return { wood:[ring(w,d,r,t,0,h,0.07),...wall], woodPale:[plate(w-t,d-t,r,0.02,0.22)] };
  },
  turntable(w,h){
    const R=w/2, lip=Math.min(0.5,h*0.35), top=Math.min(0.72,h*0.8);
    return {
      tray:[
        lathe([[0,0],[R*0.62,0],[R*0.64,0.06],[R*0.62,top*0.46],[0,top*0.46]]),
        lathe([[0,top*0.52],[R-0.35,top*0.52],[R-0.08,top*0.62],[R,top*0.8],[R,top+lip-0.05],[R-0.06,top+lip],[R-0.16,top+lip-0.05],[R-0.2,top],[0,top]]),
      ],
      woodPale:[lathe([[0,top+0.012],[R-0.4,top+0.012],[R-0.4,top]])],
    };
  },
  riser(w,h,d,spec){
    if(spec&&spec.needType==='can-riser'){
      const metal=[], tiers=[];
      if(isTallRack(h)){
        for(const x of [-w/2+0.18,w/2-0.18]) metal.push(
          wire([[x,0.12,d/2-0.2],[x,h-0.12,d/2-0.2],[x,h-0.12,-d/2+0.2],[x,0.12,-d/2+0.2],[x,0.12,d/2-0.2]],0.17));
        for(let t=0;t<RACK_TIERS;t++){
          const y=rackTierY(h,t);
          const n=Math.max(6,Math.round(w/1.3));
          for(let i=1;i<n;i++) metal.push(wire([[-w/2+w*i/n,y-0.1,-d/2+0.25],[-w/2+w*i/n,y-0.1,d/2-0.25],[-w/2+w*i/n,y+0.85,d/2-0.2]],0.07));
          for(const [yy,z] of [[y-0.1,-d/2+0.25],[y-0.1,0],[y+0.9,d/2-0.2]]) metal.push(wire([[-w/2+0.18,yy,z],[w/2-0.18,yy,z]],0.13));
        }
      }else{
        for(let t=0;t<RACK_TIERS;t++){
          const y=rackTierY(h,t), z=d/2-d*(t+0.5)/RACK_TIERS;
          tiers.push(at(plate(w,d/RACK_TIERS-0.06,0.2,0,0.3),0,y-0.3,z));
          tiers.push(bar(w-0.1,Math.max(0.2,y-0.25),0.16,0,(y-0.25)/2,z+d/RACK_TIERS/2-0.14));
        }
        for(const x of [-w/2+0.1,w/2-0.1]) for(let t=0;t<RACK_TIERS;t++){
          const y=rackTierY(h,t);
          tiers.push(bar(0.2,y-0.2,d/RACK_TIERS-0.1,x,(y-0.2)/2,d/2-d*(t+0.5)/RACK_TIERS));
        }
      }
      return { metal, wood:tiers };
    }
    const top=0.5, inset=Math.min(0.9,w*0.08), legs=[];
    for(const x of [-w/2+inset,w/2-inset]) legs.push(
      wire([[x,h-top,d/2-0.7],[x,0.14,d/2-0.5],[x,0.14,-d/2+0.5],[x,h-top,-d/2+0.7]],0.16));
    legs.push(wire([[-w/2+inset,h-top-0.12,-d/2+0.7],[w/2-inset,h-top-0.12,-d/2+0.7]],0.12));
    return { wood:[at(plate(w,d,0.55,0,top,0.1),0,h-top,0)], metalDark:legs };
  },
  'door-rack'(w,h,d){
    const metal=[], y0=0.4;
    for(const x of [-w/2+0.2,w/2-0.2]) metal.push(wire([[x,0.1,-d/2+0.2],[x,h-0.1,-d/2+0.2]],0.18));
    const tiers=Math.max(2,Math.min(6,Math.round(h/9)));
    for(let t=0;t<tiers;t++){
      const y=y0+t*(h-1)/tiers, x=w/2-0.25, z=d/2-0.2, b=-d/2+0.25;
      metal.push(wire([[-x,y+1.9,b],[-x,y+1.9,z],[x,y+1.9,z],[x,y+1.9,b]],0.13));
      metal.push(wire([[-x,y,b],[-x,y,z],[x,y,z],[x,y,b]],0.13));
      const n=Math.max(5,Math.round(w/1.4));
      for(let i=1;i<n;i++) metal.push(wire([[-x+2*x*i/n,y,b],[-x+2*x*i/n,y,z],[-x+2*x*i/n,y+1.9,z]],0.06));
    }
    return { metal };
  },
  'hook-rack'(w,h,d){
    const y=h*0.82, metal=[], n=Math.max(3,Math.min(6,Math.round(w/3.5)));
    for(let i=0;i<n;i++){
      const x=-w/2+w*(i+0.5)/n, z=-d/2+0.5;
      metal.push(wire([[x,y,z],[x,y*0.35,z],[x,y*0.22,z+d*0.35],[x,y*0.3,d/2-0.15],[x,y*0.55,d/2-0.12]],0.14));
    }
    return { wood:[bar(w,Math.min(2.2,h*0.3),0.5,0,y,-d/2+0.25)], metalDark:metal };
  },
};

/* ---------- surfaces drawn in code, no image files ---------- */

function drawn(size,paint){
  if(typeof document==='undefined') return null;
  const c=document.createElement('canvas');
  c.width=c.height=size;
  const g=c.getContext&&c.getContext('2d');
  if(!g) return null;
  paint(g,size);
  const t=new THREE.CanvasTexture(c);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.anisotropy=4;
  return t;
}
/* Over and under strands. ExtrudeGeometry's uvs are in the shape's own units,
   which are inches here, so one repeat is a fixed number of inches of basket
   on a small basket and a large one alike. */
function weaveCanvas(tones){
  return (g,s)=>{
    const n=4, c=s/n;
    g.fillStyle=tones[2]; g.fillRect(0,0,s,s);
    for(let i=0;i<n;i++) for(let j=0;j<n;j++){
      const flat=(i+j)%2===0;
      const x=i*c, y=j*c, m=c*0.1;
      const grad=flat?g.createLinearGradient(x,y,x,y+c):g.createLinearGradient(x,y,x+c,y);
      grad.addColorStop(0,tones[1]); grad.addColorStop(0.5,tones[0]); grad.addColorStop(1,tones[1]);
      g.fillStyle=grad;
      if(flat) g.fillRect(x-m,y+m,c+2*m,c-2*m); else g.fillRect(x+m,y-m,c-2*m,c+2*m);
    }
  };
}
function grainCanvas(g,s){
  g.fillStyle='#fff'; g.fillRect(0,0,s,s);
  for(let i=0;i<26;i++){
    // Fixed, not random: two renders of one plan have to match.
    const y=(i*37%s)+0.5, a=0.05+((i*53)%10)/90;
    g.strokeStyle=`rgba(120,82,40,${a.toFixed(3)})`;
    g.lineWidth=1+(i%3);
    g.beginPath(); g.moveTo(0,y); g.bezierCurveTo(s*0.33,y+(i%5)-2,s*0.66,y-(i%5)+2,s,y); g.stroke();
  }
}

/**
 * The organizer models for one scene. Materials and geometry belong to that
 * scene's renderer (a reflection map is attached to them), so each build
 * makes its own and lets go of them in dispose().
 */
export function createOrganizerModels(){
  const textures=[];
  const tex=(size,paint,rx,ry,srgb=true)=>{
    const t=drawn(size,paint);
    if(!t) return null;
    t.repeat.set(rx,ry);
    if(srgb) t.colorSpace=THREE.SRGBColorSpace;
    textures.push(t);
    return t;
  };
  const weave=tex(128,weaveCanvas(['#e2bd8c','#b98a56','#7c5530']),0.42,0.42);
  const weaveBump=tex(128,weaveCanvas(['#ffffff','#8a8a8a','#000000']),0.42,0.42,false);
  const grain=tex(128,grainCanvas,0.12,0.25);
  const std=o=>new THREE.MeshStandardMaterial(o);
  const materials={
    clear:std({color:0xcfe4e3,transparent:true,opacity:0.3,roughness:0.08,metalness:0,depthWrite:false,side:THREE.DoubleSide}),
    clearRim:std({color:0xc3dbd9,transparent:true,opacity:0.7,roughness:0.12,metalness:0}),
    paper:std({color:0xfbf8f0,roughness:0.85}),
    dark:std({color:0x5f4327,roughness:1}),
    weave:std({color:0xffffff,map:weave,bumpMap:weaveBump,bumpScale:1.6,roughness:0.92}),
    rope:std({color:0xc79a66,roughness:0.95}),
    tray:std({color:0xf4f1ea,roughness:0.42}),
    wood:std({color:0xd9ab72,map:grain,roughness:0.6}),
    woodPale:std({color:0xe8cda2,map:grain,roughness:0.7}),
    metal:std({color:0xd9dbd8,metalness:0.55,roughness:0.32}),
    metalDark:std({color:0x4a4d4b,metalness:0.45,roughness:0.42}),
  };
  const cache=new Map();

  function partsFor(type,w,h,d,spec){
    const variant=type==='riser'&&spec&&spec.needType==='can-riser'?'can-riser':type;
    const id=`${variant}:${key(w,h,d)}`;
    if(cache.has(id)) return cache.get(id);
    const built=BUILD[type]?BUILD[type](w,h,d,spec):{};
    const parts=Object.entries(built).filter(([,list])=>list.length).map(([name,list])=>{
      const geometry=merge(list);
      geometry.translate(0,-h/2,0);
      geometry.scale(1/w,1/h,1/d);
      return { name, geometry };
    });
    cache.set(id,parts);
    return parts;
  }

  /* Give a group the model of its type at this size. Asked on every layout;
     only a change of size does anything. */
  function dress(group,type,w,h,d,spec){
    const id=key(w,h,d);
    if(group.userData.modelKey===id&&group.children.length) return;
    group.clear();
    for(const { name, geometry } of partsFor(type,w,h,d,spec)){
      const mesh=new THREE.Mesh(geometry,materials[name]);
      mesh.name=`${type}-${name}`;
      const glassy=name==='clear'||name==='clearRim';
      mesh.castShadow=name!=='clear';
      mesh.receiveShadow=!glassy;
      group.add(mesh);
    }
    group.userData.modelKey=id;
  }

  function dispose(){
    cache.forEach(parts=>parts.forEach(p=>p.geometry.dispose()));
    cache.clear();
    Object.values(materials).forEach(m=>m.dispose());
    textures.forEach(t=>t.dispose());
  }
  return { dress, dispose };
}
