import * as THREE from 'three';
import {
  clampSurfaceOffset,
  surfaceOffsetForPoint,
} from './surfaceMath.js';

/* Pointer-drag for items: raycast pick, lift, retarget across shelf
   hitboxes, snap into a slot on drop. onDrop(item, targetShelf) may veto
   nothing but can warn (safety). The same moves are on the keyboard below,
   and `announce(text)` is how each keyboard step is read out. */

/* How far a finger may travel before a touch counts as turning the view
   rather than a tap, and how near a tap has to land to an item to choose it.
   A door rack's items are about 15px wide on a phone, under half a fingertip,
   so a touch that had to land on the item itself mostly missed and spun the
   camera instead. 28px is the radius of a 56px target, a little over the
   44px minimum, and the nearest item inside it wins. */
export const TOUCH_SLOP_PX=10;
export const TOUCH_PICK_PX=28;

export function attachDrag(view, { onDrop, canDrop, onRejectDrop, onOver, announce, onSelect, onSurfaceTap, onOpen }={}){
  const { renderer, camera, controls, items, shelves, reflow, requestRender }=view;
  const surfaces=(view.surfaces||shelves).slice().sort((a,b)=>a.index-b.index);
  const canvas=renderer.domElement;
  const ray=new THREE.Raycaster();
  const pointer=new THREE.Vector2();
  const projected=new THREE.Vector3();
  let dragging=null, dragSurface=null;
  let hovered=null;
  /* Touch works in two steps, because one finger also turns the view. A tap
     chooses an item (selected); a drag that starts on the chosen item moves
     it; a drag that starts anywhere else turns the view, as before. A mouse
     still picks up whatever it presses, and a click that does not move
     chooses the item too, so the move buttons work for both. */
  let selected=null;
  let pending=null;     // a touch that has not yet moved far enough to be a turn
  let pressAt=null;     // where a mouse press started, to tell a click from a drag
  let pressed=null;     // what it was on, where the press does not pick it up
  const touches=new Set();

  function cast(e, targets, recursive=false){
    const r=canvas.getBoundingClientRect();
    pointer.x=((e.clientX-r.left)/r.width)*2-1;
    pointer.y=-((e.clientY-r.top)/r.height)*2+1;
    ray.setFromCamera(pointer, camera);
    return ray.intersectObjects(targets, recursive);
  }

  /* What a press on an organizer picks up: the item it holds. A riser or a
     turntable is drawn under what sits on it and travels with it (scene.js
     reflow), but only the item was ever a pick target, so a press on the rack
     itself found nothing and the rack read as bolted down (Saawan, 12-11:
     "spice racks and stuff that can't be moved"). The rack and every copy
     of it drawn along the shelf answer for their item now. */
  function organizerHost(e){
    const roots=new Map();
    for(const m of items){
      const org=m.userData.organizer;
      if(!org) continue;
      roots.set(org, m);
      (org.userData.displayCopies||[]).forEach(copy=>{ if(copy.visible) roots.set(copy, m); });
    }
    if(!roots.size) return null;
    const hit=cast(e, [...roots.keys()], true)[0];
    for(let o=hit&&hit.object; o; o=o.parent){
      if(roots.has(o)) return roots.get(o);
    }
    return null;
  }

  /* The item under the point (or under the organizer under it), or failing
     that the nearest one whose centre is within `radius` screen pixels. */
  function itemNear(e, radius){
    const hit=cast(e, items)[0];
    if(hit) return hit.object;
    const host=organizerHost(e);
    if(host) return host;
    if(!radius) return null;
    const r=canvas.getBoundingClientRect();
    let best=null, bestD=radius;
    for(const m of items){
      projected.copy(m.position).project(camera);
      if(projected.z>1) continue;
      const d=Math.hypot(
        r.left+(projected.x+1)/2*r.width-e.clientX,
        r.top+(1-projected.y)/2*r.height-e.clientY,
      );
      if(d<bestD){ bestD=d; best=m; }
    }
    return best;
  }

  const SELECTED_GLOW=0x2e5a3c;
  /* Everything one thing is drawn as lights together: a box of mixed snacks
     is several drawings with a material each (scene.js addCopy). */
  function glow(item, hex){
    [item,...(item.userData.displayCopies||[])].forEach(o=>{ if(o.material&&o.material.emissive) o.material.emissive=new THREE.Color(hex); });
  }
  function select(item){
    if(selected===item) return;
    const prev=selected;
    selected=item||null;
    if(prev){
      if(prev!==dragging) glow(prev, 0x000000);
      if(prev.userData.label&&prev!==hovered) prev.userData.label.visible=false;
    }
    if(selected){
      glow(selected, SELECTED_GLOW);
      if(selected.userData.label) selected.userData.label.visible=true;
    }
    if(onSelect) onSelect(selected, selected?surfaceName(surfaceOf(selected)):null);
  }

  /* ---------- a drag, shown as it happens ----------

     The shelf used to stay as it was until the drop, and then everything on
     it jumped. Now the row the pointer is over opens a place for what is in
     the hand and the row it left closes up, so what the drop will do is on
     screen before it is done. The places are real ones (shelfIndex and slot),
     so `before` remembers where everything stood for a drop that is refused
     or given up. */
  const LIFT=1.2;
  const DRAG_START_PX=4;
  /* Pressed off its middle, a thing keeps to that side of the pointer at
     first and is under it by the time it has gone this far, so it does not
     jump on the press and still lands where the pointer points. */
  const GRAB_FADE_PX=90;
  let before=null, grab=null;

  const places=()=>items.map(m=>({ m, at:{ shelfIndex:m.userData.shelfIndex, slot:m.userData.slot, lane:m.userData.lane, tight:!!m.userData.tight, underHost:m.userData.underHost||null, onHost:m.userData.onHost||null } }));
  const putAt=list=>(list||[]).forEach(b=>Object.assign(b.m.userData,b.at));
  function remember(){ before=places(); }
  function putAllBack(){ putAt(before); }

  /* A thing was set down where there is not enough room. It stays only if its
     owner says so (onOver, which answers whether it asked): it is shown where
     it went, at its own size, while they decide. `from` is where everything
     stood before. */
  function ifItFits(item, from, done){
    const was=from.find(b=>b.m===item).at, target=surfaceOf(item);
    const over=onOver&&view.overOf&&was.shelfIndex!==item.userData.shelfIndex?view.overOf(item):null;
    /* The question takes the focus and the keyboard's choice with it; its
       answer gives the focus back, so the choice comes back too. */
    const wasChosen=chosen;
    const rechoose=()=>{
      if(!wasChosen||document.activeElement!==canvas) return;
      chosen=hovered=wasChosen;
      if(chosen.userData.label) chosen.userData.label.visible=true;
    };
    const back=()=>{
      putAt(from);
      reflow();
      rechoose();
      if(item===selected&&onSelect) onSelect(item, surfaceName(surfaceOf(item)));
      say(`${item.userData.name} is back on ${surfaceName(surfaceOf(item))}.`);
      requestRender();
    };
    if(!over||!onOver(item, target, over, { keep:()=>{ rechoose(); done(); requestRender(); }, back })) done();
  }
  /* The others of a shelf's row. What is on top of a thing has no place in it. */
  const mates=(item, shelfIndex)=>items.filter(m=>m!==item&&m.userData.shelfIndex===shelfIndex&&!m.userData.onHost);
  /* A stack goes only where everything in it can. */
  const canGo=(item, target)=>!canDrop||[item,...(view.ridersOf?view.ridersOf(item):[])].every(m=>canDrop(m, target));
  function sit(item, shelfIndex, slot){
    mates(item, shelfIndex).sort(bySlot)
      .forEach((m,i)=>{ m.userData.slot=i>=slot?i+1:i; });
    // The back of one shelf is not the back of the next.
    if(item.userData.shelfIndex!==shelfIndex) Object.assign(item.userData,{ lane:0, tight:false });
    item.userData.shelfIndex=shelfIndex;
    item.userData.slot=slot;
    // Moved by hand: it no longer stands under a riser (scene.js reflow), or
    // on top of another thing.
    item.userData.underHost=null;
    item.userData.onHost=null;
  }

  function startDrag(item, e){
    dragging=item;
    hovered=dragging;
    if(dragging.userData.label) dragging.userData.label.visible=true;
    dragSurface=surfaces.find(s=>s.index===dragging.userData.shelfIndex)||null;
    controls.enabled=false;
    const r=canvas.getBoundingClientRect();
    projected.copy(item.position).project(camera);
    grab={ x:e.clientX, y:e.clientY, moved:false,
      dx:r.left+(projected.x+1)/2*r.width-e.clientX, dy:r.top+(1-projected.y)/2*r.height-e.clientY };
    remember();
    view.setCarried(item);
    view.carry(item, null, null, LIFT);
    glow(dragging, 0x1c2b20);
    try{ canvas.setPointerCapture(e.pointerId); }catch(_){}
  }

  function dragTo(e){
    const gone=Math.hypot(e.clientX-grab.x, e.clientY-grab.y);
    if(!grab.moved&&gone<DRAG_START_PX) return;
    grab.moved=true;
    const keep=Math.max(0,1-gone/GRAB_FADE_PX);
    const hit=cast({ clientX:e.clientX+grab.dx*keep, clientY:e.clientY+grab.dy*keep }, surfaces.map(s=>s.hitbox))[0];
    if(!hit) return;
    dragSurface=surfaces.find(s=>s.hitbox===hit.object);
    const offset=clampSurfaceOffset(surfaceOffsetForPoint(hit.point, dragSurface), dragSurface.length, dragging.scale.x);
    putAllBack();
    if(canGo(dragging, dragSurface)) sit(dragging, dragSurface.index, view.slotFor(dragSurface, offset, dragging));
    reflow();
    view.setCarried(dragging);
    view.carry(dragging, dragSurface, offset, LIFT);
  }

  /* A second finger mid-drag means a pinch: everything goes back where it
     was and the view is left to zoom. */
  function abandonDrag(){
    const item=dragging;
    dragging=null;
    controls.enabled=true;
    glow(item, item===selected?SELECTED_GLOW:0x000000);
    putAllBack();
    view.setCarried(null);
    reflow();
  }

  /* Placing something new (the viewer's inventory): while a picker is set,
     the next press that does not move is a choice of shelf, not of an item.
     A press that moves still turns the view, so the shelf can be brought
     round first. The picker answers true to finish, false to ask again. */
  let surfacePicker=null, surfacePress=null;
  function pickSurface(fn){ surfacePicker=fn||null; surfacePress=null; if(fn) select(null); }

  /* Two quick presses on one thing open it. The drawing eats a finger's own
     click (see the viewer's initMoveBar), so there is no dblclick to wait for. */
  const TWICE_MS=400;
  let tap=null, lastTap=null;
  const tapDown=e=>{ tap=e.isPrimary&&!e.button&&!surfacePicker?{ x:e.clientX, y:e.clientY, item:itemNear(e, e.pointerType==='touch'?TOUCH_PICK_PX:0) }:null; };
  function tapUp(e){
    const t=tap;
    tap=null;
    // The first press may still be setting the thing down, so the second is
    // known by its place and not by what it hits.
    const near=lastTap&&e.timeStamp-lastTap.at<TWICE_MS&&Math.hypot(e.clientX-lastTap.x,e.clientY-lastTap.y)<=TOUCH_PICK_PX;
    if(t&&near) t.item=lastTap.item;
    if(!onOpen||!t||!t.item||!e.isPrimary||e.type==='pointercancel'||Math.hypot(e.clientX-t.x,e.clientY-t.y)>TOUCH_SLOP_PX){ lastTap=null; return; }
    lastTap=near?null:{ item:t.item, at:e.timeStamp, x:e.clientX, y:e.clientY };
    if(near) onOpen(t.item);
  }

  function onDown(e){
    tapDown(e);
    if(surfacePicker){
      if(e.pointerType==='touch') touches.add(e.pointerId);
      surfacePress=touches.size>1?null:{ x:e.clientX, y:e.clientY, id:e.pointerId };
      return;
    }
    if(e.pointerType==='touch'){
      touches.add(e.pointerId);
      if(touches.size>1){
        if(dragging) abandonDrag();
        pending=null;
        return;
      }
      const near=itemNear(e, TOUCH_PICK_PX);
      if(near&&near===selected){ startDrag(near, e); return; }
      pending={ item:near, x:e.clientX, y:e.clientY, id:e.pointerId };
      return;
    }
    pressAt={ x:e.clientX, y:e.clientY };
    const picked=itemNear(e, 0);
    if(!picked||e.button) return;
    /* Zoomed in, things fill the drawing and a drag slides the view, so a
       mouse follows the finger's rule: only the chosen thing is picked up. */
    if(view.around&&view.around.zoomed()&&picked!==selected){ pressed=picked; return; }
    startDrag(picked, e);
  }

  function onMove(e){
    if(surfacePress&&surfacePress.id===e.pointerId
      &&Math.hypot(e.clientX-surfacePress.x, e.clientY-surfacePress.y)>TOUCH_SLOP_PX){
      surfacePress=null;
    }
    if(surfacePicker) return;
    if(pending&&pending.id===e.pointerId
      &&Math.hypot(e.clientX-pending.x, e.clientY-pending.y)>TOUCH_SLOP_PX){
      pending=null;     // it was a turn of the view
    }
    if(!dragging){
      if(e.pointerType==='touch') return;
      const next=itemNear(e, 0);
      if(next!==hovered){
        if(hovered&&hovered.userData.label&&hovered!==selected) hovered.userData.label.visible=false;
        hovered=next||null;
        if(hovered&&hovered.userData.label) hovered.userData.label.visible=true;
        canvas.style.cursor=hovered?'grab':'default';
      }
      return;
    }
    dragTo(e);
  }

  /* A tap or click that chose no item: the shelf under it, if there is one
     (the viewer's shelf editing), or null for bare wall and floor. */
  function surfaceTapped(e){
    if(!onSurfaceTap) return;
    const hit=cast(e, surfaces.map(s=>s.hitbox))[0];
    onSurfaceTap(hit?surfaces.find(s=>s.hitbox===hit.object)||null:null);
  }

  function onUp(e){
    if(e.pointerType==='touch') touches.delete(e.pointerId);
    if(surfacePicker){
      const press=surfacePress;
      surfacePress=null;
      if(!press||press.id!==e.pointerId||e.type==='pointercancel') return;
      const hit=cast(e, surfaces.map(s=>s.hitbox))[0];
      const surface=hit&&surfaces.find(s=>s.hitbox===hit.object);
      if(surface&&surfacePicker(surface)!==false) surfacePicker=null;
      return;
    }
    if(pending&&pending.id===e.pointerId){
      const tapped=pending.item;
      pending=null;
      if(e.type!=='pointercancel'){
        select(tapped||null);
        if(!tapped) surfaceTapped(e);
      }
      return;
    }
    const click=pressAt&&Math.hypot(e.clientX-pressAt.x, e.clientY-pressAt.y)<=TOUCH_SLOP_PX;
    const on=pressed;
    pressAt=null; pressed=null;
    if(!dragging){
      // A click on nothing clears the choice; a drag on nothing turned the view.
      if(click&&!e.button&&e.pointerType!=='touch'){ select(on); if(!on) surfaceTapped(e); }
      return;
    }
    const item=dragging, from=before;
    let setDown=null;
    dragging=null;
    controls.enabled=true;
    glow(item, 0x000000);
    view.setCarried(null);
    /* A surface can refuse an item. Without this, anything dropped on a rod
       was posed hanging below it (itemYForSurface keys that off the TARGET
       surface alone), so a bottle or a stack of cans floated in mid-air under
       the rail with its own geometry. Put back as it was, the reflow below
       returns it to where it came from. */
    if(click){
      // A press that did not move is a choice, not a move.
      putAllBack();
    }else if(dragSurface && !canGo(item, dragSurface)){
      putAllBack();
      if(onRejectDrop) onRejectDrop(item, dragSurface);
    }else if(dragSurface){
      // dragTo already gave it its place.
      setDown=dragSurface;
    }
    reflow();
    if(item.userData.label) item.userData.label.visible=false;
    hovered=null;
    try{ canvas.releasePointerCapture(e.pointerId); }catch(_){}
    if(click||e.pointerType==='touch'){
      if(selected===item){ selected=null; }   // re-announce where it now sits
      select(item);
    }else if(selected===item){
      glow(item, SELECTED_GLOW);
      if(item.userData.label) item.userData.label.visible=true;
    }
    if(setDown) ifItFits(item, from, ()=>{ if(onDrop) onDrop(item, setDown); });
  }

  function onLeave(){
    if(!dragging&&hovered&&hovered.userData.label&&hovered!==selected) hovered.userData.label.visible=false;
    if(!dragging) hovered=null;
  }

  /* ---------- the same moves on the keyboard ----------
     Rearranging was drag-only, so the drawing could be looked at from the
     keyboard and nothing in it moved. With the canvas focused: Left and Right
     choose an item (its label shows, and the live region names it and where
     it sits); Space or Enter picks it up; Up and Down carry it to the surface
     above or below, Left and Right along the one it is on; Space or Enter
     puts it down, through the same canDrop and onDrop as a pointer drop;
     Escape puts it back where it was. Focus leaving the drawing puts a held
     item back too, so nothing is left in the air. */
  const say=(text)=>{ if(announce) announce(text); };
  const surfaceName=(s)=>(s&&s.row&&(s.row.level||s.row.lv))||(s?`${s.kind||'shelf'} ${s.index+1}`:'nowhere');
  const surfaceOf=(item)=>surfaces.find(s=>s.index===item.userData.shelfIndex)||null;
  const bySlot=(a,b)=>a.userData.slot-b.userData.slot;
  const ordered=()=>items.slice().sort((a,b)=>(a.userData.shelfIndex-b.userData.shelfIndex)||bySlot(a,b));
  let chosen=null;      // the item the arrows are on
  let held=null;        // the item being carried
  let heldFrom=null;    // and where everything else stood
  let origin=null;      // where the held item came from, for Escape and a refused drop

  function lift(item){
    if(item.userData.label) item.userData.label.visible=true;
    controls.enabled=false;
    view.carry(item, null, null, LIFT);
    glow(item, 0x1c2b20);
  }
  function settle(item){
    controls.enabled=true;
    glow(item, 0x000000);
  }
  function placeAt(item, shelfIndex, slot, underHost=null, lane=item.userData.shelfIndex===shelfIndex?item.userData.lane:0, onHost=null){
    if(!lane) item.userData.tight=false;
    const others=mates(item, shelfIndex).sort(bySlot);
    item.userData.shelfIndex=shelfIndex;
    item.userData.underHost=underHost;
    item.userData.onHost=onHost;
    item.userData.lane=lane;
    others.forEach((m,i)=>{ m.userData.slot=i>=slot?i+1:i; });
    item.userData.slot=slot;
    reflow();
  }

  /* One step along the shelf for a thing: past the next one of its own row,
     so a press is always a step that shows. One at the back passes whatever
     comes next, since the front row is what it stands behind. */
  function slotAlong(item, d){
    const row=mates(item, item.userData.shelfIndex).sort(bySlot);
    // Off the top of another, it comes down on the side it was sent to.
    if(item.userData.onHost) return row.filter(m=>m.userData.slot<item.userData.slot-(d<0?0.6:0)).length;
    const at=row.filter(m=>m.userData.slot<item.userData.slot).length;
    const counts=m=>item.userData.atBack||!m.userData.atBack;
    if(d>0){ for(let i=at;i<row.length;i++) if(counts(row[i])) return i+1; }
    else for(let i=at-1;i>=0;i--) if(counts(row[i])) return i;
    return item.userData.slot;
  }
  const whereDeep=item=>item.userData.atBack?', at the back':'';

  /* To the back of its shelf, or to the front again. */
  function toDepth(item, back){
    if(!item||!view.setDepth) return false;
    const at=view.depthOf(item);
    if(!at) return false;
    const done=()=>{
      if(!view.setDepth(item, back, true)) return;
      if(onDrop) onDrop(item, surfaceOf(item));
      say(`${item.userData.name} is at the ${back?'back':'front'} of ${surfaceName(surfaceOf(item))}.`);
      if(onSelect&&item===selected) onSelect(item, surfaceName(surfaceOf(item)));
      requestRender();
    };
    if(back&&!at.can&&onOver&&onOver(item, surfaceOf(item), { behind:at.inches }, { keep:done, back:()=>{} })) return true;
    done();
    return true;
  }

  function choose(delta){
    const list=ordered();
    if(!list.length){ say('There is nothing to move in this drawing.'); return; }
    const at=chosen?list.indexOf(chosen):-1;
    const next=list[(at+delta+list.length)%list.length];
    if(chosen&&chosen!==next&&chosen.userData.label) chosen.userData.label.visible=false;
    chosen=next;
    hovered=next;
    if(chosen.userData.label) chosen.userData.label.visible=true;
    say(`${chosen.userData.name}, on ${surfaceName(surfaceOf(chosen))}${whereDeep(chosen)}, ${list.indexOf(chosen)+1} of ${list.length}. Space picks it up.`);
  }
  function pickUp(){
    if(!chosen){ choose(1); return; }
    held=chosen;
    heldFrom=places();
    origin={ shelfIndex:held.userData.shelfIndex, slot:held.userData.slot, lane:held.userData.lane, underHost:held.userData.underHost||null, onHost:held.userData.onHost||null };
    lift(held);
    say(`Picked up ${held.userData.name}. Up and Down carry it to another shelf, Left and Right move it along, Space puts it down, Escape puts it back.`);
  }
  function carry(dShelf, dSlot){
    const here=surfaceOf(held);
    let target=here;
    if(dShelf){
      target=surfaces[surfaces.indexOf(here)+dShelf];
      if(!target){ say(`Nothing ${dShelf<0?'above':'below'} ${surfaceName(here)}.`); return; }
    }
    const others=mates(held, target.index);
    const slot=dShelf?others.length:Math.max(0, Math.min(others.length, slotAlong(held,dSlot)));
    if(!dShelf&&slot===held.userData.slot&&!held.userData.onHost){
      say(`${held.userData.name} is already at the ${dSlot<0?'start':'end'} of ${surfaceName(target)}.`);
      return;
    }
    placeAt(held, target.index, slot);
    view.carry(held, null, null, LIFT);
    if(held.userData.label) held.userData.label.visible=true;
    say(`${held.userData.name} on ${surfaceName(target)}, position ${slot+1} of ${others.length+1}.`);
  }
  function putBack(item, why){
    placeAt(item, origin.shelfIndex, origin.slot, origin.underHost, origin.lane, origin.onHost);
    say(`${why} ${item.userData.name} is back on ${surfaceName(surfaceOf(item))}.`);
  }
  function putDown(){
    const item=held; held=null;
    settle(item);
    const target=surfaceOf(item);
    if(target && !canGo(item, target)){
      if(onRejectDrop) onRejectDrop(item, target);
      putBack(item, `${item.userData.name} cannot go on ${surfaceName(target)}.`);
    }else{
      reflow();
      ifItFits(item, heldFrom, ()=>{
        if(onDrop) onDrop(item, target);
        say(`Put down ${item.userData.name} on ${surfaceName(target)}.`);
      });
    }
    origin=null;
  }
  function cancel(){
    const item=held; held=null;
    settle(item);
    putBack(item, 'Put back.');
    origin=null;
  }
  function onKey(e){
    if(dragging) return;
    const k=e.key;
    if(held){
      if(k==='ArrowUp') carry(-1,0);
      else if(k==='ArrowDown') carry(1,0);
      else if(k==='ArrowLeft') carry(0,-1);
      else if(k==='ArrowRight') carry(0,1);
      else if(k===' '||k==='Enter') putDown();
      else if(k==='Escape') cancel();
      else return;
      e.preventDefault();
      return;
    }
    if(k==='ArrowRight'||k==='ArrowDown') choose(1);
    else if(k==='ArrowLeft'||k==='ArrowUp') choose(-1);
    else if(k===' '||k==='Enter') pickUp();
    else return;
    e.preventDefault();
  }
  function onBlur(){
    if(held) cancel();
    if(chosen&&chosen.userData.label) chosen.userData.label.visible=false;
    chosen=null;
    hovered=null;
  }

  /* The move buttons under the drawing: one step for the chosen item, the
     keyboard's carry and put-down in one press, through the same canDrop and
     onDrop. A shelf that refuses the item (a rod, for a jar) is stepped over
     rather than ending the trip, so Down still reaches the shelf beyond it. */
  function moveSelected(dShelf, dSlot){
    const item=selected;
    if(!item||dragging) return false;
    const here=surfaceOf(item);
    if(!here) return false;
    let target=here;
    if(dShelf){
      let i=surfaces.indexOf(here)+dShelf;
      target=null;
      for(; i>=0&&i<surfaces.length; i+=dShelf){
        if(canGo(item, surfaces[i])){ target=surfaces[i]; break; }
      }
      if(!target){
        say(`Nothing ${dShelf<0?'above':'below'} ${surfaceName(here)} can take ${item.userData.name}.`);
        return false;
      }
    }
    const others=mates(item, target.index);
    const slot=dShelf?others.length:Math.max(0, Math.min(others.length, slotAlong(item,dSlot)));
    if(!dShelf&&slot===item.userData.slot&&!item.userData.onHost){
      say(`${item.userData.name} is already at the ${dSlot<0?'start':'end'} of ${surfaceName(target)}.`);
      return false;
    }
    const from=places();
    placeAt(item, target.index, slot);
    if(onSelect) onSelect(item, surfaceName(target));
    ifItFits(item, from, ()=>{
      if(onDrop) onDrop(item, target);
      say(`${item.userData.name} on ${surfaceName(target)}, position ${slot+1} of ${others.length+1}.`);
    });
    requestRender();
    return true;
  }
  function clearSelection(){ select(null); requestRender(); }

  /* The render loop is on-demand now (js/three/scene.js): nothing repaints on
     its own, so every handler here that can move or restyle something in the
     scene — a drag in flight, a lift, a keyboard carry — has to ask for a
     frame itself. Wrapping each listener rather than sprinkling
     requestRender() through every mutation above means a new interaction
     added later cannot forget it. */
  function withRender(fn){
    return (...args)=>{ fn(...args); requestRender(); };
  }
  const onDownR=withRender(onDown);
  const onMoveR=withRender(onMove);
  const onUpR=withRender(e=>{ onUp(e); tapUp(e); });
  const onLeaveR=withRender(onLeave);
  const onKeyR=withRender(onKey);
  const onBlurR=withRender(onBlur);

  canvas.addEventListener('pointerdown', onDownR);
  canvas.addEventListener('pointermove', onMoveR);
  canvas.addEventListener('pointerup', onUpR);
  canvas.addEventListener('pointercancel', onUpR);
  canvas.addEventListener('pointerleave', onLeaveR);
  canvas.addEventListener('keydown', onKeyR);
  canvas.addEventListener('blur', onBlurR);
  const detach=()=>{
    canvas.removeEventListener('pointerdown', onDownR);
    canvas.removeEventListener('pointermove', onMoveR);
    canvas.removeEventListener('pointerup', onUpR);
    canvas.removeEventListener('pointercancel', onUpR);
    canvas.removeEventListener('pointerleave', onLeaveR);
    canvas.removeEventListener('keydown', onKeyR);
    canvas.removeEventListener('blur', onBlurR);
  };
  /* Still a plain function to the callers that only ever detach, with the
     move buttons' two entry points on it. */
  return Object.assign(detach, { moveSelected, clearSelection, pickSurface, selected:()=>selected, choose:select,
    depthOf:()=>selected&&!dragging&&view.depthOf?view.depthOf(selected):null, toDepth:back=>toDepth(selected, back) });
}
