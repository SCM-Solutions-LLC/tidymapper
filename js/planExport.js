import { state, isMetric } from './state.js';
import { packsFor, packNote, productMaxDims } from './catalog.js';
import { activeMapV2, activeSafetyNotes, activeProductNeeds, shelfSpace } from './plan.js';
import { areaFor, fmtIn } from './wizard-data.js';
import { toast } from './ui.js';
import { placementFor, headingGroups } from './placement.js';
import { resolveLayout } from './layout.js';
import { planFromPhotos } from './planProvenance.js';
import { ranksOfRow, zoneText } from './depthPlan.js';

/* Plain-text renderings of the plan.

   "Download checklist" and "Send shopping list" sat on the save screen next to
   the buttons that work, and both answered "coming soon" — for a plan that was
   already sitting complete in memory. Everything either one needs is on the
   client, so neither ever needed a backend.

   Text rather than PDF on purpose: it prints, it pastes into Notes or a
   message, and it survives being emailed, which is what someone standing in
   the room with their phone actually does with it. */

export function spaceName() {
  if (state.ai && state.ai.spaceType) return state.ai.spaceType;
  return state.space ? areaFor(state.space).label : 'My space';
}

/* state.ai is the NORMALIZED plan: normalizeAi renames steps {task,time,why}
   to {t,m,w} and map rows' level to lv. Reading the raw names here is how
   "Download checklist" once shipped a file with no steps and "undefined:" on
   every zone. Both spellings are accepted because restored guest drafts can
   still carry raw-shaped steps appended by the old Adjust-screen bug. */
const stepTask = (s) => s && (s.t ?? s.task);
const stepTime = (s) => {
  const t = s && (s.m ?? s.time);
  // The placeholder is an en dash now; a plan saved before that carried an em dash.
  return t && t !== '\u2013' && t !== '\u2014' ? t : '';
};
const stepWhy = (s) => s && (s.w ?? s.why);

/* Keeps each step's ORIGINAL index: state.stepDone is indexed by the
   on-screen position, so ticking against the filtered position would shift
   every [x] up by the number of dropped steps. */
function planSteps() {
  const steps = (state.ai && state.ai.steps) || [];
  return steps.map((s, i) => ({ step: s, i })).filter((x) => stepTask(x.step));
}

/* Which wall each zone is on, resolved exactly as the report resolves it, so
   the printed checklist and the screen never disagree about whether this is
   a room with walls or one unit. The archetype matters for a walk-in whose
   rows all came back as "Top shelf": the setup card says it is a room even
   when no row names a wall. */
function planPlacement(map) {
  const ai = state.ai;
  const arrangement = /** @type {any} */ (state.arrangement);
  const archetype = resolveLayout({
    ai,
    setup: state.setup,
    setupTouched: state.setupTouched,
    aiFromPhotos: planFromPhotos(),
    scenarioKey: state.space,
    override: arrangement && arrangement.layoutOverride,
    map,
  }).type;
  return placementFor(map, { layout: ai && ai.layout, archetype });
}

export function checklistText() {
  const name = spaceName();
  const lines = [`${name}: organizing checklist`, ''];

  /* The screen splits the summary into a lede (built from the user's own
     measurements, and true) plus bullets scoped by a heading that says these
     are what a space like this USUALLY looks like. Printed as one paragraph,
     that scoping vanished and the guesses read as findings — the take-away
     copy was less honest than the page it came from. */
  if (state.ai && state.ai.summary) {
    const sentences = String(state.ai.summary).split(/(?<=[.!?])\s+/).filter(Boolean);
    const unobserved = state.ai.observed === false && sentences.length > 1;
    if (unobserved) {
      lines.push(sentences[0], '', 'What a space like this usually looks like:',
        ...sentences.slice(1).map((s) => `- ${s}`), '');
    } else {
      lines.push(state.ai.summary, '');
    }
  }

  const steps = planSteps();
  if (steps.length) {
    lines.push('STEPS', '');
    steps.forEach(({ step, i }, n) => {
      // The tick is the point of a checklist: mark off what is already done
      // on screen so a printed copy starts where the person left off.
      const done = Array.isArray(state.stepDone) && state.stepDone[i] ? 'x' : ' ';
      const time = stepTime(step);
      lines.push(`[${done}] ${n + 1}. ${stepTask(step)}${time ? `  (${time})` : ''}`);
      if (stepWhy(step)) lines.push(`      why: ${stepWhy(step)}`);
    });
    lines.push('');
  }

  const map = activeMapV2();
  // Arranged by hand, front and back are the owner's and not the plan's to say.
  const own = /** @type {any} */ (state.arrangement);
  const arranged = !!(own && own.placements && own.placements.length);
  if (map.length) {
    lines.push('ZONES', '');
    const zoneLines = (row) => {
      lines.push(`- ${row.lv ?? row.level}: ${zoneText(row)}`);
      const ranks = arranged ? null : ranksOfRow(row, shelfSpace());
      if (ranks) {
        const said = (list) => list.map((it) => it.name).join(', ');
        lines.push(`    at the back: ${said(ranks.back)}`, ...(ranks.middle.length ? [`    in the middle: ${said(ranks.middle)}`] : []), `    in front: ${said(ranks.front)}`);
      }
      const unsure = (row.items || []).filter((it) => it.unsure).map((it) => it.name);
      if (unsure.length) lines.push(`    check: ${unsure.join(', ')} (not sure from the photo)`);
      if (row.why) lines.push(`    ${row.why}`);
      if (row.safety && row.safety.why) lines.push(`    safety: ${row.safety.why}`);
    };
    const groups = headingGroups(planPlacement(map));
    if (groups) {
      /* A walk-in's rows printed as one flat list read as a single tall unit,
         the same confusion the report had, and a printed copy cannot be
         tapped to find out. Each wall gets a heading over its rows; the row
         line keeps its full level text ("Left wall: high shelf") so a line
         read on its own still says where it is. Rows nothing could place go
         last under "Other". The rows are gathered by the shelf index the
         placement keys on, so two rows sharing a shelf stay together. */
      const byIndex = new Map();
      map.forEach((row, i) => {
        const idx = Number.isInteger(row.shelfIndex) ? row.shelfIndex : i;
        if (!byIndex.has(idx)) byIndex.set(idx, []);
        byIndex.get(idx).push(row);
      });
      groups.forEach((wall) => {
        lines.push(`${wall.label}:`);
        wall.rows.forEach((idx) => (byIndex.get(idx) || []).forEach(zoneLines));
      });
    } else {
      map.forEach(zoneLines);
    }
    lines.push('');
  }

  const notes = activeSafetyNotes();
  if (notes.length) {
    lines.push('SAFETY NOTES', '');
    notes.forEach((n) => lines.push(`- ${n}`));
    lines.push('');
  }

  return lines.join('\n');
}

export function shoppingListText() {
  const name = spaceName();
  const needs = activeProductNeeds();
  const lines = [`${name}: shopping list`, ''];

  // state.shopping carries the chosen product per need and whether it is still
  // ticked; without it, fall back to describing the need itself.
  const chosen = Array.isArray(state.shopping) ? state.shopping : [];
  const rows = needs.map((need, i) => {
    const sel = chosen[i];
    if (sel && sel.checked === false) return null;
    const qty = Math.max(1, Number(sel && sel.qty) || Number(need.qty) || 1);
    return {
      qty,
      label: (sel && sel.name) || need.type,
      // The product the plan suggested is no longer sold, and reconcileSelection
      // has already made the label the bare type; say why there is no link.
      unavailable: !!(sel && sel.unavailable),
      oversized: sel?.fit==='no-fit',
      price: sel && sel.price_usd,
      pack: (sel && sel.pack) || 1,
      retailer: sel && sel.retailer,
      url: sel && sel.url,
      purpose: need.purpose,
      zone: need.targetZone,
      dims: productMaxDims(need),
    };
  }).filter(Boolean);

  if (!rows.length) {
    lines.push('Nothing to buy. This plan uses what you already own.');
    return lines.join('\n');
  }

  // The reader's units, not the plan's: dims are inches inside, and a metric
  // reader was told what must fit in inches.
  const metric = isMetric();
  let total = 0, unpriced = 0;
  rows.forEach((row) => {
    // A row with no product has no price, not a price of $0.00.
    const price = row.price == null ? NaN : Number(row.price);
    // The count is what to buy: a need for 3 met by a set of 2 is 2 sets.
    const buy = packsFor(row.qty, row.pack);
    if (Number.isFinite(price)) total += price * buy;
    else unpriced += 1;
    lines.push(`${buy} x ${row.label}${Number.isFinite(price) ? `  ($${price.toFixed(2)} each)` : '  (no price yet)'}`);
    if (row.pack > 1) lines.push(`    ${packNote(row)}`);
    if (row.unavailable) lines.push('    no product picked yet: the one we suggested is no longer sold');
    if (row.oversized) lines.push('    Too big for this space. Check the size before buying.');
    if (row.zone) lines.push(`    for: ${row.zone}`);
    if (row.purpose) lines.push(`    ${row.purpose}`);
    if (row.dims && row.dims.w_in) {
      lines.push(`    must fit: ${fmtIn(row.dims.w_in, metric)} wide x ${fmtIn(row.dims.h_in, metric)} high x ${fmtIn(row.dims.d_in, metric)} deep`);
    }
    if (row.url) lines.push(`    ${row.retailer ? `${row.retailer}: ` : ''}${row.url}`);
    lines.push('');
  });

  if (total > 0) lines.push(`Estimated total: $${total.toFixed(2)}${unpriced ? `, not counting ${unpriced} with no price yet` : ''}`);
  return lines.join('\n');
}

// Slugged from the space so two downloads don't collide in the same folder.
export function planFileName(suffix, ext) {
  const slug = spaceName().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'space';
  return `tidymapper-${slug}-${suffix}.${ext}`;
}

export function downloadText(filename, text, type = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking immediately can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* The two actions themselves. They live here rather than on the save screen
   because the report's shopping card offers the same two things, and a second
   copy of them is how "Save shopping list" ended up on the report still
   answering with a toast that claimed a save nothing had performed. */

export function downloadChecklist() {
  if (!state.ai) { toast('Build a plan first.'); return; }
  downloadText(planFileName('checklist', 'txt'), checklistText());
  toast('Checklist downloaded.');
}

export function downloadShoppingList() {
  if (!state.ai) { toast('Build a plan first.'); return; }
  downloadText(planFileName('shopping-list', 'txt'), shoppingListText());
  toast('Shopping list downloaded.');
}

/* "Send" without a mail backend means handing it to the mail client the person
   already uses. mailto has a practical length limit and silently truncates
   past it, so anything long goes to the clipboard instead of arriving cut in
   half — and the clipboard is the fallback again if no mail client answers. */
const MAILTO_LIMIT = 1800;

export async function sendShoppingList() {
  if (!state.ai) { toast('Build a plan first.'); return; }
  const body = shoppingListText();
  const href = `mailto:?subject=${encodeURIComponent('TidyMapper shopping list')}&body=${encodeURIComponent(body)}`;
  if (href.length <= MAILTO_LIMIT) {
    location.href = href;
    toast('Opening your email with the list.');
    return;
  }
  try {
    await navigator.clipboard.writeText(body);
    toast('Shopping list copied. It is too long to email directly, so paste it wherever you like.');
  } catch (_) {
    downloadText(planFileName('shopping-list', 'txt'), body);
    toast('Shopping list downloaded.');
  }
}

/* "Print or save as PDF" is the browser's own print dialog over the report,
   styled for paper by the @media print block in css/report.css. Every
   browser's dialog offers Save as PDF, so the plan becomes a PDF without a
   PDF library in the bundle, and what prints is the report itself (the
   drawing, the shelf map, the steps) rather than a second rendering of it
   that could drift.

   From Save & share the report is not the screen on show, and printing there
   would print the save options, so it goes back to the report first. Lazy
   product photos further down have not loaded yet for a reader who never
   scrolled to them, and Safari prints a lazy image that has not loaded as a
   blank box; they are asked for now and given a moment, not waited on
   forever. */
export async function printPlan() {
  const results = document.getElementById('screen-results');
  // window.go, not an import of router.js: the node tests load this module
  // for its text builders, and the router pulls in the whole app.
  if (results && !results.classList.contains('active')) /** @type {any} */ (window).go('results');
  const lazy = [...document.querySelectorAll('#screen-results img[loading="lazy"]')];
  lazy.forEach((img) => { /** @type {HTMLImageElement} */ (img).loading = 'eager'; });
  const loaded = Promise.all(lazy.map((img) => /** @type {HTMLImageElement} */ (img).decode().catch(() => {})));
  await Promise.race([loaded, new Promise((r) => setTimeout(r, 1500))]);
  window.print();
}
