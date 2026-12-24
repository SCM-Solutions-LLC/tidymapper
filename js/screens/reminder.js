import { state } from '../state.js';
import { toast, trapTab } from '../ui.js';
import { track } from '../telemetry.js';
import { downloadText, planFileName } from '../planExport.js';
import { getSession, getUser } from '../auth.js';
import { planIsSample } from '../planProvenance.js';
import { fetchReminder, saveReminder, removeReminder } from '../db.js';
import { optionList } from './feedback.js';
import { openAuth, registerAuthIntent } from './account.js';
import { RHYTHMS, DAYS, rhythmText } from '../../supabase/functions/_shared/reminder.js';
import { suggestedEvery, whenText, googleUrl, icsText, localZone } from '../reminder.js';

/* ---------- Tidy-up reminder dialog ----------
   Three choices (how often, day, time), then where the reminder should come
   from: the reader's own calendar, or an email for a plan saved to an
   account. The wording and dates are js/reminder.js and _shared/reminder.js. */

const byId=(id)=>document.getElementById(id);
const field=(id)=>/** @type {HTMLInputElement} */ (byId(id));

let every='weekly';
let trigger=null;
let busy=false;

const choice=()=>({ every, day:Number(field('rem-day').value), time:field('rem-time').value||'10:00' });
const isOpen=()=>!byId('reminder-modal').classList.contains('hide');

function drawRhythm(){
  const label=(id)=>RHYTHMS.find(r=>r.id===id).label;
  optionList(byId('rem-every'), RHYTHMS.map(r=>r.label), 'chip',
    t=>{ every=RHYTHMS.find(r=>r.label===t).id; refresh(); }, label(every));
}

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

function show(){
  drawRhythm();
  refresh();
  byId('rem-email-msg').textContent='';
  showEmail(null);
  // The sample is nobody's space, so there is no plan to write to them about.
  // A plan saved to an account is theirs, however few questions it answered.
  const sample=planIsSample() && !state.activeSpaceId;
  byId('rem-email-btn').classList.toggle('hide', sample);
  if(sample) byId('rem-email-msg').textContent='This is the sample plan. Make your own plan to get reminders by email.';
  byId('reminder-modal').classList.remove('hide');
  document.body.style.overflow='hidden';
  document.addEventListener('keydown', onKey);
  byId('rem-title').focus();
}

export async function openReminder(){
  if(!state.ai){ toast('Build a plan first.'); return; }
  if(isOpen()) return;
  // After the sign-in dialog has closed and handed focus back.
  registerAuthIntent('reminder', ()=>setTimeout(()=>{ show(); emailReminder(); }, 0));
  trigger=document.activeElement;
  every=suggestedEvery();
  const day=field('rem-day');
  if(!day.options?.length) day.innerHTML=DAYS.map((d,i)=>`<option value="${i}">${d}</option>`).join('');
  day.onchange=refresh;
  field('rem-time').oninput=refresh;
  byId('rem-google').onclick=()=>added('google');
  show();
  // Someone who already gets the emails sees their own schedule, not ours.
  const spaceId=state.activeSpaceId;
  const saved=await fetchReminder(spaceId);
  if(!saved || !isOpen() || state.activeSpaceId!==spaceId) return;
  every=saved.every;
  day.value=String(saved.day);
  field('rem-time').value=saved.time;
  drawRhythm();
  refresh();
  showEmail(saved);
}

export function closeReminder(){
  byId('reminder-modal').classList.add('hide');
  document.body.style.overflow='';
  document.removeEventListener('keydown', onKey);
  if(trigger && trigger.isConnected && trigger.getClientRects().length) trigger.focus();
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

/* ---------- email ---------- */

function showEmail(saved){
  byId('rem-email-btn').textContent=saved?'Update email reminder':'Email me instead';
  byId('rem-email-off').classList.toggle('hide', !saved);
  if(saved) byId('rem-email-msg').textContent=`Emails are on, ${rhythmText(saved)}.`;
}

async function whileBusy(doing, fn){
  if(busy) return;
  busy=true;   // not `disabled`, which would drop focus out of the dialog
  byId('rem-email-msg').textContent=doing;
  try{ await fn(); }
  catch(e){ byId('rem-email-msg').textContent=e.message; }
  finally{ busy=false; }
}

export async function emailReminder(){
  if(!getSession()){ closeReminder(); openAuth('reminder'); return; }
  const want=choice();
  await whileBusy('Setting it up…', async ()=>{
    await saveReminder({ ...want, tz:localZone()||'UTC' });
    added('email');
    showEmail(want);
    byId('rem-email-msg').textContent=`Done. We will email ${getUser().email}, ${rhythmText(want)}. Every email has a link to stop them.`;
  });
}

export async function stopReminder(){
  await whileBusy('Turning it off…', async ()=>{
    await removeReminder(state.activeSpaceId);
    showEmail(null);
    byId('rem-email-msg').textContent='Emails are off for this plan.';
    byId('rem-email-btn').focus();
  });
}
