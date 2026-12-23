import { FB_TOPICS } from '../data.js';
import { submitSiteFeedback } from '../db.js';
import { submitFormErrorMessage } from '../api.js';
import { trapTab } from '../ui.js';
import { optionList } from './feedback.js';

/* ---------- Site feedback ----------

   A note from any visitor, on any screen. The questions in feedback.js are
   about a finished plan and need one; someone stuck halfway through the
   planner, or who never started, had only an email address in the footer.

   Text and email stay in the boxes when the dialog is closed or a send fails.
   They are cleared only once the server confirms the note was stored. */

const byId=(id)=>document.getElementById(id);
const field=(id)=>/** @type {HTMLTextAreaElement} */ (byId(id));

let topic='';
let page='';
let trigger=null;
let sending=false;

export function siteFeedbackOpen(){
  const modal=byId('sitefb-modal');
  return !!modal && !modal.classList.contains('hide');
}

function onKey(e){
  if(e.key==='Escape'){ closeSiteFeedback(); return; }
  trapTab(e, document.querySelector('#sitefb-modal .modal'));
}

export function openSiteFeedback(from){
  if(siteFeedbackOpen()) return;
  page=from||document.body.dataset.screen||'';
  trigger=document.activeElement;
  byId('sitefb-form').classList.remove('hide');
  byId('sitefb-done').classList.add('hide');
  byId('sitefb-msg').textContent='';
  optionList(byId('sitefb-topics'), FB_TOPICS, 'chip', t=>{ topic=t; }, topic);
  byId('sitefb-modal').classList.remove('hide');
  document.body.style.overflow='hidden';
  document.addEventListener('keydown', onKey);
  field('sitefb-text').focus();
}

export function closeSiteFeedback(){
  byId('sitefb-modal').classList.add('hide');
  document.body.style.overflow='';
  document.removeEventListener('keydown', onKey);
  if(trigger && trigger.isConnected && trigger.getClientRects().length) trigger.focus();
  trigger=null;
}

export async function sendSiteFeedback(){
  if(sending) return;
  const msg=byId('sitefb-msg');
  const comments=field('sitefb-text').value.trim();
  const email=field('sitefb-email').value.trim();
  if(!comments){
    msg.textContent='Write a few words first.';
    field('sitefb-text').focus();
    return;
  }
  // The server's own rule (submit-form EMAIL_RE), so it is never the stricter one.
  if(email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)){
    msg.textContent='Check the email address, or leave it empty.';
    field('sitefb-email').focus();
    return;
  }
  sending=true;
  const btn=/** @type {HTMLButtonElement} */ (byId('sitefb-send'));
  btn.disabled=true;
  msg.textContent='Sending…';
  try{
    await submitSiteFeedback({ topic:topic||null, comments, email:email||null, page:page||null });
  }catch(e){
    msg.textContent=submitFormErrorMessage(e, 'feedback');
    return;
  }finally{
    sending=false;
    btn.disabled=false;
  }
  field('sitefb-text').value='';
  field('sitefb-email').value='';
  topic='';
  byId('sitefb-form').classList.add('hide');
  byId('sitefb-done').classList.remove('hide');
  // Closed while it was sending: leave focus where the visitor is now.
  if(siteFeedbackOpen()) byId('sitefb-thanks').focus();
}

/* The guides and policy pages do not load the app, so their footers link here
   as index.html?feedback=<page>. The parameter is dropped once used, or a
   reload would open the dialog again. */
export function openFromLink(){
  const url=new URL(location.href);
  const from=url.searchParams.get('feedback');
  if(from===null) return;
  url.searchParams.delete('feedback');
  history.replaceState(history.state,'',url.pathname+url.search+url.hash);
  openSiteFeedback(from);
}
