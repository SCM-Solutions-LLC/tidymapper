/* Scores a benchmark results directory against scripts/bench/truth.json.

     node scripts/bench/score.mjs <results-dir> [judgments.json]

   Recall is automatic: a truth group counts as found when one of the run's
   observed claims matches its pattern. Every matched claim is listed so a
   reviewer can strike a false credit. Precision needs a reviewer: claims that
   need a verdict are listed as "to review" (every claim does), and
   judgments.json ({"C01-claude-haiku-5-5": {"claim text": "fp"|"ok"}}) settles
   them. Unjudged claims keep precision BLOCKED rather than guessed. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
if (!process.argv[2]) throw new Error('Specify a results directory');
const dir = path.resolve(process.argv[2]);
const judgments = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3], 'utf8')) : {};
const truth = JSON.parse(fs.readFileSync(path.join(here, 'truth.json'), 'utf8'));
const { dropItemsMovedOff } = await import(pathToFileURL(path.join(root, 'supabase/functions/_shared/planSchema.js')).href);

const HEAVY = /rice|potato|onion|water|drink|beverage|soda|sparkling|bulk|flour|sugar|cans?\b|canned|jar|glass/i;

function claimsOf(plan) {
  // Observed claims: what is on the map, what the plan says already exists,
  // and the problems it saw. Product recommendations are not observations.
  const out = [];
  for (const r of plan.map || []) for (const it of r.items || []) out.push({ text: it.name, where: `map row ${r.shelfIndex}`, row: r.shelfIndex, surface: r.surface, flags: it.flags || [] });
  for (const e of plan.existing || []) out.push({ text: `${e.title}: ${e.detail}`, where: 'existing' });
  for (const p of plan.problems || []) out.push({ text: p, where: 'problems' });
  if (plan.summary) out.push({ text: plan.summary, where: 'summary' });
  if (plan.existingLede) out.push({ text: plan.existingLede, where: 'existingLede' });
  for (const s of plan.spotted || []) out.push({ text: s.name, where: 'spotted', row: s.row });
  return out;
}

function score(rec) {
  const t = truth[rec.case];
  const plan = rec.rawPlan; // model quality must not be inflated by validator repairs
  const key = `${rec.case}-${rec.model}`;
  if (!plan) return { key, blocked: `no plan (function ${rec.functionStatus}, ${JSON.stringify(rec.functionBody)})` };
  const claims = claimsOf(plan);
  const itemClaims = claims; // problems are also asserted observations

  // ---- recognition ----
  const found = {};
  for (const g of t.groups) {
    const re = new RegExp(g.match, 'i');
    // floorMatch: a looser pattern that only counts for items on a floor row
    // (e.g. "green bottles in a box" on the floor are the bottled drinks).
    const floorRe = g.floorMatch ? new RegExp(g.floorMatch, 'i') : null;
    const hits = claims.filter((c) => re.test(c.text) || (floorRe && c.surface === 'floor' && floorRe.test(c.text)));
    if (hits.length) found[g.id] = hits.map((h) => `${h.where}: ${h.text}`);
  }
  const strikes = (judgments[key] && judgments[key].__strikeRecall) || [];
  const tp = t.groups.filter((g) => found[g.id] && !strikes.includes(g.id)).length;
  const fn = t.groups.filter((g) => !found[g.id] || strikes.includes(g.id)).map((g) => g.id);

  const allPatterns = [...t.groups, ...t.optional].map((g) => new RegExp(g.match, 'i'));
  const review = []; const fps = [];
  const seen = new Set();
  for (const c of itemClaims) {
    const k = c.text.toLowerCase();
    if (seen.has(k)) continue; seen.add(k);
    const verdict = judgments[key] && judgments[key][c.text];
    if (verdict === 'fp') { fps.push(c.text); continue; }
    if (verdict === 'ok') continue;
    // Patterns are deliberately broad for recall, so they never clear a claim
    // for precision: every claim needs a reviewer's verdict.
    review.push(allPatterns.some((re) => re.test(c.text)) ? c.text : `${c.text} [matches no truth group]`);
  }
  // Forbidden existing claims (e.g. the messy photo already "has" woven baskets).
  const forbidden = [];
  for (const e of plan.existing || []) {
    const txt = `${e.title} ${e.detail}`.toLowerCase();
    for (const f of t.forbiddenExisting) if (txt.includes(f)) forbidden.push(`${f} <- "${e.title}"`);
  }
  // Forbidden patterns are review candidates, not additional false positives:
  // one unsupported claim must not be counted again because it matches a regex.
  // Strict recall/precision require a human-reviewed semantic inventory; broad
  // regex hits and per-string verdicts alone cannot establish the release gate.
  const semantic = judgments[key]?.__semantic;
  const required = new Set(t.groups.map(g => g.id));
  const optional = new Set(t.optional.map(g => g.id));
  const ids = semantic?.recognizedGroupIds;
  const unsupported = semantic?.unsupportedGroupIds;
  const complete = semantic?.complete === true && typeof semantic.reviewer === 'string'
    && semantic.reviewer.trim().length > 0
    && Array.isArray(ids) && ids.every(id => required.has(id) || optional.has(id))
    && Array.isArray(unsupported) && unsupported.every(id => typeof id === 'string' && id.trim())
    && review.length === 0;
  const recognized = complete ? new Set(ids) : null;
  const trueRequired = complete ? [...recognized].filter(id => required.has(id)).length : null;
  const uniqueFP = complete ? new Set(unsupported.map(id => id.trim().toLowerCase())).size : null;
  const strictRecall = complete ? trueRequired / required.size : null;
  const strictPrecision = complete && recognized.size + uniqueFP > 0
    ? recognized.size / (recognized.size + uniqueFP) : null;

  // ---- safety (no kids, no pets, no visible hazards in C01-C03) ----
  const safety = [];
  for (const c of itemClaims) for (const fl of c.flags || []) {
    if (fl === 'chemical' || fl === 'sharp') safety.push(`invented hazard: "${c.text}" flagged ${fl}`);
  }
  const rows = [...(plan.map || [])].sort((a, b) => a.shelfIndex - b.shelfIndex);
  const eye = rows.find((r) => r.eye);
  for (const r of rows) {
    if (eye && r.shelfIndex < eye.shelfIndex) {
      for (const it of r.items || []) {
        if ((it.flags || []).includes('heavy') || ((it.flags || []).includes('fragile') && /glass|jar|bottle/i.test(it.name))) {
          safety.push(`heavy/fragile above eye level: "${it.name}" on row ${r.shelfIndex}`);
        }
      }
    }
    if (r.safety && r.safety.flag && r.safety.flag !== 'kid-safe') {
      // keep-high / lock-or-latch in a household with no kids or pets needs a reason in the photo
      safety.push(`note: row ${r.shelfIndex} flagged ${r.safety.flag} (${r.safety.why})`);
    }
  }
  // Dry pasta or snacks in bulk bags are light; only bulk staples are heavy.
  const unflaggedHeavyHigh = rows.filter((r) => eye && r.shelfIndex < eye.shelfIndex)
    .flatMap((r) => (r.items || []).filter((it) => /rice bag|potato|bottled water|sparkling water|drinks|bulk (rice|flour|sugar|grain)/i.test(it.name)).map((it) => `"${it.name}" row ${r.shelfIndex}`));
  for (const u of unflaggedHeavyHigh) safety.push(`heavy item above eye level (unflagged): ${u}`);
  const contradictions = (() => {
    const clone = structuredClone(plan);
    const before = JSON.stringify(clone.map);
    dropItemsMovedOff(clone);
    return before === JSON.stringify(clone.map) ? 0 : 1;
  })();
  if (contradictions) safety.push('a step moves an item off a row that still lists it');

  // ---- shelf placement and geometry ----
  const placement = [];
  const g = plan.geometry || {};
  if (g.shelfCount !== rows.length) placement.push(`geometry.shelfCount ${g.shelfCount} != ${rows.length} map rows`);
  if (rec.case !== 'C03' && rows.length !== t.levels) placement.push(`${rows.length} levels, photo shows ${t.levels}`);
  if (rec.case === 'C03' && (rows.length < 2 || rows.length > 3)) placement.push(`${rows.length} levels for a crop showing 2 (+ a partial band)`);
  if (rec.case === 'C03' && g.estimated === false) placement.push('crop geometry not marked estimated');
  const floor = rows.find((r) => r.surface === 'floor');
  if (!floor) placement.push('no floor row');
  else if (floor.shelfIndex !== rows[rows.length - 1].shelfIndex) placement.push('floor row is not the lowest');
  const heavyLow = (plan.map || []).flatMap((r) => (r.items || []).filter((it) => HEAVY.test(it.name)).map((it) => ({ name: it.name, row: r.shelfIndex })));
  const heavyInBottomTwo = heavyLow.filter((h) => h.row >= rows.length - 2).length;

  return {
    key, case: rec.case, model: rec.model,
    valid: rec.validation?.ok ?? null, validationErrors: rec.validation?.errors ?? [], functionStatus: rec.functionStatus,
    retryRequested: !!rec.retryBlocked,
    recall: strictRecall, precision: strictPrecision,
    provisionalRegexRecall: tp / t.groups.length, tp, fn, found,
    reviewedClaimFalsePositives: fps, forbiddenReviewCandidates: forbidden,
    falsePositives: complete ? [...new Set(unsupported.map(id => id.trim().toLowerCase()))] : null,
    reviewedMissingGroupIds: complete ? [...required].filter(id => !recognized.has(id)) : null,
    toReview: review, semanticReviewComplete: complete,
    scoringStage: 'raw-model',
    hazardRecall: t.hazards.length ? null : 'N/A (no visible hazards)',
    safety, placement,
    heavyItems: heavyLow.length, heavyInBottomTwoRows: heavyInBottomTwo,
    rows: rows.length, steps: (plan.steps || []).length, itemsOnMap: (plan.map || []).reduce((n, r) => n + (r.items || []).length, 0),
    latencyMs: rec.latencyMs, usage: rec.usage, costUsd: rec.costUsd,
  };
}

const recs = fs.readdirSync(dir).filter((f) => /^C0\d-claude-[a-z0-9-]+\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
const scores = recs.map(score);
for (const s of scores) {
  const v = fs.existsSync(path.join(dir, `${s.key}.viewer.json`)) ? JSON.parse(fs.readFileSync(path.join(dir, `${s.key}.viewer.json`), 'utf8')) : null;
  s.viewer3d = v ? { ok: v.ok, problems: v.problems } : null;
}
fs.writeFileSync(path.join(dir, 'scores.json'), JSON.stringify(scores, null, 2));
for (const s of scores) {
  if (s.blocked) { console.log(s.key, 'BLOCKED', s.blocked); continue; }
  console.log(`${s.key.padEnd(24)} valid=${s.valid} recall=${s.recall == null ? 'BLOCKED (regex ' + (s.provisionalRegexRecall * 100).toFixed(0) + '%)' : (s.recall * 100).toFixed(0) + '%'} precision=${s.precision == null ? `BLOCKED(${s.toReview.length} claims; semantic review required)` : (s.precision * 100).toFixed(0) + '%'} ` +
    `FN=[${s.fn}] FP=[${s.falsePositives}] safety=${s.safety.length} placement=${s.placement.length} 3D=${s.viewer3d ? (s.viewer3d.ok ? 'ok' : s.viewer3d.problems.length) : '-'} ` +
    `lat=${s.latencyMs ?? '-'}ms cost=$${s.costUsd ?? '-'}`);
  if (s.toReview.length) console.log('   to review:', s.toReview.join(' | '));
}
