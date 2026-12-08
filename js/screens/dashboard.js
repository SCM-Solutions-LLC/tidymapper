import { getUser, signOut } from '../auth.js';
import { listSpaces, coverUrl, openSavedSpace, deleteSpace } from '../db.js';
import { state, startPlanInstance, clearGuestDraft } from '../state.js';
import { escapeHtml, toast } from '../ui.js';
import { go, restart } from '../router.js';
import { areaFor, roomFor, art } from '../wizard-data.js';
import { loadResults } from '../planScreens.js';

// The card chip names the area the same way the wizard did. areaFor() is the
// single source of truth, so adding an area never leaves a card reading "Space".
function typeName(spaceType){
  return spaceType ? areaFor(spaceType).label : 'Space';
}

export async function buildDashboard(){
  const user=getUser();
  if(!user){ go('landing'); return; }
  document.getElementById('dash-email').textContent=user.email||'';
  const grid=document.getElementById('dash-grid');
  // Cards in the shape they will arrive in, rather than one line of text that
  // the whole grid then displaces.
  grid.setAttribute('aria-busy','true');
  grid.innerHTML=`<div class="dash-card sk-card" aria-hidden="true">
      <span class="skeleton sk-cover"></span>
      <span class="skeleton skeleton-text long"></span>
      <span class="skeleton skeleton-text short"></span>
    </div>`.repeat(3)
    + '<div class="dash-empty" style="grid-column:1/-1">Loading your spaces…</div>';
  let spaces=[];
  try{ spaces=await listSpaces(); }
  catch(e){
    grid.removeAttribute('aria-busy');
    grid.innerHTML=`<div class="dash-empty">${escapeHtml(e.message)}</div>`; return;
  }
  grid.removeAttribute('aria-busy');
  document.getElementById('dash-count').textContent=spaces.length===1?'1 space':spaces.length+' spaces';

  grid.innerHTML='';
  spaces.forEach(sp=>{
    const done=(sp.progress&&sp.progress.stepsDone||[]).filter(Boolean).length;
    const total=(sp.progress&&sp.progress.stepsDone||[]).length;
    const pct=total?Math.round(done/total*100):0;
    const when=new Date(sp.updated_at).toLocaleDateString('en-US',{month:'short',day:'numeric'});
    const card=document.createElement('div'); card.className='dash-card';
    /* Coloured by room and drawn like the landing's gallery, so a plan with
       no saved photo still shows what it is. A photo, when there is one,
       covers the drawing. */
    const area=sp.space_type?areaFor(sp.space_type):null;
    card.dataset.room=sp.space_type?roomFor(sp.space_type).id:'kitchen';
    card.innerHTML=`
      <div class="dash-cover"><div class="dash-art card-visual" aria-hidden="true">${area?art(area.artKey):''}</div><span class="dc-type">${escapeHtml(typeName(sp.space_type))}</span></div>
      <div class="dash-body">
        <h2>${escapeHtml(sp.name)}</h2>
        <div class="dash-meta"><span>Updated ${escapeHtml(when)}</span>${total?`<span>${done}/${total} steps</span>`:''}</div>
        <div class="dash-prog"><i style="width:${pct}%"></i></div>
        <div class="dash-acts">
          <button class="btn btn-primary btn-sm" data-open>Open plan</button>
          <button class="del" data-del title="Delete this space">Delete</button>
        </div>
      </div>`;
    card.querySelector('[data-open]').onclick=async ()=>{
      /* The switch is claimed here, at the click, not when the row arrives.
         Opening a plan used to be "fetch, then apply to whatever is current",
         so two cards tapped in quick succession left the user on whichever
         row the network returned last — the contents of one plan, possibly
         the name and progress of the other, and a report they did not ask
         for. Claiming at the click makes the last tap the owner; every
         earlier load sees a moved id and applies nothing. */
      const instance=startPlanInstance();
      try{
        toast('Opening '+sp.name+'…');
        /* The report first (js/planScreens.js; usually here already, fetched
           when the dashboard opened), so nothing can land between the row
           being applied and the report being built from it. */
        const results=await loadResults();
        const data=await openSavedSpace(sp.id, instance);
        if(!data) return;   // another card was opened while this one loaded
        results.buildResults();
        results.applySavedProgress((data.progress&&data.progress.stepsDone)||[]);
        go('results');
      }catch(e){ toast(e.message); }
    };
    card.querySelector('[data-del]').onclick=async ()=>{
      if(!confirm('Delete "'+sp.name+'" and its plan? This cannot be undone.')) return;
      try{ await deleteSpace(sp.id); }
      catch(e){ toast('Could not delete. Please try again.'); return; }
      /* The open plan's row is gone. Left pointing at it, every Save from Back
         on the report UPDATEd nothing and said "Saving failed"; without the id
         a Save makes a new row. */
      if(state.activeSpaceId===sp.id) state.activeSpaceId=null;
      buildDashboard();
    };
    grid.appendChild(card);
    coverUrl(sp.id).then(url=>{
      if(url){ const img=document.createElement('img'); img.src=url; img.alt=''; card.querySelector('.dash-cover').appendChild(img); }
    });
  });

  const add=document.createElement('button');
  add.className='dash-new'; add.textContent='+ Organize a new space';
  add.onclick=()=>restart();
  grid.appendChild(add);

  if(!spaces.length){
    const empty=document.createElement('div'); empty.className='dash-empty';
    empty.textContent='No spaces yet. Plan one and it lands here automatically.';
    grid.prepend(empty);
  }
}

/* Signing out clears the plan, the answers and the guest draft, the way Start
   over does. It used to go straight to the landing page with all of it still
   in memory, and with no session that navigation wrote it to the guest draft:
   the next person on the device was welcomed back to the account's plan, its
   household notes included, and Back reached the report. */
export async function dashSignOut(){
  await signOut();
  restart({ ask:false });
  // restart's own navigation writes a draft of the defaults; leave none at all.
  clearGuestDraft();
  toast('Signed out');
}
