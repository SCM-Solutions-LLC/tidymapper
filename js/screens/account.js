import { backendConfigured } from '../config.js';
import { initAuth, onSession, sendCode, verifyCode, getUser } from '../auth.js';
import { toast, trapTab } from '../ui.js';
import { saveAfterSignIn } from '../db.js';

/* Appbar account state + the email-code sign-in modal. */

let pendingIntent=null;           // e.g. 'save' — replayed after a successful sign-in
let intentHandlers={};
let authTrigger=null;
// A code belongs to one submitted address. Closing the dialog or changing
// address starts over, so a delayed response cannot advance the next dialog.
let attempt=null;

export function registerAuthIntent(name, fn){ intentHandlers[name]=fn; }

export async function setupAccount(){
  if(!backendConfigured()) return;    // no backend: keep both buttons hidden
  await initAuth();
  onSession(session=>{
    document.getElementById('acct-signin').classList.toggle('hide', !!session);
    document.getElementById('acct-btn').classList.toggle('hide', !session);
    if(session && pendingIntent){
      const run=intentHandlers[pendingIntent]; pendingIntent=null;
      if(run) run();
    }else if(session){
      saveAfterSignIn();
    }
  });
}

function handleModalKey(e){
  if(e.key==='Escape'){ closeAuth(); return; }
  /* The inputs sit in no <form>, so Enter (and a phone keyboard's Go) did
     nothing. Clicking the step's button keeps its disabled-while-sending guard. */
  if(e.key==='Enter'){
    const btn={ 'auth-email':'auth-send-btn', 'auth-code':'auth-verify-btn' }[/** @type {HTMLElement} */ (e.target).id];
    if(btn){ e.preventDefault(); document.getElementById(btn).click(); }
    return;
  }
  trapTab(e, document.querySelector('#auth-modal .modal'));
}

/* What the box was opened for. It said "Save your spaces" to someone who had
   pressed Share, with nothing about why sharing needs a sign-in. */
const AUTH_COPY={
  share:['Sign in to share this plan','The link opens the plan saved in your account, so it needs one. Enter your email and we’ll send you a one-time code.'],
  reminder:['Sign in to get reminders','Reminders go to your email. Enter it and we’ll send you a one-time code first.'],
};
const AUTH_DEFAULT=['Save your spaces','Enter your email and we’ll send you a one-time code. Nothing to remember.'];

export function openAuth(intent){
  pendingIntent=intent||null;
  authTrigger=document.activeElement;
  document.getElementById('auth-modal').classList.remove('hide');
  document.body.style.overflow='hidden';
  document.addEventListener('keydown', handleModalKey);
  changeAuthEmail();
}

function setBusy(busy){
  attempt.busy=busy;
  const input=document.getElementById(attempt.email?'auth-code':'auth-email');
  // Keep a focusable field in the dialog while its buttons are disabled.
  if(busy) input.focus();
  document.getElementById('auth-email').readOnly=busy;
  document.getElementById('auth-code').readOnly=busy;
  document.querySelectorAll('#auth-step-email button, #auth-step-code button')
    .forEach(button=>{ button.disabled=busy; });
}

export function changeAuthEmail(){
  attempt={email:'', busy:false};
  setBusy(false);
  const [title,sub]=AUTH_COPY[pendingIntent]||AUTH_DEFAULT;
  document.getElementById('auth-title').textContent=title;
  document.getElementById('auth-instructions').textContent=sub;
  document.getElementById('auth-step-email').classList.remove('hide');
  document.getElementById('auth-step-code').classList.add('hide');
  document.getElementById('auth-msg').textContent='';
  /* The code belongs to the last sign-in. Left in the box, it came back after
     signing out, under a new address it was never sent to. */
  /** @type {HTMLInputElement} */ (document.getElementById('auth-code')).value='';
  document.getElementById('auth-email').focus();
}

function hideAuthModal(){
  attempt=null;
  document.getElementById('auth-modal').classList.add('hide');
  document.body.style.overflow='';
  document.removeEventListener('keydown', handleModalKey);
  const triggerVisible=authTrigger && authTrigger.isConnected &&
    !authTrigger.classList?.contains('hide') && authTrigger.getClientRects().length;
  if(triggerVisible && typeof authTrigger.focus==='function'){
    authTrigger.focus();
    authTrigger=null;
    return;
  }
  authTrigger=null;
  const accountButton=document.getElementById('acct-btn');
  if(accountButton && !accountButton.classList.contains('hide')){
    accountButton.focus();
    return;
  }
  const heading=document.querySelector('.screen.active h1, .screen.active h2');
  if(heading){ heading.tabIndex=-1; heading.focus(); }
}

export function closeAuth(){
  pendingIntent=null;
  hideAuthModal();
}

export async function sendAuthCode(){
  if(!attempt || attempt.busy) return;
  const current=attempt;
  const email=current.email || document.getElementById('auth-email').value.trim();
  const msg=document.getElementById('auth-msg');
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){ msg.textContent='Enter a valid email address.'; return; }
  setBusy(true);
  msg.textContent='Sending…';
  try{
    await sendCode(email);
  }catch(e){
    if(current===attempt) msg.textContent=e.message;
    return;
  }finally{
    if(current===attempt) setBusy(false);
  }
  if(current!==attempt) return;
  current.email=email;
  document.getElementById('auth-step-email').classList.add('hide');
  document.getElementById('auth-step-code').classList.remove('hide');
  document.getElementById('auth-instructions').textContent='Enter the code we sent to '+email+'.';
  msg.textContent='The code can take a minute to arrive.';
  const code=document.getElementById('auth-code');
  code.value='';
  code.focus();
}

export async function verifyAuthCode(){
  if(!attempt?.email || attempt.busy) return;
  const current=attempt;
  const email=current.email;
  const code=document.getElementById('auth-code').value.trim();
  const msg=document.getElementById('auth-msg');
  if(code.length<6||code.length>8){ msg.textContent='Enter the code from your email.'; return; }
  setBusy(true);
  msg.textContent='Checking…';
  try{
    await verifyCode(email, code);
    if(current!==attempt) return;
    hideAuthModal();
    toast('Signed in as '+(getUser()?getUser().email:email));
  }catch(e){
    if(current===attempt) msg.textContent=e.message;
  }finally{
    if(current===attempt) setBusy(false);
  }
}
