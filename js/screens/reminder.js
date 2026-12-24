import { state } from '../state.js';
import { toast, trapTab } from '../ui.js';
import { track } from '../telemetry.js';
import { downloadText, planFileName } from '../planExport.js';
import { optionList } from './feedback.js';
import { EVERY, DAYS, defaultEvery, whenText, googleUrl, icsText } from '../reminder.js';

/* ---------- Tidy-up reminder dialog ----------
   Three choices (how often, day, time), then the reader's own calendar. The
   builders are js/reminder.js. */

const byId=(id)=>document.getElementById(id);
const field=(id)=>/** @type {HTMLInputElement} */ (byId(id));

let every=EVERY[0];
let trigger=null;

const choice=()=>({ every, day:Number(field('rem-day').value), time:field('rem-time').value||'10:00' });

// Google is a real link rather than window.open, so no popup blocker applies;
// it has to be current before it is pressed.
function refresh(){
  byId('rem-when').textContent=whenText(choice());
  /** @type {HTMLAnchorElement} */ (byId('rem-google')).href=googleUrl(choice());
}

function onKey(e){
  if(e.key==='Escape'){ closeReminder(); return; }
  trapTab(e, document.querySelector('#reminder-modal .modal'));
}

export function openReminder(){
  if(!state.ai){ toast('Build a plan first.'); return; }
  const modal=byId('reminder-modal');
  if(!modal.classList.contains('hide')) return;
  trigger=document.activeElement;
  every=defaultEvery();
  optionList(byId('rem-every'), EVERY, 'chip', t=>{ every=t; refresh(); }, every);
  const day=field('rem-day');
  if(!day.options?.length) day.innerHTML=DAYS.map((d,i)=>`<option value="${i}">${d}</option>`).join('');
  day.onchange=refresh;
  field('rem-time').oninput=refresh;
  byId('rem-google').onclick=()=>added('google');
  refresh();
  modal.classList.remove('hide');
  document.body.style.overflow='hidden';
  document.addEventListener('keydown', onKey);
  byId('rem-title').focus();
}

export function closeReminder(){
  byId('reminder-modal').classList.add('hide');
  document.body.style.overflow='';
  document.removeEventListener('keydown', onKey);
  if(trigger && trigger.isConnected && trigger.getClientRects().length) trigger.focus();
  trigger=null;
}

// Handed over, not confirmed: the calendar app never reports back.
function added(via){
  track('reminder_created', { via, every, space:state.space||null });
}

export function downloadReminder(){
  downloadText(planFileName('reminder','ics'), icsText(choice()), 'text/calendar;charset=utf-8');
  added('file');
  closeReminder();
  toast('Calendar file downloaded. Open it to add the reminder.');
}
