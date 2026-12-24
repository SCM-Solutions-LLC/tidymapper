/* Pure organizer selection. Product recommendations win; the user's style
   and reusable containers fill gaps. The renderer consumes the returned
   visual type without knowing anything about wizard wording. */

const TYPE_MAP={
  'clear-bin':'clear-bin',
  'airtight-container':'clear-bin',
  basket:'basket',
  'drawer-organizer':'divider',
  turntable:'turntable',
  'can-riser':'riser',
  'shelf-riser':'riser',
  'door-rack':'door-rack',
  'hook-rack':'hook-rack',
};

function norm(value){
  return String(value||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}

/* Words every level name shares. "Middle shelf" used to score 1 against a
   "Top shelf" row on the word shelf alone, and because rows are offered in
   order that was enough to put the sample pantry's can rack on the top shelf
   (4 inches of headroom) before the middle shelf was ever reached. Only the
   words that tell one level from another count towards a partial match. */
const GENERIC_LEVEL_WORDS=new Set([
  'shelf','shelves','drawer','drawers','zone','zones','level','levels',
  'wall','walls','cabinet','rack','deck','bay','side','space','area',
]);

/* How well a need's target names this row. Exported so the scene can rank a
   need's rows before any row is offered it: rows are walked in order, and a
   row that merely overlaps the target ("Bench drawers" against "Below the
   bench") used to claim a need before the row it actually named was reached. */
export function targetScore(target,row){
  const t=norm(target);
  if(!t) return 0;
  if(/every (shelf|zone|drawer)|whole space/.test(t)) return 1;
  const rowText=norm(`${row&&row.lv||''} ${row&&row.zone||''}`);
  if(!rowText) return 0;
  if(rowText.includes(t)||t.includes(rowText)) return 5;
  const tokens=t.split(' ').filter(word=>word.length>3&&!GENERIC_LEVEL_WORDS.has(word));
  return tokens.reduce((score,word)=>score+(rowText.includes(word)?1:0),0);
}

/* Some products have no shelf presence at all: a label set and a safety latch
   are real purchases with nothing to draw. They are not "unplaced" — they are
   not placeable, which is a different sentence, and reporting them as a fit
   failure would tell someone their labels are too big for the shelf. */
export function isVisualNeed(need){
  return !!TYPE_MAP[need&&need.type];
}

/* One stable identity for a need, shared by the matcher and the scene so both
   sides agree on what "the same organizer" means. */
export function needKeyFor(need){
  if(!need) return '';
  return need.productId||`${need.type}:${norm(need.targetZone)}:${norm(need.purpose)}`;
}

/* The visual an organizer is drawn as, or null for a purchase with nothing to
   draw (a label set, a latch). */
export function visualTypeFor(need){
  return TYPE_MAP[need&&need.type]||null;
}

/* Which surfaces can carry which organizer. Racks hang: a door rack needs a
   door and a hook rack a door or a pegboard, and those two surfaces take
   nothing else. A rod takes no organizer at all. */
export function surfaceAcceptsOrganizer(surface,visualType){
  if(!visualType) return false;
  if(surface==='rod') return false;
  if(visualType==='door-rack') return surface==='door';
  if(visualType==='hook-rack') return surface==='door'||surface==='pegboard';
  if(surface==='pegboard'||surface==='door') return false;
  return true;
}

/* Racks are mounted on a door or a wall, outside the carcass the scene draws.
   When no surface in the scene can take one it is not "unplaced", the way a
   bin with no shelf left is; it simply is not drawn here. */
export function isMountedOrganizer(visualType){
  return visualType==='door-rack'||visualType==='hook-rack';
}

function matchingNeed(productNeeds,row){
  let best=null,bestScore=0;
  for(const need of productNeeds||[]){
    if(!TYPE_MAP[need&&need.type]) continue;
    const score=targetScore(need.targetZone,row);
    if(score>bestScore){ best=need; bestScore=score; }
  }
  return best;
}

export function selectedProductNeeds(productNeeds,shopping){
  const needs=Array.isArray(productNeeds)?productNeeds:[];
  if(!Array.isArray(shopping)) return needs;
  return shopping.filter(item=>item&&item.checked).map(item=>{
    const need=needs[item.needIdx];
    if(!need) return null;
    const dims=item.dims_in;
    return {
      ...need,
      qty:Math.max(1,Number(item.qty)||Number(need.qty)||1),
      productId:item.productId||null,
      productName:item.name||null,
      productDims:dims&&Number(dims.w)>0&&Number(dims.h)>0&&Number(dims.d)>0
        ? {w:Number(dims.w),h:Number(dims.h),d:Number(dims.d)} : null,
      fit:item.fit||'unknown',
    };
  }).filter(Boolean);
}

/* A tray or a clear bin the plan told the reader to use again on this very
   level: "Use it as the leftovers tray on the middle shelf." Only a line that
   names the whole level counts, so the bottle rack under the middle shelf
   gets none. Re-run 4 of a real fridge (12-24) planned the tray, put a step on
   it, and drew the boxes standing on bare glass. */
function reusedHere(uses,row){
  const level=norm(String(row&&(row.lv||row.level)||'').split(':')[0]);
  if(!level) return null;
  for(const use of uses||[]){
    const text=norm(use);
    if(!` ${text} `.includes(` ${level} `)) continue;
    if(/\btrays?\b/.test(text)) return 'tray';
    if(/\bbins?\b/.test(text)) return 'clear-bin';
  }
  return null;
}

export function organizerSpecFor({surface,row,itemKind,space,styles,prefs,productNeeds,existingText,existingUses}){
  if(surface==='rod') return null;
  const need=matchingNeed(productNeeds,row);
  if(need){
    const visualType=TYPE_MAP[need.type];
    if(!surfaceAcceptsOrganizer(surface,visualType)) return null;
    return {
      type:visualType,source:'plan',maxDims:need.maxDims||null,
      qty:Math.max(1,Number(need.qty)||1),label:need.purpose||'',
      productId:need.productId||null,productName:need.productName||null,
      productDims:need.productDims||null,fit:need.fit||'unknown',
      targetZone:need.targetZone||'',
      needKey:needKeyFor(need),
      needType:need.type||'',
      /* Carried so the viewer's summary can say "you added" against the
         organizers the user put on the list themselves, the way the report
         does. */
      addedByUser:!!need.addedByUser,
    };
  }

  if(['door','pegboard'].includes(surface)) return null;

  const reused=surface==='shelf'?reusedHere(existingUses,row):null;
  if(reused) return {type:reused,source:'reuse'};

  const choices=norm([...(styles||[]),...(prefs||[])].join(' '));
  if(/basket|woven|hidden storage/.test(choices)) return {type:'basket',source:'style'};
  if(/clear container|clear acrylic/.test(choices)) return {type:'clear-bin',source:'style'};
  if(/divider|file folded|slot for everything|tray|cadd/.test(choices)) return {type:'divider',source:'style'};
  // A fridge's crisper and freezer drawers are bins, not drawers to divide.
  if(surface==='drawer' && space!=='fridge') return {type:'divider',source:'surface'};

  const reuse=norm(existingText);
  if(/basket/.test(reuse)&&['food','linen','container','small-item'].includes(itemKind)){
    return {type:'basket',source:'reuse'};
  }
  if(space==='linen'&&['linen','container','bottle'].includes(itemKind)) return {type:'basket',source:'space'};
  if(space==='bathroom'&&itemKind!=='tool') return {type:'clear-bin',source:'space'};
  if(space==='garage'&&['container','small-item'].includes(itemKind)) return {type:'clear-bin',source:'space'};
  return null;
}

export const ORGANIZER_TYPES=['clear-bin','tray','basket','divider','turntable','riser','door-rack','hook-rack'];

/* The organizers in a scene, grouped the way the viewer's summary lists
   them. The old summary grouped by type alone and summed quantities, so a
   plan whose style said "woven baskets" read "32 × Baskets": every item on
   every shelf had been given one, and the number looked like a purchase.
   Where an organizer came from decides how it is counted and what the
   reader is told about it.

     list   source 'plan': the shopping list. Counted by quantity, because
            a quantity is what was bought; marked when the user added it.
     reuse  source 'reuse': containers the plan says the reader already owns.
     style  sources 'style', 'surface' and 'space': drawn to match a look or
            a kind of room, nothing to buy.

   reuse and style are counted by zones, the number of distinct rows an
   organizer of that type is drawn on, because one basket per zone is what
   the scene draws and "in 4 zones" is the sentence that describes it. The
   entries are the scene's own organizer objects (their userData carries
   type, spec, requestedQty, shelfIndex and addedByUser) or plain records
   with the same fields; either reads. Groups keep the order of first
   appearance, so the summary lists types in the order the scene met them. */
export function groupOrganizers(organizers){
  const list=new Map(), reuse=new Map(), style=new Map();
  let styleChosen=false;
  for(const entry of organizers||[]){
    const data=(entry&&entry.userData)||entry||{};
    const spec=data.spec||{};
    const type=data.type||spec.type;
    if(!type) continue;
    const source=data.source||spec.source;
    if(source==='plan'){
      const group=list.get(type)||{type,qty:0,addedByUser:false};
      group.qty+=Math.max(1,Number(data.requestedQty)||Number(spec.qty)||1);
      group.addedByUser=group.addedByUser||!!(data.addedByUser??spec.addedByUser);
      list.set(type,group);
      continue;
    }
    if(source==='style') styleChosen=true;
    const target=source==='reuse'?reuse:(source==='style'||source==='surface'||source==='space')?style:null;
    if(!target) continue;
    const group=target.get(type)||{type,zones:new Set()};
    group.zones.add(data.shelfIndex);
    target.set(type,group);
  }
  const byZones=groups=>[...groups.values()].map(group=>({type:group.type,zones:group.zones.size}));
  /* styleChosen: at least one came from a style the user picked. Without
     one, the group is a surface's or a room's default, and the viewer must
     not say "the style you picked" (a fridge with no style, 11-24). */
  return { list:[...list.values()], reuse:byZones(reuse), style:byZones(style), styleChosen };
}
