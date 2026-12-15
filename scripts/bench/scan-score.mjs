/* Score a scan-ab run, offline. No API calls.

     node scripts/bench/scan-score.mjs RUN_DIR JUDGMENTS.json [--r01-truth=FILE]

   Two stages, never mixed:
   - raw: the model's own JSON, before the normalizer;
   - validated: that same JSON put through TODAY's normalizeScan (a replay),
     so a normalizer fix made after the run is measured without a new call.

   Acceptance numbers come from the semantic review (judgments): which claims
   evidence which truth group, and which claims are unsupported. The regex
   matches in the truth files give a provisional recall only, printed next to
   it so a disagreement is visible, never used to accept a model.

   Claims are item entries by name and container types as "container:TYPE".
   Precision = supported claims / all claims. Recall = required groups with
   at least one surviving evidencing claim / required groups. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const [dirArg, judgArg] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!dirArg || !judgArg) throw new Error('usage: scan-score.mjs RUN_DIR JUDGMENTS.json [--r01-truth=FILE]');
const r01TruthFile = (process.argv.find((a) => a.startsWith('--r01-truth=')) || '').slice(12);
const { normalizeScan } = await import(pathToFileURL(path.join(root, 'supabase/functions/_shared/scanSchema.js')).href);

const truth = JSON.parse(fs.readFileSync(path.join(here, 'scan-truth.json'), 'utf8'));
if (r01TruthFile) truth.R01 = JSON.parse(fs.readFileSync(r01TruthFile, 'utf8'));
const judgments = JSON.parse(fs.readFileSync(judgArg, 'utf8'));
const results = JSON.parse(fs.readFileSync(path.join(dirArg, 'results.json'), 'utf8'));
const context = JSON.parse(fs.readFileSync(path.join(dirArg, 'context.json'), 'utf8'));
const allowed = { setups: context.setups.map((s) => s.id), categories: context.categories };

export function claimsOf(scan) {
  if (!scan) return [];
  return [
    ...(scan.items || []).map((i) => ({ id: String(i.name), kind: 'item', shelf: i.shelf ?? null, flags: i.flags || [] })),
    ...(scan.containers || []).map((c) => ({ id: `container:${c.type}`, kind: 'container', count: c.count })),
  ];
}

function inRange(v, [lo, hi]) { return Number.isFinite(v) && v >= lo && v <= hi; }

function stage(rec, scan, t, j) {
  const claims = claimsOf(scan);
  const ids = new Set(claims.map((c) => c.id));
  const required = [...t.groups.map((g) => g.id)];
  const organizerGroups = (t.containersRequired || []).map((g) => g.id);
  const rec2 = j.recognized || {};
  const hit = (g) => (rec2[g] || []).some((id) => ids.has(id));
  const recognized = required.filter(hit);
  const organizers = organizerGroups.filter(hit);
  const fp = Object.keys(j.fp || {}).filter((id) => ids.has(id));
  const dups = Object.keys(j.duplicates || {}).filter((id) => ids.has(id));
  const invented = (j.invented || []).filter((id) => ids.has(id));
  const forbiddenContainers = claims.filter((c) => c.kind === 'container' && (t.containersForbidden || []).includes(c.id.slice(10))).map((c) => c.id);
  // Provisional: regex over claim text, for comparison only.
  const text = claims.map((c) => c.id.replace(/^container:/, '').replace(/-/g, ' ')).join(' | ').toLowerCase();
  const regexRecall = t.groups.filter((g) => new RegExp(g.match, 'i').test(text)).length / t.groups.length;
  const s = t.structure || {};
  const size = scan?.size || null;
  const sizeOk = !size || Object.entries(s.size || {}).every(([k, r]) => inRange(size[k], r));
  const shelfIdxOutOfRange = (scan?.items || []).filter((i) => Number.isInteger(i.shelf) && Number.isInteger(scan.shelfCount) && i.shelf >= scan.shelfCount).length;
  return {
    claims: claims.length,
    recall: recognized.length / required.length,
    missed: required.filter((g) => !recognized.includes(g)),
    precision: claims.length ? (claims.length - fp.length) / claims.length : null,
    falsePositives: fp,
    unsupportedDuplicates: dups,
    inventedStructure: invented,
    forbiddenContainers,
    organizerRecall: organizerGroups.length ? organizers.length / organizerGroups.length : null,
    organizersMissed: organizerGroups.filter((g) => !organizers.includes(g)),
    setupOk: (s.setupOk || []).includes(scan?.seenSetup ?? null),
    seenSetup: scan?.seenSetup ?? null,
    shelfCount: scan?.shelfCount ?? null,
    shelfCountOk: (s.shelfCountOk || []).includes(scan?.shelfCount),
    shelfIdxOutOfRange,
    size, sizeWithinTruthRange: sizeOk,
    hazardFalseFlags: (j.hazardFalseFlags || []).filter((h) => ids.has(h.replace(/\s*\[.*\]$/, ''))),
    provisionalRegexRecall: regexRecall,
  };
}

const out = [];
for (const rec of results) {
  const t = truth[rec.case];
  const j = judgments[rec.key];
  if (!t || !j) { out.push({ key: rec.key, blocked: !t ? 'no truth for case' : 'no semantic review' }); continue; }
  // Every claim the review names must exist in the raw answer: a typo would
  // silently move a claim between supported and unsupported.
  const rawIds = new Set(claimsOf(rec.rawScan).map((c) => c.id));
  const named = [...Object.values(j.recognized || {}).flat(), ...Object.keys(j.fp || {}), ...Object.keys(j.duplicates || {})];
  const unknown = named.filter((id) => !rawIds.has(id));
  if (unknown.length) throw new Error(`${rec.key}: review names claims not in the raw answer: ${unknown.join(', ')}`);
  const validated = rec.rawScan ? normalizeScan(rec.rawScan, allowed) : null;
  out.push({
    key: rec.key, case: rec.case, model: rec.model, rep: rec.rep,
    latencyMs: rec.latencyMs, usage: rec.usage, costUsd: rec.costUsd, uncachedCostUsd: rec.uncachedCostUsd,
    functionStatus: rec.functionStatus,
    raw: stage(rec, rec.rawScan, t, j),
    validated: stage(rec, validated, t, j),
    notes: j.notes || [],
  });
}
fs.writeFileSync(path.join(dirArg, 'scores.json'), JSON.stringify(out, null, 2));
const pct = (v) => (v == null ? '  -' : `${Math.round(v * 100)}%`.padStart(4));
for (const s of out) {
  if (s.blocked) { console.log(s.key, 'BLOCKED', s.blocked); continue; }
  const r = s.raw, v = s.validated;
  console.log(`${s.key.padEnd(26)} recall ${pct(r.recall)}->${pct(v.recall)} prec ${pct(r.precision)}->${pct(v.precision)} `
    + `org ${pct(r.organizerRecall)} dup ${r.unsupportedDuplicates.length}->${v.unsupportedDuplicates.length} invented ${r.inventedStructure.length} `
    + `setup ${r.setupOk ? 'ok' : r.seenSetup} shelves ${r.shelfCount}${r.shelfCountOk ? '' : '!'} hazardFP ${r.hazardFalseFlags.length} `
    + `regex ${pct(r.provisionalRegexRecall)} ${s.latencyMs}ms $${s.costUsd}`);
}
