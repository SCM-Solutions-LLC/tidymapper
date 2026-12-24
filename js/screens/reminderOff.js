import { stopReminderEmails } from '../api.js';
import { trapTab } from '../ui.js';

/* "Stop these emails" in a reminder lands here (?reminder-off=<token>), signed
   in or not. It asks before acting because mail scanners open every link in a
   message, and a link that acted would unsubscribe people who never clicked.
   Loaded only for that link, so it builds its own dialog. */
export function openReminderOff(token){
  const wrap=document.createElement('div');
  wrap.className='modal-backdrop';
  wrap.id='remoff-modal';
  wrap.innerHTML=`<div class="modal rem-modal" role="dialog" aria-modal="true" aria-labelledby="remoff-title">
    <h2 class="auth-title" id="remoff-title" tabindex="-1">Stop these reminder emails?</h2>
    <p class="small muted sitefb-sub" id="remoff-msg" role="status" aria-live="polite">Your plan stays saved. You can turn reminders on again from it.</p>
    <button class="btn btn-primary btn-block" type="button" id="remoff-yes">Stop the emails</button>
    <button class="btn btn-ghost btn-block" type="button" id="remoff-close">Keep them</button>
  </div>`;
  document.body.appendChild(wrap);
  document.body.style.overflow='hidden';
  const el=(id)=>/** @type {HTMLButtonElement} */ (document.getElementById(id));
  const onKey=(e)=>{ if(e.key==='Escape') close(); else trapTab(e, wrap.querySelector('.modal')); };
  const close=()=>{ wrap.remove(); document.body.style.overflow=''; document.removeEventListener('keydown', onKey); };
  document.addEventListener('keydown', onKey);
  el('remoff-close').onclick=close;
  el('remoff-yes').onclick=async ()=>{
    el('remoff-yes').disabled=true;
    try{
      await stopReminderEmails(token);
    }catch(_){
      el('remoff-msg').textContent='That did not work. Check your connection and try again.';
      el('remoff-yes').disabled=false;
      return;
    }
    el('remoff-title').textContent='The emails are off.';
    el('remoff-msg').textContent='You will not get this reminder again.';
    el('remoff-yes').remove();
    el('remoff-close').textContent='Close';
    el('remoff-title').focus();
  };
  el('remoff-title').focus();
}
