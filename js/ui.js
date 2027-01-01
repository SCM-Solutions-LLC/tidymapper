export function toast(msg){
  // The pending timer rides on the element so a second toast replaces the
  // first without module-level bookkeeping.
  const t = /** @type {HTMLElement & {_t?: number}} */ (document.getElementById('toast'));
  const hide=()=>{ clearTimeout(t._t); t.classList.remove('show'); };
  t.textContent=msg; t.classList.add('show');
  clearTimeout(t._t); t._t=setTimeout(hide,toastTime(msg));
  // A press anywhere on it puts it away; the × says so, and takes a key.
  t.onclick=hide;
  if(t.append){
    const x=document.createElement('button');
    x.type='button'; x.className='toast-x'; x.setAttribute('aria-label','Dismiss');
    t.append(x);
  }
}
/* How long a message stays. They went after 2.2 seconds, and the first person
   to try the site never finished reading one. Five at the least, and longer
   for a longer one: about three words a second, and time to notice it. */
export const toastTime=msg=>Math.min(12000,Math.max(5000,2000+String(msg).split(/\s+/).length*330));

/* ---------- the site menu ----------
   The hamburger menu is an overlay on the site pages, and on a phone it sits
   over the page the way a dialog does, so while it is open it behaves like
   one: Escape closes it, a tap anywhere outside it closes it, the page behind
   it neither scrolls nor takes the focus (it is inert), and Tab cycles through
   the running head instead of leaving for the page underneath. Opening and
   closing are the only two entry points, so the class on body, the toggle's
   aria-expanded, the scroll lock, the listeners and the inert page are always
   set together. The toggle used to flip the class inline, and every caller
   that closed the menu knew about a different subset of the halves. */
const NAV_OPEN='nav-open';
/** @type {(el: Element|null) => el is HTMLElement} */
const isElement=(el)=>el instanceof HTMLElement;
/** @type {(el: Element) => el is HTMLElement} */
const isVisible=(el)=>isElement(el) && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
// What the menu covers: everything on the page but the running head it hangs from.
const behindNav=()=>[document.querySelector('main'), document.querySelector('.site-footer')].filter(isElement);

function onNavKey(e){
  if(e.key==='Escape'){ closeSiteNav(); return; }
  if(e.key!=='Tab') return;
  const bar=document.querySelector('.appbar');
  if(!bar) return;
  const focusable=[...bar.querySelectorAll('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(isVisible);
  if(!focusable.length) return;
  const first=focusable[0], last=focusable[focusable.length-1];
  const inside=bar.contains(document.activeElement);
  if(e.shiftKey && (!inside || document.activeElement===first)){ e.preventDefault(); last.focus(); }
  else if(!e.shiftKey && (!inside || document.activeElement===last)){ e.preventDefault(); first.focus(); }
}
/* Capture phase, so a tap on "Sign in" or the CTA closes the menu and then
   still does its own job; a tap on the menu or its toggle is theirs to handle. */
function onNavPointer(e){
  const target=e.target instanceof Element ? e.target : null;
  if(target && (target.closest('.site-nav') || target.closest('#nav-toggle'))) return;
  closeSiteNav();
}

export function openSiteNav(){
  if(document.body.classList.contains(NAV_OPEN)) return;
  document.body.classList.add(NAV_OPEN);
  const toggle=document.getElementById('nav-toggle');
  if(toggle) toggle.setAttribute('aria-expanded','true');
  document.body.style.overflow='hidden';
  behindNav().forEach(el=>{ el.inert=true; });
  document.addEventListener('keydown', onNavKey);
  document.addEventListener('click', onNavPointer, true);
  const firstItem=document.querySelector('.site-nav a, .site-nav button');
  if(firstItem instanceof HTMLElement) firstItem.focus();
}

export function closeSiteNav(){
  const wasOpen=document.body.classList.contains(NAV_OPEN);
  document.body.classList.remove(NAV_OPEN);
  const toggle=document.getElementById('nav-toggle');
  if(toggle) toggle.setAttribute('aria-expanded','false');
  if(!wasOpen) return;
  document.body.style.overflow='';
  behindNav().forEach(el=>{ el.inert=false; });
  document.removeEventListener('keydown', onNavKey);
  document.removeEventListener('click', onNavPointer, true);
  // Focus that was in the menu goes back to the button that opened it; focus
  // that was elsewhere (a tap on "Sign in") is that control's business.
  const nav=document.querySelector('.site-nav');
  if(toggle && nav && nav.contains(document.activeElement)) toggle.focus();
}

export function toggleSiteNav(){
  if(document.body.classList.contains(NAV_OPEN)) closeSiteNav();
  else openSiteNav();
}

export function escapeHtml(s){ return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

/* The CSS honours prefers-reduced-motion carefully, but scrolling is driven
   from JS and was bypassing it — a smooth scroll is exactly the kind of motion
   the preference exists to stop. These two wrappers are the only way the app
   should scroll. */
export function prefersReducedMotion(){
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
/* A screen change lands at the top at once. This was a smooth scroll, and a
   smooth scroll only moves while the tab is being painted: in a window that
   is covered, or a tab driven by a tool, it stops part-way and the next
   screen opens with its heading under the appbar (seen at 53 and at 81
   pixels, 2026-10-10). The screen has already been swapped by the time this
   runs, so there is nothing to animate between. */
export function scrollToTop(){
  window.scrollTo(0, 0);
}
export function scrollIntoViewSafely(el, opts={}){
  if(!el) return;
  el.scrollIntoView({ block:'start', ...opts, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

// The sticky progress bar offsets itself by the real appbar height (--appbar-h),
// which varies with font metrics and viewport width.
export function setAppbarHeightVar(){
  const bar = /** @type {HTMLElement} */ (document.querySelector('.appbar'));
  if(bar) document.documentElement.style.setProperty('--appbar-h', bar.offsetHeight+'px');
}


// Keeps Tab inside an open modal. Called from the modal's keydown handler.
export function trapTab(e, modal){
  if(e.key!=='Tab') return;
  if(!modal) return;
  /* Visible, not merely present. The sign-in modal carries both of its steps in the
     DOM at once and hides one with `.hide` (display:none), which
     querySelectorAll does not consider — so the trap's `last` was routinely a
     control on the step that is not on screen. Tabbing off the last VISIBLE
     control then matched nothing and let focus escape to the page behind the
     modal, and shift-tabbing off the first sent it to an element nobody can
     see. A trap anchored to elements the user cannot reach is not a trap.

     (`input:not([type=hidden])` was already here and is not the issue: it
     covers the input TYPE, not CSS visibility.) */
  const isVisible=el=>!!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const focusable=[...modal.querySelectorAll('a[href],input:not([type=hidden]),select,textarea,button:not([disabled]),[tabindex]:not([tabindex="-1"])')]
    .filter(isVisible);
  if(!focusable.length) return;
  const first=focusable[0], last=focusable[focusable.length-1];
  if(e.shiftKey && document.activeElement===first){ e.preventDefault(); last.focus(); }
  else if(!e.shiftKey && document.activeElement===last){ e.preventDefault(); first.focus(); }
}
