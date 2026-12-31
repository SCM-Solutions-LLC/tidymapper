import { state } from './state.js';
import { activeGeometry } from './plan.js';
import { dimsMeasured } from './wizard-data.js';
import { withAffiliate } from './affiliates.js';
import { SETUP_ARCHETYPE, resolveLayout } from './layout.js';
import { planFromPhotos } from './planProvenance.js';
import { rodClosetDepth, rowHeadroomFor, arrangementGeometryFor } from './three/roomBoards.js';
import { targetScore, visualTypeFor, surfaceAcceptsOrganizer } from './three/organizerKinds.js';

/* Dimension-aware product matching against the curated catalog
   (data/catalog.json: real SKUs with cross-referenced dimensions). Every entry
   also carries `checked` (when a person last looked at the listing),
   `available` (whether it could still be bought then) and `img`: a generated
   illustration under assets/products/ (`img_kind: "illustrative"`, labelled as
   such on the card) until a licensed retailer photo replaces it. The matcher never offers a product marked
   unavailable; a weekly workflow reads each retailer page and asks a person to
   flip the flag when a listing goes (scripts/check-product-links.mjs). Each
   `url` is the retailer's full product page, never a short link: the checker
   judges a redirect off the retailer's host as the listing having moved. */

let catalog=null;
let loadFailed=false;
export async function loadCatalog(){
  if(catalog) return catalog;
  try{
    const res=await fetch('data/catalog.json');
    if(res && res.ok===false) throw new Error(`catalog ${res.status}`);
    catalog=await res.json();
    loadFailed=false;
  }catch(_){
    /* Say so, and leave the cache empty so the next screen tries again. A
       failed fetch used to be cached as an empty catalog, and every product
       row then read "No exact match in our catalog" for the rest of the
       session, which is a different claim from "we could not load it". */
    loadFailed=true;
    return {version:0, priceAsOf:'', products:[]};
  }
  return catalog;
}
export function catalogFailed(){ return loadFailed; }
export function catalogProducts(){ return catalog ? (catalog.products||[]) : []; }

/* The OLDEST `checked` among the products still on offer, as a month: the
   note reads "Prices approximate, checked <month>", a claim about every price
   on screen. It used to take the newest, so three products checked in October
   had 28 July prices reading "checked Oct 2026". The catalog-wide `priceAsOf`
   is the fallback for a file that predates per-product checks. */
export function priceAsOf(){
  if(!catalog) return '';
  const oldest=catalogProducts().filter(p=>p.available!==false).map(p=>String(p.checked||'')).filter(Boolean).sort()[0];
  return oldest ? oldest.slice(0,7) : (catalog.priceAsOf||'');
}

/* A check date for people: "2026-07" reads "Jul 2026" and a full date
   "Oct 3, 2026". Anything else comes back as it was. */
/* Our generated product pictures are not the retailer's photos. The card
   labels each one; the price note under every product list says it once in
   words too, so nobody reads a drawing as the exact item they will receive. */
export const ILLUSTRATION_NOTE =
  'Product pictures are our own illustrations, not official product photos. Check the retailer\u2019s listing for the exact item.';
export function isIllustration(img){ return Boolean(img) && !/^https?:\/\//.test(img); }

export function fmtChecked(s){
  const [y,m,d]=String(s||'').split('-').map(Number);
  if(!y||!m) return String(s||'');
  const month=new Date(Date.UTC(y,m-1,d||1)).toLocaleString('en-US',{month:'short',timeZone:'UTC'});
  return d?`${month} ${d}, ${y}`:`${month} ${y}`;
}

// Width lost to the carcass sides and the play inside them: two 0.75-inch
// panels and two inches, matching `usable` in js/three/layouts/*.js.
export const CARCASS_WIDTH_ALLOWANCE = 3.5;

/* Room-shaped setups (walk-ins, L-shapes) are measured as a room: the depth
   is floor, not shelf, so judging a bin against it called a 20-inch bin a fit
   and badged every product "Fits your 72" shelf depth". Their shelving is 14
   to 18 inches deep. The formula is the 3D builders' own
   (js/three/layouts/walkin-u.js, l-run.js), 14-inch floor included, because
   the fit note in the 3D view is what a pick is judged by in the end; the
   server's usableShelfDepth (planSchema.js) is the same expression, and a
   test holds the two equal. Anything else is a unit whose measured depth is
   its shelf depth. The second argument is a setup id or an archetype.

   Except a closet with a hanging rod (a reach-in or a wardrobe): it is
   measured door to back wall, mostly hanging space, and the shelf over the
   rod is 12 to 16 inches deep however deep the closet is. A 2026-10-10 test
   run badged bins "Fits your 30" shelf depth" for a 30-inch reach-in. It is
   capped at the builders' 14-inch floor the walk-in formula already uses
   (js/three/roomBoards.js rodClosetDepth, which the closet-rod builder draws
   from and the server's usableShelfDepth repeats).

   That cap is the SHELF's. The same run recommended a bin for the closet
   floor, badged it "Fits your 14" shelf depth" and searched for one no
   deeper than 14 inches, in a closet 30 inches deep. The third argument is
   the surface a thing sits on: 'floor' is the whole closet, and anything
   else, or nothing, is a shelf. */
const ROOM_SHELF_FACTOR={'walkin-u':0.2,'l-run':0.22};
export function shelfDepthFor(dims, setupOrArchetype, surface){
  const depth=Number(dims && dims.d_in)||0;
  if(!depth) return null;
  const archetype=SETUP_ARCHETYPE[setupOrArchetype]||setupOrArchetype;
  if(archetype==='closet-rod') return rodClosetDepth(depth, surface);
  const factor=ROOM_SHELF_FACTOR[archetype];
  if(!factor) return depth;
  const width=Number(dims && dims.w_in)||depth;
  const smallest=Math.min(width, depth);
  return Math.max(8, Math.min(18, Math.max(14, smallest*factor), smallest*0.5));
}

/* The archetype the 3D view draws, resolved the way the viewer resolves it
   (js/screens/viewer3d.js currentLayout): a layout picked in the viewer, then
   a setup the user touched, then what the photos showed, then the preselected
   setup. state.setup alone is not it. The wizard preselects a cabinet for
   every area and most people leave it, so a walk-in the photos revealed was
   still judged against the room's 72 inches here while the viewer drew
   14-inch shelves, and the card and the 3D view disagreed about the same
   bin. */
let liveLayoutOverride=null;
/* The viewer keeps its layout chip in memory until Save writes it to
   state.arrangement; an organizer added between the tap and the save was
   capped by the drawn layout and judged by the saved one. The viewer tells
   this module what it is drawing (null when it restores or resets). */
export function setLiveLayoutOverride(archetype){ liveLayoutOverride=archetype||null; }
export function currentLayout(){
  return resolveLayout({
    ai: state.ai, setup: state.setup, setupTouched: state.setupTouched,
    aiFromPhotos: planFromPhotos(), scenarioKey: state.space,
    override: liveLayoutOverride || (state.arrangement && state.arrangement.layoutOverride),
    map: null,
  });
}
export function currentArchetype(){ return currentLayout().type; }

/* Where the 3D view draws a need: the row its targetZone names, and what
   kind of surface that row is. The scene offers a need to the rows that
   score best for it, first in order (js/three/scene.js, bestScoreByNeed), and
   only rows that hold something are drawn with an organizer at all, so this
   reads the plan the same way. Null when the plan has no rows, the need
   names none of them, or nothing of its kind can sit anywhere: the caller
   then judges it as it always did, against a shelf.

   Without this the card knew the space and the need's own maxDims and
   nothing about the level in between. A 2026-10-10 run recommended a 7-inch
   basket for a top shelf drawn with 6.9 inches over it, under a green "Fits"
   badge, and the 3D view of the same plan said it did not fit. */
export function targetRowFor(need){
  const map=state.ai && Array.isArray(state.ai.map) ? state.ai.map : [];
  const visual=visualTypeFor(need);
  if(!map.length || !visual) return null;
  const layout=currentLayout();
  const surfaceOf=row=>(row && row.surface) || layout.surfaceFor(row.shelfIndex) || 'shelf';
  const stocked=map.filter(row=>Array.isArray(row.items) && row.items.length);
  let best=null, bestScore=0;
  for(const row of (stocked.length ? stocked : map)){
    const surface=surfaceOf(row);
    if(!surfaceAcceptsOrganizer(surface, visual)) continue;
    const score=targetScore(need.targetZone, row);
    if(score>bestScore){ best={ row, surface, index:row.shelfIndex }; bestScore=score; }
  }
  return best && { ...best, type:layout.type };
}

/* The headroom the drawing gives that row, in inches, or null when it cannot
   be read (js/three/roomBoards.js rowHeadroomFor says which rows can). The
   geometry is the one the viewer opens with: a saved arrangement's, else the
   plan's. A room's row is placed by its room plan, so the plan goes too
   (a room geometry that still counts rows is read as boards per wall there,
   as the viewer reads it). Before rooms were read here, a pick for a
   walk-in's floor was judged by the need's own maxDims, so one taller than
   the space under the lowest shelf was "Fits" on the card and did not fit
   in the 3D view of the same plan. */
function headroomFor(target){
  if(!target) return null;
  const geometry=arrangementGeometryFor(state.arrangement, false) || (state.ai && state.ai.geometry);
  if(!geometry) return null;
  const map=state.ai && Array.isArray(state.ai.map) ? state.ai.map : [];
  return rowHeadroomFor(target.type, target.surface, geometry, target.index, { map, layout:currentLayout() });
}

// Door racks and hook racks mount on a door, wall, or pegboard — outside the
// measured carcass — so the enclosure never bounds them. Measuring a 36″
// closet must not rule out a 41″ hook rail for the wall beside it.
const MOUNTS_OUTSIDE = new Set(['door-rack', 'hook-rack']);

/* The size products are fitted to: the user's measurements when they gave
   some, otherwise the size the plan is drawn at (read off the photos, or the
   setup's typical size). Fitting to state.dims alone fitted every unmeasured
   plan to the setup card's default while the 3D view drew the photo's size,
   and the two answer the same question (catalog-fit / fit-zones specs). */
export function fitDims(){
  // Saving an arrangement changes the size the viewer reopens at. Keep the
  // original answers intact so Reset can return to those measurements.
  const saved=arrangementGeometryFor(state.arrangement,false);
  if(saved && saved.width>0 && saved.height>0 && saved.depth>0){
    return { w_in:saved.width, h_in:saved.height, d_in:saved.depth };
  }
  if(dimsMeasured(state.dims, state.setup)) return state.dims;
  const g = state.ai ? activeGeometry() : null;
  if(g) return { w_in:g.width, h_in:g.height, d_in:g.depth };
  return state.dims || null;
}

function productLimits(need){
  // The tighter of the two constraints wins on every axis: the need's own
  // maxDims (where the plan wants it to sit) AND the user's measured space.
  // maxDims used to override a smaller measured depth outright, so a 12.9″
  // tray on a 9″ shelf was badged "Fits your 9″ shelf depth".
  const md = need.maxDims || {};
  const mounted = MOUNTS_OUTSIDE.has(need.type);
  const measured = mounted ? {} : (fitDims() || {});
  const target = mounted ? null : targetRowFor(need);
  const shelfD = shelfDepthFor(measured, currentArchetype(), target && target.surface);
  /* The level it is drawn on, where the drawing can say. Judged the way the
     3D view judges it (js/three/scene.js: the product's height against the
     row's clearance, yes or no), so it is a limit of its own and never a
     "tight": the scene has no such answer, and half an inch of air under a
     board is a fit there. */
  const headroom = headroomFor(target);
  const tighter = (a, b) => (a && b) ? Math.min(a, b) : (a || b || null);
  return {
    headroom,
    // The measured width is the outside of the carcass. Its sides and the
    // play a drawer box or a shelf needs come off it, the same 3.5 inches the
    // 3D builders leave, so an 18-inch drawer tower stops being told a
    // 16-inch tray fits the 14.5 inches its drawers actually have.
    w: tighter(md.w_in, measured.w_in ? measured.w_in-CARCASS_WIDTH_ALLOWANCE : null),
    h: tighter(md.h_in, measured.h_in),
    d: tighter(md.d_in, shelfD || null),
  };
}

// The card and the exported shopping list must not send someone shopping
// for the original 14-inch maximum after a shelf was resized to 6 inches.
export function productMaxDims(need){
  if(!need.maxDims) return null;
  const { w,h,d,headroom }=productLimits(need);
  return { w_in:w, h_in:headroom===null?h:Math.min(headroom,h||Infinity), d_in:d };
}

// Fit verdicts: 'fits' (≥0.5in clearance on every known axis), 'tight'
// (positive but <0.5in), 'no-fit', or 'unknown' when nothing is measurable.
export function fitFor(product, need){
  const limits=productLimits(need);
  if(limits.headroom!==null && product.dims_in.h>limits.headroom) return 'no-fit';
  let margin=Infinity, known=false;
  for(const axis of ['w','h','d']){
    const lim=limits[axis];
    if(!lim) continue;
    known=true;
    const room=lim - product.dims_in[axis];
    if(room<0) return 'no-fit';
    /* Depth is a yes or no, the way the 3D view judges it (depth <= shelf
       depth): a basket that fills a shelf front to back is a fit, not a tight
       one. Calling it tight ranked a $5 basket behind an $18 one whose three
       copies then did not fit the zone's width in 3D, and the plan's own
       view flagged the plan's own pick. */
    if(axis!=='d') margin=Math.min(margin, room);
  }
  if(!known) return 'unknown';
  return margin>=0.5 ? 'fits' : 'tight';
}

/* Where food is kept, so food labels belong: the pantry and the kitchen
   cabinet ("Spot staples and leftovers fast"). The label sets' `spaces` in
   data/catalog.json and the fallback search below both follow this list.
   The fridge is not on it: the preprinted labels say "Flour" and "Pasta",
   and a fridge's labels are dates (SPACE_QUERY below). */
export const FOOD_SPACES=['pantry','cabinet'];

/* A product with a `spaces` list is made for those spaces only. Both label
   sets in the catalog are preprinted food labels ("Flour", "Pasta"), and a
   closet plan's "label the bins" need was handed one because it was the
   cheapest label set (#2). No list means any space. */
export function inSpace(product, space){
  return !Array.isArray(product.spaces) || !space || product.spaces.includes(space);
}

/* One listing can hold more than one of what a need counts: the fridge bins
   are a set of 2, the Munchkin latches a 2 pack. `pack` in the catalog is how
   many come in one purchase (1 when absent), so a need for 3 bins is 2 sets
   at the set's price, not 3: the sample fridge plan's freezer bins cost $81
   on its list and $54 at the till. */
export function packsFor(qty, pack){
  return Math.ceil(Math.max(1, Number(qty)||1) / Math.max(1, Number(pack)||1));
}
/* What a shopping row costs: the listing's price once per pack bought. Null
   when the row has no product, which is no price, not a price of $0. */
export function lineCost(sel){
  return sel.price_usd==null ? null : sel.price_usd*packsFor(sel.qty, sel.pack);
}
/* "2 packs of 2, 1 spare", for a row whose listing is a multipack; '' for a
   single. The card and the export both say it, so neither total surprises. */
export function packNote(sel){
  const pack=Math.max(1, Number(sel.pack)||1);
  if(pack===1) return '';
  const qty=Math.max(1, Number(sel.qty)||1), packs=packsFor(qty, pack), spare=packs*pack-qty;
  return `${packs} pack${packs>1?'s':''} of ${pack}${spare?`, ${spare} spare`:''}`;
}

/* Products of the need's type that can still be bought in this space, best
   fit first and cheapest within a fit. Pure, so the test suite can hand it a
   catalog. */
export function rankProducts(products, need, space=state.space){
  const order={fits:0, tight:1, unknown:2, 'no-fit':3};
  return (products||[])
    .filter(p=>p.type===need.type && p.available!==false && inSpace(p, space))
    .map(p=>({product:p, fit:fitFor(p, need)}))
    .sort((a,b)=>(order[a.fit]-order[b.fit]) || (a.product.price_usd-b.product.price_usd));
}
export function matchProducts(need){
  return catalog ? rankProducts(catalog.products, need) : [];
}

/* One shopping-list entry for a need: the best product that is not a misfit,
   or the bare type when nothing fits. `checked` is the include checkbox and
   `checkedOn` the catalog's check date; the two are different things. */
export function selectionFor(need, needIdx){
  /* A product the user picked by name (the 3D inventory) is the row, whether
     or not it is the best fit: they chose it, and the fit badge says how it
     sits. One that has left the catalog falls back to the best match. */
  const picked=need.pickedProductId
    ? matchProducts(need).find(m=>m.product.id===need.pickedProductId) : null;
  const top=picked||matchProducts(need).filter(m=>m.fit!=='no-fit')[0];
  return {
    // Extras wait to be asked for: a list called optional opened at $136 with
    // everything ticked. What the reader added is ticked.
    /* A recommended thing the catalog has no product for is a row with no
       price and nothing to buy, only search links. Ticked, it sat in "your
       shopping list" at a dash while the total ignored it (tester video,
       2026-12-30: a can riser). It waits to be asked for like an extra. Only
       when the catalog is loaded: before that every row has no product, and
       that is "not loaded yet", not "no match". */
    needIdx, checked:!!picked||!!need.addedByUser||(need.priority!=='nice' && !(catalog && !top)), qty:need.qty,
    type:need.type,
    productId: top?top.product.id:null,
    name: top?top.product.name:TYPE_LABEL[need.type],
    price_usd: top?top.product.price_usd:null,
    pack: top?(top.product.pack||1):1,
    url: top?top.product.url:null,
    retailer: top?top.product.retailer:null,
    img: top?(top.product.img||null):null,
    checkedOn: top?(top.product.checked||null):null,
    fit: top?top.fit:'unknown',
    // The inventory explicitly asks before adding an oversized product.
    ...(picked && picked.fit==='no-fit' ? { allowOversize:true } : {}),
    dims_in: top?{...top.product.dims_in}:null,
  };
}

/* The saved product carries its dimensions, so a size change can update
   totals and exports even while the catalog is loading or offline. Keep the
   actual pick. Suspend only the checkmark, and never revive an opt-out. */
export function refitSelection(selection, need){
  if(!selection?.dims_in||!need) return selection;
  const row={ ...selection, fit:fitFor(selection,need) };
  if(row.fit==='no-fit'){
    if(row.checked&&!row.allowOversize){
      row.checked=false;
      row.resumeWhenFits=true;
    }
  }else{
    if(row.resumeWhenFits) row.checked=true;
    delete row.resumeWhenFits;
    delete row.allowOversize;
  }
  return row;
}

/* A saved plan stores the product it picked (`spaces.shopping`), so a product
   that has since left the catalog, or been marked unavailable, used to come
   back as a live link to a dead listing with its old price in the total.
   Re-read everything about the product from the catalog, and keep only what is
   the user's: the quantity, the include checkbox, and which need it answers.

   A product that cannot be bought degrades the row to the shape selectionFor
   gives a need nothing matched (the type's label, no retailer, no price), so
   the summary list, the exported list and the 3D legend stop naming it; the
   card keeps `formerName` for its notice. Its id stays as `formerProductId`:
   "currently unavailable" is often temporary, and a product that comes back
   is restored on the next load instead of staying "no longer sold" for good. */
export function reconcileSelection(selection, need, products, space=state.space){
  const id=selection.productId||selection.formerProductId||null;
  const product=id?(products||[]).find(p=>p.id===id):null;
  const base={...selection, type:need.type};
  /* Picked before products were scoped to spaces (a closet plan saved with
     pantry labels). It is still sold, so "no longer available" would be
     false: drop it to the bare type, the row a need gets when nothing in the
     catalog matches. */
  if(product && !inSpace(product, space)){
    delete base.unavailable; delete base.formerName; delete base.formerProductId;
    return {
      ...base,
      productId:null, name:TYPE_LABEL[need.type]||need.type, retailer:null,
      price_usd:null, pack:1, url:null, img:null, checkedOn:null, fit:'unknown', dims_in:null,
    };
  }
  if(product && product.available!==false){
    delete base.unavailable; delete base.formerName; delete base.formerProductId;
    return refitSelection({
      ...base,
      productId:product.id,
      name:product.name, price_usd:product.price_usd, pack:product.pack||1, url:product.url, retailer:product.retailer,
      img:product.img||null, checkedOn:product.checked||null,
      dims_in:{...product.dims_in},
    },need);
  }
  if(!id) return base; // never had a product: nothing to reconcile
  return {
    ...base,
    productId:null, formerProductId:id, unavailable:true,
    formerName:selection.formerName||(selection.productId?selection.name:null)||null,
    name:TYPE_LABEL[need.type]||need.type, retailer:null,
    price_usd:null, pack:1, url:null, img:null, checkedOn:product?(product.checked||null):null,
    fit:'unknown', dims_in:null,
  };
}

export function fitBadge(fit, type, need){
  // A label set has no size to fit, and a safety latch screws to a door or
  // frame (organizerKinds.js draws neither). A rack hangs outside the measured
  // space (fitFor already says so), so its fit is the plan's own cap, not a depth.
  if(type==='label-set' || type==='safety-latch') return {cls:'', txt:''};
  // The need says where it goes, so the badge can name the floor when that is
  // what the depth was measured against (shelfDepthFor). Without one it is a shelf.
  const target=need && !MOUNTS_OUTSIDE.has(type) ? targetRowFor(need) : null;
  const onFloor=!!target && target.surface==='floor';
  const shelf=MOUNTS_OUTSIDE.has(type) ? null : shelfDepthFor(fitDims(), currentArchetype(), target && target.surface);
  const depth=shelf ? Math.round(shelf) : null;
  const saved=arrangementGeometryFor(state.arrangement,false);
  const measured=saved ? saved.estimated===false : dimsMeasured(state.dims, state.setup);
  switch(fit){
    case 'fits':   return {cls:'green', txt: !depth ? 'Fits the space we detected'
      : measured ? `Fits your ${depth}" ${onFloor?'floor':'shelf'} depth`
      : `Fits the estimated ${depth}" ${onFloor?'floor':'shelf'} depth`};
    // "check this" and "this will not fit" are different answers and no longer
    // share a colour — the words carry it too, so the state never rests on hue
    case 'tight':  return {cls:'warn',   txt:'Tight fit: double-check'};
    case 'no-fit': return {cls:'danger', txt:'Too big for this space'};
    default:       return {cls:'',      txt:'Add measurements to check fit'};
  }
}

const TYPE_QUERY={
  'clear-bin':'clear stackable pantry bin',
  'basket':'storage basket bin',
  'turntable':'lazy susan turntable organizer',
  'can-riser':'tiered can rack organizer',
  'shelf-riser':'shelf riser expandable',
  'door-rack':'over the door pantry organizer',
  'airtight-container':'airtight food storage container',
  'drawer-organizer':'drawer organizer tray',
  'hook-rack':'wall mounted hook rack',
  'label-set':'pantry label set',
  'safety-latch':'child safety cabinet latch',
};
export const TYPE_LABEL={
  'clear-bin':'Clear bin','basket':'Basket','turntable':'Turntable','can-riser':'Can riser',
  'shelf-riser':'Shelf riser','door-rack':'Door rack','airtight-container':'Airtight container',
  'drawer-organizer':'Drawer organizer','hook-rack':'Hook rack','label-set':'Label set','safety-latch':'Safety latch',
};

// Outside a food space, the search must not send someone to food labels either.
const NON_FOOD_QUERY={ 'label-set':'storage bin label set' };
/* A fridge holds food but not pantry food: its labels are for dates, not
   "Flour", and a "pantry bin" search finds bins too tall for a fridge shelf.
   Checked before the two lists above. */
const SPACE_QUERY={
  fridge:{ 'clear-bin':'clear fridge storage bin', 'turntable':'fridge turntable lazy susan', 'label-set':'removable freezer date labels' },
};

// Dimension-qualified search links — always available as a fallback
export function searchLinks(need){
  let q=(SPACE_QUERY[state.space] && SPACE_QUERY[state.space][need.type])
    || (!FOOD_SPACES.includes(state.space) && NON_FOOD_QUERY[need.type]) || TYPE_QUERY[need.type] || need.type;
  // Same rule as fitFor: the search cap is the tighter of the two, so the
  // query can't send someone shopping for a bin deeper than their shelf.
  const depth=productLimits(need).d;
  if(depth) q+=` max ${Math.floor(depth)} inch deep`;
  const enc=encodeURIComponent(q);
  return [
    {retailer:'Amazon', url:withAffiliate(`https://www.amazon.com/s?k=${enc}`,'Amazon')},
    {retailer:'Target', url:withAffiliate(`https://www.target.com/s?searchTerm=${enc}`,'Target')},
    {retailer:'The Container Store', url:withAffiliate(`https://www.containerstore.com/s?q=${enc}`,'The Container Store')},
  ];
}
