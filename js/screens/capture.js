/* ============================================================
   Photos step — "Add a few honest photos".

   A grid of square photo tiles plus an add tile, exactly per the design
   prototype. The existing client-side quality pre-check stays: dark or
   blurry photos get an advisory badge, never a block.

   Detection: with a backend, adding or removing a photo runs the quick
   photo read (js/photoScan.js), which pre-fills the steps after this one
   from what the photos really show. With no backend configured, the
   design's client-side "Here's what we spotted" affordance pre-fills the
   contents step from the space's detection list.
   ============================================================ */
import { SPACE_CFG } from '../wizard-data.js';
import { state } from '../state.js';
import { toast, escapeHtml } from '../ui.js';
import { backendConfigured } from '../config.js';
import { assessImageFile, qualityLabel } from '../imageQuality.js';
import { MAX_PHOTOS } from '../media.js';
import { runPhotoScan, renderScanSummary, readingPhotos } from '../photoScan.js';
import { SAFETY_OPTIONS, safetySelection, toggleSafety } from './wizard.js';
import { startQuickPlan } from '../router.js';

/* Per-file quality verdicts, keyed by the File object so they survive reorder
   and removal. Advisory only: a flagged photo still uploads if the user keeps it. */
const photoQuality = new WeakMap();
/* Object URLs per File, revoked on removal. */
const previewUrls = new WeakMap();

export function buildCapture(){
  renderPhotoTiles();
  const input = document.getElementById('photo-input');
  if(input) input.onchange = () => { handleFiles(input.files); input.value = ''; };
  const camera = document.getElementById('camera-input');
  if(camera) camera.onchange = () => { handleFiles(camera.files); camera.value = ''; };
}

/* A touch screen is where a camera is at hand. Desktop browsers ignore
   capture= and would show a second button that opens the same file dialog. */
const hasTouchCamera = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

export function renderPhotoTiles(){
  const grid = document.getElementById('photo-tiles');
  if(!grid) return;
  grid.innerHTML = '';
  let flagged = 0;
  state.uploadedFiles.forEach((file, i) => {
    const tile = document.createElement('div');
    tile.className = 'wz-photo';
    let url = previewUrls.get(file);
    if(!url){ url = URL.createObjectURL(file); previewUrls.set(file, url); }
    const img = document.createElement('img');
    img.src = url;
    img.alt = 'Uploaded space photo';
    tile.appendChild(img);
    const warn = qualityLabel(photoQuality.get(file));
    if(warn){
      flagged++;
      const flag = document.createElement('span');
      flag.className = 'wp-flag';
      flag.textContent = warn;
      tile.appendChild(flag);
    }
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'wp-x';
    rm.setAttribute('aria-label', 'Remove photo');
    rm.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
    rm.onclick = () => {
      const u = previewUrls.get(file);
      if(u){ try{ URL.revokeObjectURL(u); }catch(_){} previewUrls.delete(file); }
      state.uploadedFiles.splice(i, 1);
      renderPhotoTiles();
      if(backendConfigured()) readPhotos();
    };
    tile.appendChild(rm);
    grid.appendChild(tile);
  });
  if(state.uploadedFiles.length < MAX_PHOTOS){
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'wz-photo-add';
    add.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>
      <span>Add photos</span>`;
    add.onclick = () => document.getElementById('photo-input').click();
    grid.appendChild(add);
    if(hasTouchCamera()){
      const shoot = document.createElement('button');
      shoot.type = 'button';
      shoot.className = 'wz-photo-add wz-photo-camera';
      shoot.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>
      <span>Take a photo</span>`;
      shoot.onclick = () => document.getElementById('camera-input').click();
      grid.appendChild(shoot);
    }
  }
  renderScanSummary();
  renderQuickPlan();
  // Advisory line: a retake usually gives a better plan, but nothing is blocked.
  const note = document.getElementById('photo-quality-note');
  if(note){
    note.classList.toggle('hide', !flagged);
    if(flagged) note.textContent = flagged === 1
      ? 'One photo looks dark or blurry. Retaking it in better light usually gives a sharper plan, but you can continue.'
      : flagged + ' photos look dark or blurry. Retaking them in better light usually gives a sharper plan, but you can continue.';
  }
}

export function handleFiles(fileList){
  const offered = [...fileList];
  /* A file the browser types as image/* is one we can decode. An iPhone HEIC
     very often arrives with an empty type, and HEIC is the iPhone camera's
     default — so this filter quietly ate the most common upload there is. It
     still has to filter, but it must never do it in silence. */
  const newFiles = offered.filter(f => f.type.startsWith('image/'));
  const rejected = offered.length - newFiles.length;
  if(!newFiles.length){
    if(rejected){
      const heic = offered.some(f => /\.(heic|heif)$/i.test(f.name || ''));
      toast(heic
        ? 'Those look like iPhone HEIC photos, which we can’t read yet. In Settings › Camera › Formats choose “Most Compatible”, or share them as JPG.'
        : 'We could only accept image files (JPG, PNG or WebP). Nothing was added.');
    }
    return;
  }
  if(rejected) toast('Added ' + newFiles.length + '. Skipped ' + rejected + ' file' + (rejected>1?'s':'') + ' we can’t read. JPG, PNG or WebP work best.');
  const room = MAX_PHOTOS - state.uploadedFiles.length;
  if(room <= 0){ toast(MAX_PHOTOS + ' photos is plenty. Remove one to add another.'); return; }
  if(newFiles.length > room) toast('Using the first ' + room + '. ' + MAX_PHOTOS + ' photos is plenty.');
  const added = newFiles.slice(0, room);
  const first = !state.uploadedFiles.length;
  state.uploadedFiles = state.uploadedFiles.concat(added);
  state.capture = 'photos';
  renderPhotoTiles();
  // Assess each new photo off the main thread; re-render as verdicts land so a
  // "Too dark"/"Blurry" badge appears without holding up the preview.
  added.forEach(file => {
    assessImageFile(file).then(a => {
      if(a){ photoQuality.set(file, a); if(state.uploadedFiles.includes(file)) renderPhotoTiles(); }
    });
  });
  if(backendConfigured()) readPhotos();
  else runLocalDetection();
  /* On a phone the tiles fill the screen and the quick plan starts under the
     Continue bar, where nobody would learn it is there. Once, for the first
     photos: later ones leave the page where the reader put it. */
  if(first) document.getElementById('quick-plan')?.scrollIntoView({ block: 'nearest' });
}

/* The read runs in the background; the quick plan's button follows it. */
function readPhotos(){
  runPhotoScan().then(renderQuickPlan);
  renderQuickPlan();
}

/* ---------- the quick plan ----------
   With a photo in, the plan can be built from this step: one safety question,
   then the same analysis Review starts. Continue still walks the rest. */
function renderQuickPlan(){
  const panel = document.getElementById('quick-plan');
  const wrap = document.getElementById('quick-plan-chips');
  const build = /** @type {HTMLButtonElement|null} */ (document.getElementById('quick-plan-build'));
  if(!panel || !wrap || !build) return;
  panel.classList.toggle('hide', !state.uploadedFiles.length);
  const on = safetySelection();
  // Updated in place, so a tap keeps keyboard focus on the chip it was on.
  if(!wrap.children.length){
    SAFETY_OPTIONS.forEach(option => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.textContent = option;
      chip.onclick = () => { toggleSafety(option); renderQuickPlan(); };
      wrap.appendChild(chip);
    });
  }
  SAFETY_OPTIONS.forEach((option, i) => {
    wrap.children[i].className = 'chip' + (on.includes(option) ? ' sel' : '');
    wrap.children[i].setAttribute('aria-pressed', String(on.includes(option)));
  });
  if(on.length) setQuickPlanNote('');
  const reading = readingPhotos();
  build.disabled = reading;
  build.textContent = reading ? 'Reading your photos…' : 'Build my plan now';
  build.onclick = () => {
    if(!safetySelection().length){
      setQuickPlanNote('Pick an answer first, so we know what to keep out of reach.');
      /** @type {HTMLElement} */ (wrap.children[0]).focus();
      return;
    }
    startQuickPlan();
  };
}
function setQuickPlanNote(text){
  const note = document.getElementById('quick-plan-note');
  if(note) note.textContent = text;
}

/* Design-spec detection affordance for the no-backend path: a short look,
   then "Here's what we spotted" chips that pre-fill the contents step.
   User edits stay authoritative — a touched category list is never refilled. */
let detectTimer = null;
function runLocalDetection(){
  const spin = document.getElementById('photo-analyzing');
  const found = document.getElementById('photo-detected');
  if(spin) spin.classList.remove('hide');
  if(found) found.classList.add('hide');
  clearTimeout(detectTimer);
  detectTimer = setTimeout(() => {
    const cfg = SPACE_CFG[state.space] || SPACE_CFG.pantry;
    state.detected = cfg.detect.slice();
    if(!state.catsTouched){
      cfg.detectCats.forEach(c => { if(!state.cats.includes(c)) state.cats.push(c); });
    }
    if(spin) spin.classList.add('hide');
    if(found){
      found.classList.remove('hide');
      document.getElementById('photo-detected-chips').innerHTML =
        state.detected.map(d => `<span class="wz-detected-chip">${escapeHtml(d)}</span>`).join('');
    }
  }, 1600);
}
