/* ============================================================
   The quick photo read, run from the photos step.

   Photos come second in the wizard so this can run before the questions it
   answers: as soon as photos are added (or one is removed) the set is read by
   supabase/functions/scan-space, and the answer pre-fills the setup card, the
   size, the contents chips and the organizer list (applyScanAnswers). It never
   blocks: Continue works while it runs, and an answer that lands after the
   user has moved on still fills whatever they have not answered yet.

   A failed read is quiet. The photos still go to the full analysis after
   Review, so nothing the user did is lost; they just answer the questions
   themselves, the way they did before this existed.
   ============================================================ */
import { state, currentPlanInstance, planInstanceIsCurrent } from './state.js';
import { escapeHtml } from './ui.js';
import { scanSpace } from './api.js';
import { fileToScaledB64, MAX_PHOTOS } from './media.js';
import { SPACE_CFG, SETUP_TYPES, optionsForHousehold } from './wizard-data.js';
import { normalizeScan, scanHasContent, containerLabel } from '../supabase/functions/_shared/scanSchema.js';
import { applyScanAnswers, retractScanAnswers } from './screens/wizard.js';

let controller = null;
let lastKey = '';
/* A read is in flight. The quick plan waits for it: the read picks the setup
   and size that plan is built on. */
export const readingPhotos = () => !!controller;
/* Reads already paid for in this page, by photo set. Removing a photo and
   putting it back, or going back a step and forward again, used to send the
   same photos to the model again. Small and page-scoped: a reload reads
   afresh, and only a successful read is kept. */
const SCAN_CACHE_MAX = 4;
const scanCache = new Map();
export function cachedScan(key){ return scanCache.has(key) ? scanCache.get(key) : null; }
function remember(key, scan){
  scanCache.delete(key);
  scanCache.set(key, scan);
  while(scanCache.size > SCAN_CACHE_MAX) scanCache.delete(scanCache.keys().next().value);
}

/* A photo set's identity. File objects carry no id, so the name, size and
   time together stand in for one; re-adding the same files reads nothing. */
function keyFor(files){
  return files.map(f => [f.name, f.size, f.lastModified].join(':')).join('|');
}

/* The options the next steps offer, so the read answers in their terms. */
export function scanOptions(){
  const space = state.space || 'pantry';
  return {
    spaceType: space,
    setups: (SETUP_TYPES[space] || []).map(t => ({ id: t.id, label: t.label })),
    categories: optionsForHousehold((SPACE_CFG[space] || SPACE_CFG.pantry).categories, state.household),
  };
}

function ui(){
  return {
    spin: document.getElementById('photo-analyzing'),
    found: document.getElementById('photo-detected'),
    chips: document.getElementById('photo-detected-chips'),
    note: document.getElementById('photo-scan-note'),
  };
}

/* The summary under the photos: what we will pre-fill, in the words the next
   steps use. Exported for the reload path, which restores a saved read. */
export function renderScanSummary(scan = state.scan){
  const { found, chips } = ui();
  // A read in flight owns the panel; with no read at all it belongs to the
  // no-backend detection in capture.js, which this must not hide.
  if(!found || !chips || controller || !scan) return;
  if(!scanHasContent(scan) || !state.uploadedFiles.length){ found.classList.add('hide'); return; }
  const parts = [];
  const setup = scan.seenSetup && (SETUP_TYPES[state.space] || []).find(t => t.id === scan.seenSetup);
  if(setup) parts.push(`Looks like: ${setup.label}`);
  if(scan.shelfCount) parts.push(`${scan.shelfCount} ${scan.shelfCount === 1 ? 'level' : 'levels'}`);
  if(scan.size) parts.push(`About ${Math.round(scan.size.w_in / 12 * 2) / 2} ft wide (estimate)`);
  scan.containers.slice(0, 4).forEach(c => parts.push(containerLabel(c.type, c.count)));
  // A thing read through a shadow or a half-hidden label says so.
  scan.items.slice(0, 6).forEach(i => parts.push(i.uncertain ? `${i.name} (not sure)` : i.name));
  if(scan.items.length > 6) parts.push(`+${scan.items.length - 6} more things`);
  chips.innerHTML = parts.map(p => `<span class="wz-detected-chip">${escapeHtml(p)}</span>`).join('');
  found.classList.remove('hide');
}

function setNote(text){
  const { note } = ui();
  if(!note) return;
  note.textContent = text || '';
  note.classList.toggle('hide', !text);
}

/* Changing plans does not remove tiles one by one. Retire the read and
   its UI here, including the key which would suppress re-adding the file. */
export function cancelPhotoScan(){
  controller?.abort();
  controller=null;
  lastKey='';
  scanCache.clear();
  if(typeof document==='undefined') return;
  const { spin, found }=ui();
  spin?.classList.add('hide');
  found?.classList.add('hide');
  setNote('');
}

/* Read the current photos. Safe to call on every change: an unchanged set is
   skipped, and a newer call cancels the one in flight. */
export async function runPhotoScan(){
  const files = (state.uploadedFiles || []).slice(0, MAX_PHOTOS);
  const instance = currentPlanInstance();
  const space = state.space;
  const key = JSON.stringify([instance, space, keyFor(files)]);
  const { spin, found } = ui();
  if(!files.length){
    if(controller) controller.abort();
    controller = null; lastKey = '';
    // No photos, no photo answers: what the read filled goes back.
    retractScanAnswers();
    if(spin) spin.classList.add('hide');
    if(found) found.classList.add('hide');
    setNote('');
    return;
  }
  if(key === lastKey) return;
  lastKey = key;
  if(controller) controller.abort();
  const cached = cachedScan(key);
  if(cached){
    controller = null;
    applyScanAnswers(cached);
    if(spin) spin.classList.add('hide');
    setNote('');
    renderScanSummary(cached);
    return;
  }
  const mine = controller = new AbortController();
  const current = () => mine===controller && planInstanceIsCurrent(instance)
    && state.space===space && files.length===state.uploadedFiles.length
    && files.every((file,i) => state.uploadedFiles[i]===file);
  if(spin) spin.classList.remove('hide');
  if(found) found.classList.add('hide');
  setNote('');
  try{
    const encoded = await Promise.all(files.map(f =>
      fileToScaledB64(f).then(data => ({ media_type: 'image/jpeg', data })).catch(() => null)));
    if(!current()) return;
    const images = encoded.filter(Boolean);
    if(!images.length) throw new Error('unreadable');
    const options = scanOptions();
    const answer = await scanSpace(images, options, { signal: mine.signal });
    if(!current()) return;
    const scan = normalizeScan(answer && answer.scan, { setups: options.setups.map(s => s.id), categories: options.categories, space: options.spaceType });
    if(scanHasContent(scan)){ applyScanAnswers(scan); remember(key, scan); }
    else retractScanAnswers();
    controller = null;
    renderScanSummary(scan);
    if(!scanHasContent(scan)) setNote('We could not pick out much from these photos. A wider, brighter shot helps, or just answer the next questions.');
  }catch(e){
    if(!current() || (e && e.code === 'aborted')) return;
    lastKey = '';   // let the same photos try again on the next change
    /* The answers on screen came from a photo set that is no longer the
       one in the step. Leaving them would plan from photos the user
       removed; the user answers the questions themselves instead. */
    retractScanAnswers();
    setNote(e && e.code === 'ai_budget'
      ? 'We cannot read photos right now, because our AI budget is used up. Answer the next questions and your plan will be based on those.'
      : e && e.code === 'rate_limited'
      ? 'We will read your photos when we build the plan. For now, answer the next questions yourself.'
      : 'We could not read your photos just now. They still go into your plan, so carry on.');
  }finally{
    if(mine === controller) controller = null;
    if(!controller && spin) spin.classList.add('hide');
  }
}
