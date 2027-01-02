import { state } from './state.js';
import { evenShelfFracs, LEVELS_MAX } from './three/viewerOptions.js';
import { iconKey } from './icons.js';
import { MAP, DEMO_GEOMETRY, DEMO_SAFETY_NOTES, DEMO_PRODUCT_NEEDS } from './data.js';
import { normalizeLayout, surfaceFromIcon, SURFACES, SETUP_ARCHETYPE } from './layout.js';
import { kidAgeYears, optionsForHousehold, SPACE_CFG, dimsMeasured } from './wizard-data.js';
import { WALLS } from './placement.js';
import { categoryHeldBy, groupKey, nameWords, repeatedCopies } from '../supabase/functions/_shared/scanSchema.js';

// The cap on spotted items, the same number the server states to the model
// (supabase/functions/_shared/planSchema.js SPOTTED_MAX; a test holds them equal).
export const SPOTTED_MAX = 8;

/* ============================================================
   Plan contract v2: raw model JSON -> the exact shapes the UI renders.
   The edge function returns the model's JSON untouched; all validation,
   vocabulary enforcement, and defaulting happens here.
   ============================================================ */

export const PRODUCT_TYPES = ['clear-bin','basket','turntable','can-riser','shelf-riser','door-rack','airtight-container','drawer-organizer','hook-rack','label-set','safety-latch'];
const PRODUCT_TYPE_SET = new Set(PRODUCT_TYPES);
const SAFETY_FLAGS = new Set(['kid-safe','keep-high','lock-or-latch']);
const ITEM_FLAGS = new Set(['heavy','chemical','sharp','fragile','kid-frequent','pet-toxic']);
const ITEM_SIZES = new Set(['s','m','l']);

const s = v => (v==null?'':String(v));
/* Two helpers, because one was doing two incompatible jobs.

   `positive` is right for everything it is used on below — widths, depths,
   quantities, shelf counts — where zero is not a measurement but a missing
   one, and where `maxDims` even relies on the zero fallback being falsy.

   It was wrong for exactly one caller. `shelfIndex` is an index: 0 is the top
   shelf, the most ordinary value a plan can carry. Under `positive` an
   explicit 0 failed the `n>0` test and fell back to the row's array position,
   which is not merely a misplaced row — it can land on an index another row
   already holds, and the 3D view keys its shelves by index, so one of the two
   is dropped from the drawing entirely. It also recreates the duplicate-index
   condition the server validator rejects by name, and breaks the idempotency
   contract documented below that the share path depends on. Latent so far only
   because a plan whose rows arrive top-down has shelfIndex === i anyway. */
const positive = (v,fallback)=>{ const n=Number(v); return Number.isFinite(n)&&n>0?n:fallback; };
/* The absent values are named rather than left to Number(), which answers 0
   for null, '' and false alike. Under `positive` those all failed the `n>0`
   test and fell through to the fallback, so admitting 0 as a real index has to
   keep saying "absent" for them explicitly — otherwise a row with no
   shelfIndex at all silently claims the top shelf. */
const nonNegInt = (v,fallback)=>{
  if(v===null || v===undefined || v==='' || typeof v==='boolean') return fallback;
  const n=Number(v);
  return Number.isFinite(n) && n>=0 ? Math.round(n) : fallback;
};
/* A third shape for the optional indexes (`tier`, a step's `rows`, a spotted
   item's `row`): a whole number or nothing. shelfIndex rounds and falls back
   because every row needs one; these fields are allowed to be absent, and a
   1.5 or a "two" is a model that did not know, not a model that meant 2. */
const intOrNone = (v)=>{
  if(v===null || v===undefined || v==='' || typeof v==='boolean') return undefined;
  const n=Number(v);
  return Number.isInteger(n) && n>=0 ? n : undefined;
};
const WALL_SET = new Set(WALLS);

/* The spacing the server's repair pass wrote until 2026-10-10: 0.08 to 0.90
   in equal steps. It was a copy of evenShelfFracs from before that function
   stopped drawing the top compartment as a sliver, and nothing held the two
   equal, so every plan whose own heights were unusable (two rows side by side
   at one height is enough) came back with a top shelf 8 percent below the
   ceiling: 6.9 inches of headroom in an 8-foot closet, and a "does not fit"
   in the 3D view for the basket the plan itself recommended.

   Those numbers are stored in saved plans, and they are valid, so nothing
   downstream would ever replace them. An exact match to that spread is the
   repair's output, not a measurement, and is read as "no heights given".
   Three rows or more: two rows at 0.08 and 0.90 is something a person could
   mean. */
function isLegacySpread(fracs){
  const n=fracs.length;
  return n>=3 && fracs.every((v,i)=>Math.abs(v-(0.08+0.82*i/(n-1)))<1e-9);
}

function normalizeGeometry(g, mapLen){
  // the user's own shelf count wins over the AI estimate (map rows are clamped
  // to shelfCount downstream, so the two always stay consistent)
  const userShelves = state.dims && state.dims.shelves;
  /* ...but never below the map's own row count. dims.shelves is the photo
     read's count of shelf levels, and a fridge plan also has drawer and door
     rows: a real French-door run (12-16) had 9 rows against a read of 5, and
     the clamp stacked all five door racks on index 4, so the report listed
     them five times each and the 3D view filled one bin. A count below the
     map only ever stacks rows; a count above it still draws as before. */
  const asked = Math.round(positive(userShelves, positive(g&&g.shelfCount, mapLen||5)));
  const shelfCount = Math.max(1, Math.min(LEVELS_MAX, Math.max(asked, mapLen||0)));
  let fracs = Array.isArray(g&&g.shelfYFracs) ? g.shelfYFracs.map(Number).filter(n=>Number.isFinite(n)&&n>=0&&n<=1) : [];
  if(fracs.length!==shelfCount || isLegacySpread(fracs)) fracs = evenShelfFracs(shelfCount);
  const fromPhotos = !!(g && g.fromPhotos);
  const geo = {
    unit:'in',
    width: positive(g&&g.width, 30),
    height: positive(g&&g.height, 60),
    depth: positive(g&&g.depth, 14),
    shelfCount,
    shelfYFracs: fracs,
    estimated: g ? g.estimated!==false : true,
    ...(fromPhotos ? { fromPhotos:true } : {}),
  };
  /* User-measured dimensions always win. A setup card's default size is not a
     measurement (dimsMeasured): it still sizes a plan that has nothing better,
     the offline one, but as an estimate, and a size the analysis read off the
     photos is better than the card's guess, so that one stands. */
  const d = state.dims;
  const measured = dimsMeasured(d, state.setup);
  /* The photo read's size is a photo estimate too, and it is the one the
     size step showed and the user went on with. Letting the analysis's own
     guess replace it put two sizes in front of them: 3'3" on the size step
     and 5'10" over the plan (fridge run, 12-16). What they saw stands. */
  const shown = !!state.dimsFromScan;
  if(d && (measured || shown || !fromPhotos)){
    if(d.w_in) geo.width=d.w_in;
    if(d.h_in) geo.height=d.h_in;
    if(d.d_in) geo.depth=d.d_in;
    geo.estimated=!measured;
  }
  return geo;
}

// "Beer cans" and "beer can" name one thing.
const itemKey = (n) => String(n||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/s$/,'');

function normalizeItems(arr){
  return (Array.isArray(arr)?arr:[]).slice(0,10).map(it=>({
    name: s(it&&it.name)||'Items',
    size: ITEM_SIZES.has(it&&it.size)?it.size:'m',
    flags: (Array.isArray(it&&it.flags)?it.flags:[]).filter(f=>ITEM_FLAGS.has(f)),
    // The photo read was not sure what this is (depthPlan.js markUnsure).
    ...(it&&it.unsure===true ? { unsure:true } : {}),
  }));
}

/* A row's title and its chips are two lists the model writes separately, and
   they drifted: a floor titled "Dog food bins · Dental chews · Bulk overflow"
   came with chips for the bins and the overflow and none for the chews (a
   real run, 12-12). Each part of the title is something the reader was told
   goes there, so a part that no chip shares a word with gets a chip of its
   own, up to the six a merged level is allowed. The other direction is
   left alone: chips name the actual things ("Cereal bags") under a title
   that groups them ("Breakfast cereal"). A part that is only the kind of
   thing the chips are is one of those groups: "Dairy" over yogurt and
   cheese became a box of dairy on a real fridge (12-24). */
const TITLE_STOP = new Set(['and','the','for','with','goods','items','other','things','misc','extra','extras']);
const wordRe = (w) => new RegExp('\\b'+w.replace(/s$/,'')+'s?\\b','i');
function coverZoneParts(items, zone){
  if(!items.length || !zone) return items;
  const out = items.slice();
  for(const part of zone.split(/\s*·\s*/)){
    const words = [...new Set(part.toLowerCase().split(/[^a-z0-9]+/).filter(w=>w.length>=3 && !TITLE_STOP.has(w)))].map(wordRe);
    if(!words.length || out.length>=6) continue;
    if(out.some(it=>words.some(re=>re.test(it.name)))) continue;
    if(categoryHeldBy(items.map(it=>it.name), part)) continue;
    if(/^(?:chemicals|hazardous items)$/i.test(part.trim()) && items.some(it=>it.flags.includes('chemical'))) continue;
    out.push({ name: part.trim(), size: 's', flags: [] });
  }
  return out;
}

// Derive surface kind from raw icon keyword (must happen before iconKey canonicalises it)
function deriveSurface(raw, iconKeyword) {
  if (raw && SURFACES.includes(raw)) return raw;
  return surfaceFromIcon(iconKeyword) || null;
}

/* A floor row stands on the floor. The model gives shelfYFracs for every row,
   the floor included, and in real pantry plans put the floor row at 0.72 to
   0.78 of the height: the 3D view then drew the rice and the produce on a
   board a foot and a half up, over an empty bay (boardYsFromFracs reads 0.86
   and past as the floor). Only the lowest row of a single unit moves, and
   only to the base the even spread ends on; a room's floor rows sit on its
   slab whatever their fraction (roomBoards.js). */
const FLOOR_FRAC = 0.92;
/* For the raw analysis, before the archetype honesty pass: that pass gives a
   row the shape's own surface and can rename it ("Floor level" became "Lowest
   level" on a reach-in pantry, whose template has no floor), after which
   nothing says it was the floor. Run here, the model's own word decides. */
export function seatRawFloorRow(plan){
  if(!plan || !Array.isArray(plan.map) || !plan.geometry || !Array.isArray(plan.geometry.shelfYFracs)) return;
  const count = Math.max(1, Math.min(LEVELS_MAX, Math.round(positive(plan.geometry.shelfCount, plan.map.length))));
  if(plan.geometry.shelfYFracs.length !== count) return;
  const g = { shelfYFracs: plan.geometry.shelfYFracs.map(Number), shelfCount: count };
  if(!g.shelfYFracs.every(Number.isFinite)) return;
  seatFloorRow(plan.map, g);
  plan.geometry.shelfYFracs = g.shelfYFracs;
}
function seatFloorRow(rawMap, geometry){
  const fracs = geometry.shelfYFracs;
  if(!Array.isArray(fracs) || !fracs.length) return;
  const lowest = fracs.indexOf(Math.max(...fracs));
  const row = rawMap.find((m,i)=>m && Math.max(0, Math.min(geometry.shelfCount-1, nonNegInt(m.shelfIndex, i)))===lowest);
  if(!row || WALL_SET.has(row.wall)) return;
  /* The level's own name counts too. The archetype honesty pass gives a row
     the shape's own surface when the shape is not supposed to have the one
     the model named, and a reach-in pantry's template has no floor, so the
     floor the photo showed arrives as surface 'shelf' named "Floor". */
  const named = /\bfloor\b/i.test(String(pick(row.level, row.lv) || ''));
  if(deriveSurface(row.surface, row.icon)!=='floor' && !named) return;
  if(fracs[lowest] < FLOOR_FRAC) geometry.shelfYFracs = fracs.map((f,i)=>i===lowest ? FLOOR_FRAC : f);
}

/* normalizeAi must be IDEMPOTENT. Saved rows and share payloads store the
   already-normalized plan (db.js writes state.ai), and the share-link path
   runs it through here again — reading only the raw names blanked every step
   title, zone level and category for every visitor on a shared plan. Each
   field below accepts the raw name first, then its normalized twin.

   Icons are the one field where "accept the normalized twin" was a hole.
   `ic`/`ico` hold a KEY into the icon table (js/icons.js), and iconKey maps a
   model keyword, a stored key, or the SVG an older row saved, to one. It never
   passes a string through, because a share payload is built from a row its
   owner can write by hand, and the report's innerHTML is where it lands. */
const pick = (raw, norm) => (raw !== undefined && raw !== null ? raw : norm);

/* One home for each thing, in a plan saved before the analysis made sure of
   it. Saawan's fridge was planned on 12-18, less than an hour before that
   rule went live, and a saved plan is never analyzed again: on 12-25 it still
   listed "Beer bottles" on the bottle rack and in the left door. The copies
   leave their rows, and so do the words about them in the row's title and
   reason. Takes a normalized plan and changes it in place. */
export function mergeRepeats(plan){
  if(!plan || !Array.isArray(plan.map)) return plan;
  const fridge = !!(plan.layout && plan.layout.type==='fridge');
  const about = (text, name) => { const w = nameWords(text); return nameWords(name).some(x => x.length>3 && w.includes(x)); };
  for(const { row, item } of repeatedCopies(plan.map, fridge)){
    // The only thing on a shelf stays: an empty shelf says less than a repeat.
    if(row.items.length<2) continue;
    row.items = row.items.filter(it => it!==item);
    const names = row.items.map(it => it.name);
    const parts = String(row.zone||'').split(/\s*·\s*/).filter(p => p && groupKey(p)!==groupKey(item.name));
    row.zone = (parts.length ? parts : names.slice(0,3)).join(' · ');
    if(about(row.why, item.name) && !names.some(n => about(row.why, n)))
      row.why = `Holds ${names.slice(0,3).join(', ').toLowerCase()}.`;
  }
  return plan;
}

// Convert raw AI JSON into the exact shapes the UI render code expects
export function normalizeAi(j){
  const rawMap = Array.isArray(j.map)?j.map:[];
  const geometry = normalizeGeometry(j.geometry, rawMap.length);
  seatFloorRow(rawMap, geometry);
  /* Things the model saw that the user's contents list left out, or that the
     client dropped because the user unticked their category. The report shows
     them as "Also in your photo" rather than silently planning around them.
     `row` is where it was seen, or null when the model could not say; `source`
     says which of the two it is ('photo' unless the client marked it 'scope');
     `included` is whether it still has a place in the plan. Capped like the
     other lists, and absent rather than empty for the reason `rows` gives on
     the steps below. */
  /* The model sometimes lists a thing in `spotted` that it also put on a
     shelf (a real fridge run, 11-24: "Bread" on the middle shelf and "+ Bread,
     tap to give it a place"). Placed wins: it already has a place. An entry
     the user included stays, since including is what put it on the map. */
  const placed = rawMap.flatMap(m=>normalizeItems(m && m.items)).map(it=>itemKey(it.name));
  // "Bread" and "Bread loaf" are one thing; "Beer" and "Root beer" are not, so
  // only a name that starts the other, word for word, counts.
  const isPlaced = (k) => placed.some(p=>p===k || k.startsWith(p+' ') || p.startsWith(k+' '));
  const spotted = (Array.isArray(j.spotted)?j.spotted:[])
    .filter(e=>e && typeof e.name==='string' && e.name.trim())
    .filter(e=>e.included===true || !isPlaced(itemKey(e.name)))
    .slice(0,SPOTTED_MAX)
    .map(e=>{
      const r = intOrNone(e.row);
      return {
        name: e.name.trim(),
        row: (r!==undefined && r<geometry.shelfCount) ? r : null,
        source: e.source==='scope' ? 'scope' : 'photo',
        included: e.included===true,
      };
    });
  return {
    spaceType: s(j.spaceType)||'Space',
    summary: s(j.summary),
    cats: (pick(j.categories, j.cats)||[]).map(s).filter(Boolean),
    problems: (j.problems||[]).map(s).filter(Boolean),
    opportunities: (j.opportunities||[]).map(s).filter(Boolean),
    map: rawMap.map((m,i)=>({
      lv:s(pick(m.level, m.lv)), ic:iconKey(pick(m.icon, m.ic)), zone:s(m.zone), why:s(m.why), eye:!!m.eye,
      shelfIndex: Math.max(0, Math.min(geometry.shelfCount-1, nonNegInt(m.shelfIndex, i))),
      /* Which wall the row is on and how far down that wall it sits (0 is the
         wall's own top shelf). Optional, and absent stays absent: the report
         keys its per-wall chapters on the field being there, and a wall:null
         would read as a sixth wall. placement.js reads these first and falls
         back to the layout sections and the level text when they are missing,
         so a plan from before the fields existed still places every row. */
      ...(WALL_SET.has(m.wall) ? { wall:m.wall } : {}),
      ...(intOrNone(m.tier)!==undefined ? { tier:intOrNone(m.tier) } : {}),
      safety: {
        flag: (m.safety && SAFETY_FLAGS.has(m.safety.flag)) ? m.safety.flag : null,
        why: s(m.safety && m.safety.why) || null,
      },
      items: coverZoneParts(normalizeItems(m.items), s(m.zone)),
      surface: deriveSurface(m.surface, m.icon),
    })),
    geometry,
    layout: normalizeLayout(j.layout, geometry.shelfCount),
    safetyNotes: (j.safetyNotes||[]).map(s).filter(Boolean).slice(0,6),
    productNeeds: (Array.isArray(j.productNeeds)?j.productNeeds:[])
      .filter(p=>p && PRODUCT_TYPE_SET.has(p.type))
      .slice(0,10)
      .map(p=>({
        type:p.type,
        qty: Math.max(1, Math.min(12, Math.round(positive(p.qty,1)))),
        purpose: s(p.purpose),
        targetZone: s(p.targetZone),
        maxDims: (p.maxDims && positive(p.maxDims.w_in,0) && positive(p.maxDims.h_in,0) && positive(p.maxDims.d_in,0))
          ? {w_in:positive(p.maxDims.w_in,0), h_in:positive(p.maxDims.h_in,0), d_in:positive(p.maxDims.d_in,0)} : null,
        priority: p.priority==='high'?'high':'nice',
        /* Survives normalizeAi so a saved or reloaded plan still knows which
           products the user asked for. Dropping it here is how `observed` and
           `cite` were lost before — this whitelist is the whole contract. */
        ...(p.addedByUser ? { addedByUser:true } : {}),
        /* The catalog product the user picked for it in the 3D view's
           inventory. Only ever set alongside addedByUser; the shopping list
           reads it (js/catalog.js selectionFor) so a rebuilt list keeps the
           product they chose instead of the cheapest of its type. */
        ...(p.addedByUser && typeof p.pickedProductId==='string' && p.pickedProductId
          ? { pickedProductId:p.pickedProductId.slice(0,120) } : {}),
      })),
    /* Did anything actually look at this space? Demo scenarios set this false;
       a model plan comes from real photos, so absent means observed. The report
       uses it to scope prose that would otherwise read as findings. */
    observed: j.observed !== false,
    existingLede: s(j.existingLede),
    existing: (j.existing||[]).map(e=>({ico:iconKey(pick(e.icon, e.ico)), ft:s(pick(e.title, e.ft)), fd:s(pick(e.detail, e.fd))})),
    dontBuy: s(j.dontBuy),
    /* `cite` is the user's own answer, carried on the step's face rather than
       inside the collapsed "Why?" panel. It has to survive this whitelist or
       the report never sees it — the same way `observed` was dropped here and
       the honesty scoping vanished with it. */
    steps: (j.steps||[]).map(st=>{
      /* `rows` names the map rows a step works on, so the report can link a
         step to its shelves and the 3D view can light them; `goal` is the
         user's own goal the step answers, copied exactly, so a step can be
         filed under the thing that bugs them. Both optional, both emitted only
         with content: an absent `rows` means the whole space, and an empty
         array would mean the same to a careful reader and something else to a
         careless one. Rows are deduplicated and kept to the shelf count the
         rest of the plan was clamped to, or a step could point at a shelf the
         drawing does not have. */
      const rows = [...new Set((Array.isArray(st.rows)?st.rows:[]).map(intOrNone)
        .filter(r=>r!==undefined && r<geometry.shelfCount))];
      const goal = typeof st.goal==='string' ? st.goal.trim() : '';
      return {
        t:s(pick(st.task, st.t)), m:s(pick(st.time, st.m))||'–', w:s(pick(st.why, st.w)),
        ...(Number.isSafeInteger(st.stepId) && st.stepId>0 ? { stepId:st.stepId } : {}),
        ...(st.cite ? { cite:s(st.cite) } : {}),
        ...(rows.length ? { rows } : {}),
        ...(goal ? { goal } : {}),
      };
    }),
    ...(spotted.length ? { spotted } : {}),
    time: s(j.time)||'45–90 min',
    cost: s(j.cost)||'$0 / $45–85'
  };
}

/* The model id, as a person would write it.

   The byline built this with `.replace('claude-','').replace(/-/g,' ')`, which
   turned claude-sonnet-4-6 into "sonnet 4 6" — lowercase, and a version number
   with its decimal point spread into a space. Hyphens do two different jobs in
   these ids: they separate words, and they stand in for the dot in a version.
   Replacing both with the same character loses that.

   Deliberately tolerant of ids it has never seen. This is a byline, not a
   contract: an unrecognised shape should read a little plainly rather than
   render nothing or throw. A trailing build date is dropped because it is not
   something a reader needs. */
export function modelLabel(id){
  const raw = String(id || '').trim();
  if (!raw) return '';
  const parts = raw.replace(/^claude-/, '').split('-')
    // a dated build (20251001) or a moving alias is noise in a byline
    .filter(p => p && !/^\d{6,}$/.test(p) && p !== 'latest');
  if (!parts.length) return '';
  const out = [];
  for (const p of parts) {
    const isNum = /^\d+$/.test(p);
    // consecutive numbers are one version: 4, 6 -> 4.6
    if (isNum && out.length && /^[\d.]+$/.test(out[out.length - 1])) {
      out[out.length - 1] += '.' + p;
    } else {
      out.push(isNum ? p : p.charAt(0).toUpperCase() + p.slice(1));
    }
  }
  return out.join(' ');
}

/* ---------- Active-plan getters: AI result or demo fallback ---------- */
export function activeMapV2(){ return (state.ai && state.ai.map && state.ai.map.length) ? state.ai.map : MAP; }
export function activeGeometry(){
  if(state.ai && state.ai.geometry) return state.ai.geometry;
  return normalizeGeometry(DEMO_GEOMETRY, MAP.length);
}
/* The size of one shelf of the plan, for what fits behind what. A room's
   width is its walls', so there only the depth is known. */
export function shelfSpace(){
  const g=activeGeometry(), room=new Set(activeMapV2().map(m=>m.wall).filter(Boolean)).size>1;
  const many=((state.ai&&state.ai.layout&&state.ai.layout.sections)||[]).length>1;
  return { depth:room?14:g.depth, width:room||many?0:g.width, measured:!room&&!g.estimated };
}
export function activeSafetyNotes(){
  if(state.ai) return state.ai.safetyNotes || [];
  // demo shows safety notes only when the household says kids are present
  return state.household.kids.present==='yes' ? DEMO_SAFETY_NOTES : [];
}
export function activeProductNeeds(){
  // An EMPTY list is an answer, not missing data: "Use what I have" (the
  // wizard default) deliberately zeroes productNeeds. Falling back on empty
  // used to hand every $0 plan — pantry or workbench alike — the demo
  // pantry's $153 shopping list. Only a missing plan gets the demo needs.
  return state.ai ? (state.ai.productNeeds || []) : DEMO_PRODUCT_NEEDS;
}

/* What the photorealistic "after" render is drawn from: one entry per storage
   level, a name and what belongs on it.

   This used to compose the whole prompt here and send it as `instructions` —
   4000 characters of free text that the edge function passed to the image
   model verbatim, having no idea what it was asking for. The instruction is
   written server-side now (supabase/functions/_shared/renderBrief.js) and this
   sends only the data it fills in, which is the same direction the analysis
   context travels: the client describes, the server instructs.

   The per-row safety note is deliberately not included. It is the household's
   own line — "keep these out of reach of your 3-year-old" — and it tells an
   image model nothing, because the placement it explains is already expressed
   by which zone the items are in. */
export function renderZones(){
  /* And what stands on it, by name. The preview was drawn from the zone's
     title alone, so a plan that moved six named things onto a shelf produced a
     photo that moved almost none of them (tester video, 2026-12-30). Names
     only: an item's flags and size are the plan's reasoning, not something to
     draw. The server caps and sanitizes the list. */
  return activeMapV2().map(m=>{
    const items=(Array.isArray(m.items)?m.items:[]).map(it=>it && typeof it.name==='string' ? it.name.trim() : '').filter(Boolean);
    return { level:m.lv, zone:m.zone, ...(items.length?{ items }:{}) };
  });
}

// Assemble the context object the analyze-space edge function expects
export function buildAnalysisContext(){
  const toggles={};
  Object.keys(state).forEach(k=>{ if(k.startsWith('detail_')) toggles[k.slice(7)]=state[k]; });
  const h=state.household;
  const notes=(h.notes||'').trim();
  const household = (h.kids.present!==null || h.pets.present!==null || h.mobility.length || notes) ? {
    /* Counts are forwarded, not just presence. The wizard asks how many adults,
       kids and pets live here — steppers that go to twelve — and none of it
       reached the model: only the yes/no. A household of one and a household of
       six got the same plan, while the header chip dutifully echoed "6 adults"
       back, which is how an answer looks alive while being discarded. */
    /* After the photo step's one question the counts are placeholders, so
       they stay home: the model gets who is here, not a number nobody gave. */
    adults:state.householdQuick ? null : Math.max(0, Number(h.adults)||0),
    /* `ageYears` alongside `ages`: the prompt's hard safety rules are written in
       numbers ("kids ages 0-9", "your 3-year-old") and the wizard collects four
       words, so the model was being asked to guess what a "Big kid" is before it
       could apply a rule that decides where the bleach goes. */
    kids:{present:h.kids.present==='yes', count:state.householdQuick ? null : Math.max(0, Number(h.kidCount)||0),
      ages:h.kids.ages.slice(),
      // "Kids under 10" is the whole answer until they name an age.
      ageYears:kidAgeYears(h.kids.ages) || (state.householdQuick && h.kids.present==='yes' ? { min:0, max:9 } : null),
      /* `answered` separates "no kids" from a question nobody answered. The
         steppers start at zero, so 'no' is also what a person who never
         touched them sends; only a moved counter (or a yes) is an answer.
         The validator treats an unanswered household conservatively:
         hazards still go out of reach (hazards.js householdRisk). */
      answered:!!state.householdTouched || h.kids.present==='yes'},
    pets:{present:h.pets.present==='yes', count:state.householdQuick ? null : Math.max(0, Number(h.petCount)||0), types:h.pets.types.slice(),
      answered:!!state.householdTouched || h.pets.present==='yes'},
    mobility:h.mobility.slice(),
    notes,
  } : null;
  return {
    spaceType: state.space || 'pantry',
    room: state.room || null,
    /* archetype and touched travel with the setup: the archetype is the shape
       the app will draw, and `touched` says whether the user picked the card or
       merely left the preselected one, which is the difference between an
       answer and a default. The edge function pins layout.type to the archetype
       only when the choice was real. */
    setup: state.setup ? {
      id: state.setup,
      label: state.setupLabel || state.setup,
      archetype: SETUP_ARCHETYPE[state.setup] || null,
      touched: !!state.setupTouched,
    } : null,
    /* The user's own first answer, not the engine id it was bridged to. The id
       is a five-way bucket built for the deterministic scenarios; sending it
       here rendered as "Their main goal: unsure" for most of the wizard's
       options, which is a claim about the user, and a wrong one. */
    goal: (state.goals && state.goals[0]) || state.goal || null,
    goals: (state.goals||[]).slice(),      // the user's own words — cite verbatim
    styles: (state.styles||[]).slice(),
    /* `touched` travels with the shopping answer for the same reason it does
       with the setup: the value alone cannot tell the model whether the user
       chose it or merely left the card we preselected, and the backend turns
       "Use what I have" into a hard rule that empties the shopping list. */
    shopping: state.shoppingPref || null,
    shoppingTouched: !!state.shoppingTouched,
    detected: (state.detected||[]).slice(),
    /* The quick photo read (js/photoScan.js): the things it named with the
       shelf each sits on now, and the organizers the user confirmed they
       already have. Both are description, rendered in the untrusted block. */
    scan: state.scan ? { items: (state.scan.items||[]).slice(), containers: [], doorBins: state.scan.doorBins || null, bottleRack: state.scan.bottleRack || null } : null,
    owned: (state.owned||[]).map(o=>({ type:o.type, count:o.count })),
    /* Only the user's own list travels. buildResults copies the plan's
       categories into state.cats whenever the contents step was left alone,
       so a re-run sent the model its previous guesses back under "This is
       their own edited list": quoted to itself as the user, and a category it
       had got wrong was now one the user had confirmed. The flag goes with the
       list for the reason setupTouched and shoppingTouched do, so the prompt
       can say which it was rather than infer it from an empty array. */
    categories: state.catsTouched ? (state.cats||[]).slice() : [],
    categoriesTouched: !!state.catsTouched,
    /* The chips the contents step actually showed, filtered the way the step
       filters them (no kid chips for a household without kids). It is what
       lets the server tell "saw it and the user never had a chip for it" from
       "saw it and the user unticked it", which is the difference between
       adding something to the plan and respecting a choice to leave it out.
       Same fallback as the step itself when no space is chosen yet. */
    categoriesOffered: optionsForHousehold((SPACE_CFG[state.space] || SPACE_CFG.pantry).categories, state.household),
    prefs: [...(state.prefs||[])],
    budget: state.budget || null,
    effort: state.effort || null,
    // The effort card arrives preselected too; see shoppingTouched above.
    effortTouched: !!state.effortTouched,
    toggles,
    /* The offline plan reads these to size itself, card default or not; the
       analysis must not (analysisContextForPhotos). */
    dims: state.dims,
    dimsMeasured: dimsMeasured(state.dims, state.setup),
    /* Display preference, not a measurement — state.dims stays in inches for
       the plan and 3D contract. It travels here only so the offline engine's
       generated sentences quote the same system the person who generated them
       is reading, rather than inches regardless. */
    metric: state.units === 'metric',
    household,
  };
}

/* The context the photo analysis gets. The same answers, except that a size
   nobody measured stays home: the prompt reads `dims` as "User-measured
   dimensions" and tells the model to use them instead of estimating, so a
   setup card's default size used to replace what the photos showed, in the
   plan and in the 3D view. Without them the model estimates from the photos,
   which is what the prompt asks for when the user gave none. */
export function analysisContextForPhotos(){
  const ctx = buildAnalysisContext();
  if(!ctx.dimsMeasured) ctx.dims = null;
  return ctx;
}
