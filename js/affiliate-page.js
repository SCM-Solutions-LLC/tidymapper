/* Fills the affiliate disclosure page from the same switch the rest of the
   site reads (js/affiliates.js), so turning a program on needs no copy edit
   here. With every program off, the static text already says so. */
import { AFFILIATES, affiliateLive, affiliateDisclosure } from './affiliates.js';

const disclosure = affiliateDisclosure();
if(disclosure){
  const live = Object.keys(AFFILIATES).filter(affiliateLive);
  const status = document.getElementById('aff-status');
  const line = document.getElementById('aff-disclosure');
  if(status) status.textContent = `TidyMapper is part of the affiliate ${live.length === 1 ? 'program' : 'programs'} of ${new Intl.ListFormat('en', { type: 'conjunction' }).format(live)}. When you buy through one of their links, we may earn a commission.`;
  if(line){ line.textContent = disclosure; line.hidden = false; }
}
