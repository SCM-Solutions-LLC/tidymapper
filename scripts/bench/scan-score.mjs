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

   Claims are item entries (name@wall/shelf, with #n when one repeats) and
   container types ("container:TYPE"). Every raw claim needs one verdict in
   the review; with any missing, strict precision is BLOCKED and only a
   provisional figure is printed. The logic is in scanScoreLib.mjs. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { scoreRecord } from './scanScoreLib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const [dirArg, judgArg] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!dirArg || !judgArg) throw new Error('usage: scan-score.mjs RUN_DIR JUDGMENTS.json [--r01-truth=FILE]');
const r01TruthFile = (process.argv.find((a) => a.startsWith('--r01-truth=')) || '').slice(12);
const { normalizeScan, nameKey } = await import(pathToFileURL(path.join(root, 'supabase/functions/_shared/scanSchema.js')).href);

const truth = JSON.parse(fs.readFileSync(path.join(here, 'scan-truth.json'), 'utf8'));
if (r01TruthFile) truth.R01 = JSON.parse(fs.readFileSync(r01TruthFile, 'utf8'));
const judgments = JSON.parse(fs.readFileSync(judgArg, 'utf8'));
const results = JSON.parse(fs.readFileSync(path.join(dirArg, 'results.json'), 'utf8'));
const context = JSON.parse(fs.readFileSync(path.join(dirArg, 'context.json'), 'utf8'));
const allowed = { setups: context.setups.map((s) => s.id), categories: context.categories };

const out = results.map((rec) => scoreRecord(rec, truth[rec.case], judgments[rec.key], { normalizeScan, nameKey, allowed }));
fs.writeFileSync(path.join(dirArg, 'scores.json'), JSON.stringify(out, null, 2));
const pct = (v) => (v == null ? '   -' : `${Math.round(v * 100)}%`.padStart(4));
for (const s of out) {
  if (!s.raw) { console.log(s.key.padEnd(26), 'BLOCKED', s.reasons.join('; ')); continue; }
  const r = s.raw, v = s.validated;
  const prec = (x) => (x.precisionStatus === 'SCORED' ? pct(x.precision) : `BLOCKED (provisional ${pct(x.provisionalPrecision)})`);
  console.log(`${s.key.padEnd(26)} recall ${pct(r.recall)}->${pct(v.recall)} prec ${prec(r)} -> ${prec(v)} `
    + `fp ${r.fp} dup ${r.duplicates}->${v.duplicates} unreviewed ${r.unreviewed} dropped ${v.droppedRawClaims.length} `
    + `setup ${s.structure.setupOk ? 'ok' : s.structure.seenSetup} shelves ${s.structure.shelfCount}${s.structure.shelfCountOk ? '' : '!'} `
    + `${s.latencyMs}ms billed $${s.cost.billedUsd} uncached $${s.cost.uncachedUsd}${s.cost.cacheHit ? ' (cache hit)' : ''}`);
}
