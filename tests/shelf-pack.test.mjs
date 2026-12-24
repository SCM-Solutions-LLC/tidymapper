import test from 'node:test';
import assert from 'node:assert/strict';
import { packShelf, slotForOffset, contentsOf, twoDeep } from '../js/three/shelfPack.js';

const bin=(qty=1,w=10,extra={})=>({unitW:w,organizer:{type:'clear-bin',qty,minW:w,levels:1,...extra}});
const loose=(unitW=5,units=1)=>({unitW,units,gap:1.1});
const spans=cols=>cols.filter(c=>c.on==null).map(c=>[c.center-c.width/2,c.center+c.width/2]).sort((a,b)=>a[0]-b[0]);
function clear(cols,usable){
  const s=spans(cols);
  assert.ok(s[0][0]>=-usable/2-1e-6&&s.at(-1)[1]<=usable/2+1e-6,`off the shelf: ${JSON.stringify(s)}`);
  for(let i=1;i<s.length;i++) assert.ok(s[i][0]>=s[i-1][1]-1e-6,`overlap: ${JSON.stringify(s)}`);
}

test('nothing on a shelf overlaps or leaves it, however crowded',()=>{
  for(const usable of [12,20,26.5,40,70]){
    for(const row of [
      [bin(2),loose(7,2),loose(4,3)],
      [bin(2,10.5,{levels:2}),{unitW:14,organizer:{type:'riser',qty:1,minW:11,shares:true}},loose(4.25,2)],
      [bin(3),bin(2),bin(1,18)],
      [loose(9,3),loose(9,3),loose(9,3),loose(9,3)],
    ]) clear(packShelf(row,usable),usable);
  }
});

test('a chosen product keeps its real width while the shelf can hold it',()=>{
  const cols=packShelf([bin(2,8),loose(9,3)],30);
  assert.equal(cols[0].unitW,8);
  assert.equal(cols[0].across,2);
});

test('bins stack before anything is shrunk, and a recommendation narrows before a product does',()=>{
  const stacked=packShelf([bin(2,10,{levels:2}),bin(1,12)],24);
  assert.deepEqual([stacked[0].across,stacked[0].high],[1,2]);
  const [real,open]=packShelf([bin(1,12),bin(1,18,{minW:9})],25);
  assert.equal(real.unitW,12);
  assert.ok(open.unitW<18&&open.unitW>=9);
});

test('a loose thing goes up on the riser beside it only when there is no room beside it',()=>{
  const riser={unitW:12,organizer:{type:'riser',qty:1,minW:12,shares:true}};
  assert.equal(packShelf([riser,loose()],30)[1].on,null);
  const tight=packShelf([riser,loose()],14);
  assert.equal(tight[1].on,0);
  assert.ok(tight[1].center>tight[0].top.center,'it keeps its side of the riser');
});

test('a dropped thing takes the place its middle falls in',()=>{
  assert.equal(slotForOffset([-10,0,10],-20),0);
  assert.equal(slotForOffset([-10,0,10],5),2);
  assert.equal(slotForOffset([-10,0,10],20),3);
  assert.equal(slotForOffset([],3),0);
});

test('what an organizer holds stays inside it',()=>{
  for(const type of ['clear-bin','basket','tray','divider','turntable'])
    for(const kind of ['bottle','can','food','container','linen','shoe','tool'])
      for(const w of [6.5,10,16]) for(const size of ['s','m','l']){
        const d=type==='turntable'?w:12;
        for(const s of contentsOf({type,w,h:6,d,floor:0.2,kind,size,baseH:7,maxH:16})){
          assert.ok(Math.abs(s.x)+s.w/2<=w/2+0.01,`${type}/${kind}/${w}/${size}: x ${s.x} w ${s.w}`);
          assert.ok(Math.abs(s.z)+s.d/2<=d/2+0.01,`${type}/${kind}/${w}/${size}: z ${s.z} d ${s.d}`);
          assert.ok(s.y+s.h<=16+1e-6);
        }
      }
});

test('things in a stacked bin stay under the bin above',()=>{
  const spots=contentsOf({type:'clear-bin',w:10,h:6,d:13,floor:0.2,across:1,high:2,pitch:11,kind:'food',baseH:9,maxH:20});
  assert.ok(spots.some(s=>s.y>6)&&spots.filter(s=>s.y<6).every(s=>s.y+s.h<=6));
});

/* "When moving the objects, they should not necessarily change the size and
   shape" (Saawan, 12-24): once sizes are settled a shelf only moves things. */
test('kept sizes: nothing is shrunk, stacked or left out, however full, and the shelf says how far over it is',()=>{
  const row=[bin(2,10,{levels:2}),loose(7,2),loose(4,3),bin(1,18,{minW:9})];
  for(const usable of [20,40,64,90]){
    const cols=packShelf(row,usable,{ keep:true });
    assert.deepEqual(cols.map(c=>[c.unitW,c.across,c.high,c.units]),[[10,2,1,1],[7,0,1,2],[4,0,1,3],[18,1,1,1]]);
    const s=spans(cols);
    assert.ok(s[0][0]>=-usable/2-1e-6&&s.at(-1)[1]<=usable/2+1e-6,`off a ${usable} in shelf`);
    // 21 + 15.1 + 14.2 + 18 with closed gaps between
    const over=68.6-usable;
    assert.ok(Math.abs(cols[0].over-Math.max(0,over))<0.05,`${usable}: ${cols[0].over}`);
    if(over<=0) clear(cols,usable);
  }
});

test('kept sizes: the gaps close before a shelf is called full',()=>{
  const cols=packShelf([loose(10),loose(10),loose(10)],30.4,{ keep:true });
  assert.equal(cols[0].over,0);
  clear(cols,30.4);
  assert.ok(packShelf([loose(10),loose(10),loose(10)],29,{ keep:true })[0].over>1);
});

test('a row too long for its shelf stands two deep where the depth allows, and clear',()=>{
  const four=()=>Array.from({length:4},()=>({ width:10, deep:6 }));
  const cols=four();
  assert.equal(twoDeep(cols,21,14),0);
  assert.deepEqual(cols.map(c=>c.rank),[0,1,0,1]);
  for(const r of [0,1]) clear(cols.filter(c=>c.rank===r),21);
  // Too deep to share a place, they stay in one line and are over.
  const one=four();
  assert.ok(Math.abs(twoDeep(one,21,11)-19.3)<0.05);
  assert.ok(one.every(c=>c.center-5>=-10.5-1e-6&&c.center+5<=10.5+1e-6));
  // What its owner sent behind is behind.
  const sent=[{ width:5, deep:4, back:true },{ width:5, deep:4 }];
  assert.equal(twoDeep(sent,20,12),0);
  assert.deepEqual(sent.map(c=>c.rank),[1,0]);
});

test('more things than a box has room for are heaped, one drawn for each',()=>{
  const box={ type:'clear-bin', w:8, h:6, d:10, kind:'can', baseH:4 };
  const spots=contentsOf({ ...box, want:60 });
  assert.equal(spots.length,60);
  assert.ok(Math.max(...spots.map(q=>q.y))>0,'nothing is on top of anything');
  assert.equal(new Set(spots.map(q=>[q.x,q.y,q.z].map(n=>n.toFixed(2)).join())).size,60,'two are drawn in one place');
});
