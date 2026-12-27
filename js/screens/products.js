import { ROOMS, AREAS, fmtIn, areaFor, roomFor } from '../wizard-data.js';
import { isMetric } from '../state.js';
import { loadCatalog, priceAsOf, fmtChecked, TYPE_LABEL, ILLUSTRATION_NOTE, isIllustration, inSpace } from '../catalog.js';
import { withAffiliate, affiliateRel, affiliateDisclosure } from '../affiliates.js';
import { productArt } from '../product-art.js';
import { go } from '../router.js';
import { loadDemoScenarios } from '../planScreens.js';
import { setArea, confirmAreaChange } from './wizard.js';
import { escapeHtml as esc } from '../ui.js';

/* ============================================================
   Product library: every item TidyMapper can suggest, grouped by room, then
   by what it is.

   Where a product is listed is the catalog's own `library_spaces`
   (data/catalog.json), chosen by a person for each product. It used to be
   read out of each space's sample plan, which put a product under every
   space whose sample asked for its category: the same clear bins eight
   times, an over-the-door pantry rack under Cabinets only (the sample
   pantry has no door), and a mop holder under the bedroom closet because
   the closet asks for "a hook rack" (owner, 2026-12-08). The planner is
   unaffected: it still matches by category, size and `spaces`
   (catalog.js inSpace), and a test holds every listed space to one the
   planner could pick the product for.

   The whole library shows each product once, by category, tagged with
   the spaces it suits in their room colours. Picking a room shows that
   room's products and spaces; picking a space narrows to it. A category's sentence is the
   space's own plan wording when one space is picked and its plan asks for
   that category, and a plain description otherwise.
   ============================================================ */

let catalog = null;
// Read out of demo-scenarios.js, which arrives with the catalog on first open
// rather than with the landing page (it is 150KB of plan copy).
let getDemoScenario = null;
let built = false;
const filters = { room: 'all', space: 'all', type: 'all', q: '' };

/* What a plan asks each category for, in one space. With kids and pets
   present, so the child-safety hardware is included; it is then labelled
   as conditional rather than shown as standard. */
const KID_HOUSEHOLD = { kids: { present: 'yes', ages: ['Toddler'] }, pets: { present: 'yes' } };
const purposeCache = new Map();
function planPurpose(spaceId, type){
  if(!purposeCache.has(spaceId)){
    const needs = getDemoScenario(spaceId, null, KID_HOUSEHOLD).productNeeds || [];
    const map = new Map();
    needs.forEach(n => { if(!map.has(n.type)) map.set(n.type, n.purpose); });
    purposeCache.set(spaceId, map);
  }
  return purposeCache.get(spaceId).get(type) || '';
}

/* A category in a few words, for a room seen as a whole. */
const CATEGORY_BLURB = {
  'clear-bin': 'See what is inside without lifting the lid, and pull a whole group out at once.',
  basket: 'Hide the visual clutter and keep soft or odd-shaped things together.',
  turntable: 'One spin brings the back row to the front, so nothing gets lost in a corner.',
  'can-riser': 'Cans in rows you can read, oldest at the front.',
  'shelf-riser': 'Use the empty air above short items: a second level on one shelf.',
  'door-rack': 'Turns the back of a door into storage for small, light things.',
  'airtight-container': 'Keeps dry goods fresh and shows at a glance when you are running low.',
  'drawer-organizer': 'Gives every small thing its own spot, so the drawer stays sorted.',
  'hook-rack': 'Gets long handles and hanging things off the floor and onto the wall.',
  'label-set': 'Everyone in the house knows where things go back.',
  'safety-latch': 'Keeps little hands and paws out of cleaners and sharp things.',
};
const KID_ONLY = new Set(['safety-latch']);
const TYPE_ORDER = Object.keys(TYPE_LABEL);

/* ---------- Formatting ---------- */
// Keep catalog precision for fit decisions. Label thickness is only a
// placeholder in the catalog, so show the measured face of each label.
function dimStr(product){
  const d = product.dims_in;
  if(!d) return '';
  const metric = isMetric();
  const size = inches => fmtIn(inches, metric, metric ? 1 : 2);
  const face = `${size(d.w)} W × ${size(d.h)} H`;
  return product.tags?.includes('per-label-size') ? face + ' per label' : `${face} × ${size(d.d)} D`;
}
function priceStr(p){
  return p == null ? 'Price varies' : '$' + (Number.isInteger(p) ? p : p.toFixed(2));
}

/* ---------- What is on offer ---------- */

/* Products that can be bought, each with the spaces the library lists it
   under. A product marked unavailable stays in the file (saved plans
   reconcile against it) but is not something to browse. */
function onOffer(){
  return catalog.products.filter(p => p.available !== false && listedIn(p).length);
}
function listedIn(p){
  return (Array.isArray(p.library_spaces) ? p.library_spaces : []).filter(id => inSpace(p, id));
}
const roomSpaces = roomId => (AREAS[roomId] || []).map(a => a.id);

function searchText(p){
  const spaces = listedIn(p).map(id => areaFor(id).label);
  return [p.name, p.brand, TYPE_LABEL[p.type] || p.type, ...spaces, ...(p.tags || [])].join(' ').toLowerCase();
}
function matchesQuery(p){
  const words = filters.q.toLowerCase().split(/\s+/).filter(Boolean);
  if(!words.length) return true;
  const hay = searchText(p);
  // "bins" finds "bin": a trailing s is dropped before matching.
  return words.every(w => hay.includes(w) || (w.length > 3 && w.endsWith('s') && hay.includes(w.slice(0, -1))));
}

/* The spaces of one room a product shows under, after the space filter. */
function spacesHere(p, roomId){
  const ids = listedIn(p).filter(id => roomSpaces(roomId).includes(id));
  return filters.space === 'all' ? ids : ids.filter(id => id === filters.space);
}

/* Everything the room, space and search filters leave: one group for the
   whole library, or the chosen room's. The category filter is applied
   after, so its chips can list what is there. */
function visibleByRoom(){
  const pool = onOffer().filter(matchesQuery);
  if(filters.room === 'all') return [{ room: null, items: pool }];
  const room = ROOMS.find(r => r.id === filters.room);
  return [{ room, items: pool.filter(p => spacesHere(p, room.id).length) }];
}

/* ---------- Rendering ---------- */

/* Our illustration when the catalog has one, the category drawing when it
   doesn't, and the drawing again if the image fails to load. A picture can
   be opened larger: the whole visual is a button. */
function productVisual(p){
  const art = productArt(p.type);
  if(!p.img) return `<span class="pc-art card-visual">${art}</span>`;
  /* An illustrative image is ours, generated to show the kind of thing, not a
     photo of this exact listing: it says so on the image, so nobody buys
     expecting the colour or finish it happens to show. A retailer photo, once
     a licensed feed fills `img`, carries no img_kind and no label. */
  const illus = p.img_kind === 'illustrative';
  return `<button type="button" class="pc-zoom" data-zoom="${esc(p.id)}" aria-label="Enlarge picture of ${esc(p.name)}">` +
    `<span class="pc-art card-visual has-photo">${art}` +
    `<img${illus ? ' class="illus"' : ''} src="${esc(p.img)}" alt="${illus ? 'Illustration of ' + esc(p.name) : esc(p.name)}" ` +
    `width="720" height="450" loading="lazy" decoding="async" ` +
    `onerror="this.parentElement.classList.remove('has-photo');this.closest('.pc-zoom').disabled=true;this.nextElementSibling&&this.nextElementSibling.remove();this.remove()">` +
    (illus ? '<span class="pc-illus" aria-hidden="true">Illustration</span>' : '') +
    `<span class="pc-zoom-hint" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2M11 8v6M8 11h6"/></svg></span>` +
    `</span></button>`;
}

function productCard(p, roomId){
  /* The spaces it suits, as tape in each one's room colour: all of them
     across the whole library, the ones in this room once a room is picked,
     none once a single space is (the heading already says it). */
  const ids = filters.space !== 'all' ? [] : listedIn(p).filter(id => !roomId || roomSpaces(roomId).includes(id));
  const tags = ids.length
    ? `<ul class="pc-spaces" aria-label="Good for">${ids.map(id => `<li data-room="${roomFor(id).id}">${esc(areaFor(id).label)}</li>`).join('')}</ul>`
    : '';
  return `
    <article class="pcard">
      ${productVisual(p)}
      <div class="pc-body">
        <div class="pc-head">
          <span class="pc-brand">${esc(p.brand)}</span>
          <span class="pc-price">${priceStr(p.price_usd)}</span>
        </div>
        <a class="pc-name" href="${esc(withAffiliate(p.url, p.retailer))}" target="_blank" rel="${affiliateRel(p.retailer)}">${esc(p.name)}</a>
        ${tags}
        <div class="pc-meta">
          <span class="pc-dims">${dimStr(p)}</span>
          <span class="pc-retailer">at ${esc(p.retailer)}</span>
        </div>
      </div>
    </article>`;
}

function typeBlock(type, products, roomId){
  const why = (filters.space !== 'all' && planPurpose(filters.space, type)) || CATEGORY_BLURB[type] || '';
  return `
    <section class="ptype">
      <h3>${esc(TYPE_LABEL[type] || type)} <span class="ptype-n">${products.length}</span>${KID_ONLY.has(type) ? '<span class="ptype-tag">with kids or pets</span>' : ''}</h3>
      ${why ? `<p class="ptype-why">${esc(why)}</p>` : ''}
      <div class="pcards">${products.map(p => productCard(p, roomId)).join('')}</div>
    </section>`;
}

/* One room's block, or with no room the whole library in one: each product
   once, by category, its tags saying which rooms and spaces it suits. */
function roomBlock(room, items){
  const shown = items.filter(p => filters.type === 'all' || p.type === filters.type);
  if(!shown.length) return '';
  const types = TYPE_ORDER.filter(t => shown.some(p => p.type === t));
  const area = filters.space !== 'all' ? areaFor(filters.space) : null;
  const n = `${shown.length} ${shown.length === 1 ? 'product' : 'products'}`;
  const key = room ? room.id : 'all';
  const title = area ? area.label : room ? room.label : 'Every room';
  const sub = area ? room.label : room ? (AREAS[room.id] || []).map(a => a.label).join(' · ') : 'Each one once, tagged with the spaces it suits';
  return `
    <section class="proom"${room ? ` data-room="${room.id}"` : ''} aria-labelledby="proom-${key}">
      <header class="proom-head">
        <div>
          <h2 id="proom-${key}">${esc(title)}</h2>
          <p class="proom-sub">${esc(sub)} &middot; ${n}</p>
        </div>
        ${area ? `<button type="button" class="btn btn-sm proom-plan" data-plan-room="${room.id}" data-plan-area="${area.id}">Plan my ${esc(area.short)}</button>` : ''}
      </header>
      ${types.map(t => typeBlock(t, shown.filter(p => p.type === t), room && room.id)).join('')}
    </section>`;
}

const chip = (val, label, active, extra = '') =>
  `<button type="button" class="chip${active ? ' sel' : ''}" aria-pressed="${active}" data-val="${val}"${extra}>${esc(label)}</button>`;

function renderFilters(){
  const roomWrap = document.getElementById('prod-room-filter');
  const spaceWrap = document.getElementById('prod-space-filter');
  const typeWrap = document.getElementById('prod-type-filter');
  if(!roomWrap || !typeWrap) return;
  roomWrap.innerHTML = chip('all', 'All rooms', filters.room === 'all')
    + ROOMS.map(r => chip(r.id, r.label, filters.room === r.id, ` data-room="${r.id}"`)).join('');

  /* Spaces of the chosen room that have something to show. */
  if(spaceWrap){
    const row = spaceWrap.closest('.prod-filter');
    if(filters.room === 'all'){
      filters.space = 'all';
      if(row) row.hidden = true;
    } else {
      const offer = onOffer();
      const areas = (AREAS[filters.room] || []).filter(a => offer.some(p => listedIn(p).includes(a.id)));
      if(!areas.some(a => a.id === filters.space)) filters.space = 'all';
      const room = ROOMS.find(r => r.id === filters.room);
      spaceWrap.innerHTML = chip('all', `All of ${room.label.toLowerCase()}`, filters.space === 'all')
        + areas.map(a => chip(a.id, a.label, filters.space === a.id)).join('');
      if(row) row.hidden = false;
    }
  }

  /* Only categories the other filters leave something in. Every category
     used to be offered under every room, so Bedroom listed can risers and
     picking one gave an empty page (QA, 2026-12). */
  const present = new Set(visibleByRoom().flatMap(g => g.items.map(p => p.type)));
  const used = TYPE_ORDER.filter(t => present.has(t));
  if(filters.type !== 'all' && !used.includes(filters.type)) filters.type = 'all';
  typeWrap.innerHTML = chip('all', 'Everything', filters.type === 'all')
    + used.map(t => chip(t, TYPE_LABEL[t] || t, filters.type === t)).join('');
}

function renderList(){
  const wrap = document.getElementById('prod-groups');
  if(!wrap || !catalog) return;
  const groups = visibleByRoom();
  const html = groups.map(g => roomBlock(g.room, g.items)).join('');
  wrap.innerHTML = html || `<div class="prod-empty"><p>Nothing matches${filters.q ? ` &ldquo;${esc(filters.q)}&rdquo;` : ''} here.</p>
    <button type="button" class="btn btn-ghost btn-sm" data-clear-filters>Show everything</button></div>`;

  // One count for the whole result, read out when it changes.
  const ids = new Set(groups.flatMap(g => g.items.filter(p => filters.type === 'all' || p.type === filters.type).map(p => p.id)));
  const count = document.getElementById('prod-count');
  if(count) count.textContent = `${ids.size} ${ids.size === 1 ? 'product' : 'products'}`
    + (filters.q ? ` matching “${filters.q}”` : '');

  const asOf = priceAsOf();
  const note = document.getElementById('prod-asof');
  // This page carries every affiliate link on the site, so the FTC disclosure
  // that already accompanies the report's shopping card belongs here too.
  // Disclosure first: the FTC asks for it to be conspicuous, not the tail of
  // a long note.
  if(note) note.textContent = [
    affiliateDisclosure(),
    asOf ? `Prices approximate, checked ${fmtChecked(asOf)}. Links open the retailer's own page.` : '',
    catalog.products.some(p => isIllustration(p.img)) ? ILLUSTRATION_NOTE : '',
  ].filter(Boolean).join(' ');
}
const rerender = () => { renderFilters(); renderList(); };

/* ---------- Enlarged picture ----------
   A native modal dialog: it traps focus, closes on Escape, and hands focus
   back to the picture that opened it. "Zoom in" (or a tap on the picture)
   doubles it inside a scrolling frame, which a finger, a trackpad or the
   arrow keys can pan. */
let zoomTrigger = null;
function openZoom(p, trigger){
  const dlg = document.getElementById('prod-zoom');
  if(!dlg || typeof dlg.showModal !== 'function') return;
  zoomTrigger = trigger;
  const illus = p.img_kind === 'illustrative';
  dlg.querySelector('#pzoom-title').textContent = p.name;
  const img = dlg.querySelector('#pzoom-img');
  img.src = p.img;
  img.alt = (illus ? 'Illustration of ' : '') + p.name;
  dlg.querySelector('.pzoom-illus').hidden = !illus;
  dlg.querySelector('#pzoom-meta').textContent = `${p.brand} · ${priceStr(p.price_usd)} · ${dimStr(p)}`;
  const link = dlg.querySelector('#pzoom-link');
  link.href = withAffiliate(p.url, p.retailer);
  link.rel = affiliateRel(p.retailer);
  link.textContent = `View at ${p.retailer}`;
  setZoomed(dlg, false);
  dlg.showModal();
  dlg.querySelector('#pzoom-toggle').focus();
}
function setZoomed(dlg, on, at){
  const stage = dlg.querySelector('.pzoom-stage');
  const toggle = dlg.querySelector('#pzoom-toggle');
  stage.classList.toggle('zoomed', on);
  toggle.setAttribute('aria-pressed', String(on));
  toggle.textContent = on ? 'Zoom out' : 'Zoom in';
  if(on){
    stage.tabIndex = 0;
    stage.setAttribute('aria-label', 'Zoomed picture. Scroll or use the arrow keys to look around.');
    // Centre on the point tapped, or the middle.
    const fx = at ? at.x : 0.5, fy = at ? at.y : 0.5;
    requestAnimationFrame(() => {
      stage.scrollLeft = fx * stage.scrollWidth - stage.clientWidth / 2;
      stage.scrollTop = fy * stage.scrollHeight - stage.clientHeight / 2;
    });
  } else {
    stage.removeAttribute('tabindex');
    stage.removeAttribute('aria-label');
  }
}
function wireZoom(){
  const dlg = document.getElementById('prod-zoom');
  if(!dlg) return;
  const stage = dlg.querySelector('.pzoom-stage');
  dlg.querySelector('.pzoom-close').addEventListener('click', () => dlg.close());
  dlg.querySelector('#pzoom-toggle').addEventListener('click', () => setZoomed(dlg, !stage.classList.contains('zoomed')));
  stage.addEventListener('click', e => {
    if(stage.classList.contains('zoomed')) return setZoomed(dlg, false);
    const r = e.target.getBoundingClientRect();
    setZoomed(dlg, true, { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
  });
  // A click on the dimmed backdrop lands on the dialog itself.
  dlg.addEventListener('click', e => { if(e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => {
    if(zoomTrigger && zoomTrigger.isConnected) zoomTrigger.focus();
    zoomTrigger = null;
  });
}

/* Hover magnifier, for a mouse only: the picture grows under the pointer,
   centred where it points. Touch screens tap to open the large view. */
const finePointer = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;
function wireMagnifier(groups){
  groups.addEventListener('mousemove', e => {
    const btn = e.target.closest('.pc-zoom');
    if(!btn || btn.disabled || !finePointer()) return;
    const r = btn.getBoundingClientRect();
    btn.style.setProperty('--zx', `${((e.clientX - r.left) / r.width) * 100}%`);
    btn.style.setProperty('--zy', `${((e.clientY - r.top) / r.height) * 100}%`);
    btn.classList.add('magnify');
  });
  groups.addEventListener('mouseout', e => {
    const btn = e.target.closest('.pc-zoom');
    if(btn && !btn.contains(e.relatedTarget)) btn.classList.remove('magnify');
  });
}

/* ---------- Entry ---------- */
export async function buildProducts(){
  if(built) return;
  // openProducts() navigates here first and then builds, so the screen is blank
  // for the length of the catalog fetch. Fill it with the shape of what's coming.
  const groupsEl = document.getElementById('prod-groups');
  if(groupsEl){
    groupsEl.setAttribute('aria-busy','true');
    groupsEl.innerHTML = `<div class="proom" aria-hidden="true" style="padding:16px">
        <span class="skeleton skeleton-text short" style="height:16px"></span>
        <ul class="sk-list" style="margin-top:14px">
          <li class="sk-prod"><span class="skeleton sk-thumb"></span>
            <span class="sk-lines"><span class="skeleton skeleton-text long"></span>
            <span class="skeleton skeleton-text short"></span></span></li>
        </ul>
      </div>`.repeat(2);
  }
  try{
    const [cat, scenarios] = await Promise.all([loadCatalog(), loadDemoScenarios()]);
    catalog = cat;
    getDemoScenario = scenarios.getDemoScenario;
  }catch(e){
    if(groupsEl){
      groupsEl.removeAttribute('aria-busy');
      groupsEl.innerHTML = '<p class="load-failed">We could not load the product library just now. '
        + 'Please try again in a moment.</p>';
    }
    return;
  }
  if(groupsEl) groupsEl.removeAttribute('aria-busy');
  built = true;
  rerender();

  const rooms = document.getElementById('prod-room-filter');
  const spaces = document.getElementById('prod-space-filter');
  const types = document.getElementById('prod-type-filter');
  const search = document.getElementById('prod-search');
  const groups = document.getElementById('prod-groups');
  rooms.addEventListener('click', e => {
    const b = e.target.closest('.chip'); if(!b) return;
    filters.room = b.dataset.val; filters.space = 'all'; rerender();
  });
  if(spaces) spaces.addEventListener('click', e => {
    const b = e.target.closest('.chip'); if(!b) return;
    filters.space = b.dataset.val; rerender();
  });
  types.addEventListener('click', e => {
    const b = e.target.closest('.chip'); if(!b) return;
    filters.type = b.dataset.val; rerender();
  });
  if(search){
    search.value = filters.q;
    search.addEventListener('input', () => { filters.q = search.value.trim(); rerender(); });
  }
  groups.addEventListener('click', e => {
    const zoom = e.target.closest('.pc-zoom');
    if(zoom){
      const p = catalog.products.find(x => x.id === zoom.dataset.zoom);
      if(p && p.img) openZoom(p, zoom);
      return;
    }
    if(e.target.closest('[data-clear-filters]')){
      Object.assign(filters, { room: 'all', space: 'all', type: 'all', q: '' });
      if(search) search.value = '';
      rerender();
      return;
    }
    const b = e.target.closest('[data-plan-area]'); if(!b) return;
    if(!confirmAreaChange(areaFor(b.dataset.planArea).label)) return;
    setArea(b.dataset.planRoom, b.dataset.planArea);
    go('capture');
  });
  wireMagnifier(groups);
  wireZoom();
}

export function openProducts(roomId){
  if(roomId){ filters.room = roomId; filters.space = 'all'; }
  go('products');   // the router emits screen_viewed for the funnel
  buildProducts().then(() => { if(roomId) rerender(); });
  scrollTo(0, 0);
}
