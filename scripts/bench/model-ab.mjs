/* Controlled A/B: the deployed analyze-space function, run locally, with only
   the model swapped. Same photos, same household answers, same prompt, same
   validator. Not part of CI and never run by default.

     node scripts/bench/model-ab.mjs                 # dry run: builds every request, sends nothing
     node scripts/bench/model-ab.mjs --live --approval-id=ID --out=DIR  # explicit approval; 6 calls, $1 cap

   Run control (owner's rules, 2026-12-14):
   - at most MAX_CALLS upstream submissions in total, one per case and model;
   - no automatic retries: the function's own retry (bad JSON, failed
     validation, rejected tuning) is refused here and recorded, and the first
     answer is scored as returned;
   - before each call, spent + that call's worst case must fit BUDGET_USD;
   - any unexpected status, refusal, truncation or spend stops the whole run. */
import { register } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const args = new Set(process.argv.slice(2));
const LIVE = args.has('--live');
const approvalId = (process.argv.find((a) => a.startsWith('--approval-id=')) || '').slice(14);
const requestedOut = (process.argv.find((a) => a.startsWith('--out=')) || '').slice(6);
const outDir = path.resolve(requestedOut || path.join(root, 'bench-results', new Date().toISOString().replace(/[:.]/g, '-')));
if (LIVE && (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(approvalId) || !requestedOut)) {
  throw new Error('Live run requires a unique owner-approved --approval-id and explicit fresh --out directory');
}
if (LIVE && !process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not set');

const MAX_CALLS = 6;
const BUDGET_USD = 1.0;
const SONNET = 'claude-sonnet-5-5';
const HAIKU = 'claude-haiku-5-5';
/* $ per token, first-party API, from the claude-api reference cached 2026-11-03
   (Haiku 5.5 price holds up to 100K-token prompts; these are ~10K). Cache
   writes bill at 1.25x input (5-minute TTL), cache reads at the listed rate. */
const PRICE = {
  [SONNET]: { in: 2.0e-6, out: 10e-6, cacheWrite: 2.5e-6, cacheRead: 0.10e-6 },
  [HAIKU]: { in: 0.10e-6, out: 0.50e-6, cacheWrite: 0.125e-6, cacheRead: 0.01e-6 },
};
const CASES = [
  { id: 'C01', image: 'messy.jpg' },
  { id: 'C02', image: 'tidy.jpg' },
  { id: 'C03', image: 'crop.jpg' },
];
const MODELS = [SONNET, HAIKU];

/* ---------- the request the app sends, built by the app's own code ---------- */
const { state } = await import(pathToFileURL(path.join(root, 'js/state.js')).href);
const { analysisContextForPhotos } = await import(pathToFileURL(path.join(root, 'js/plan.js')).href);
// README case matrix C01-C03: pantry / reach-in, no kids or pets, measurements
// skipped, contents untouched, no goals, defaults for everything else.
Object.assign(state, { space: 'pantry', setup: 'reachin', setupLabel: 'Reach-in', setupTouched: true });
state.dims = null;
const context = analysisContextForPhotos();

/* ---------- run the deployed function under Node ---------- */
register(pathToFileURL(path.join(here, 'stub-hooks.mjs')).href);
let handler = null;
globalThis.Deno = {
  env: { get: (k) => (k === 'ANTHROPIC_API_KEY' ? process.env.ANTHROPIC_API_KEY ?? '' : undefined) },
  serve: (h) => { handler = h; },
};

const ledger = { approvalId: LIVE ? approvalId : null, calls: 0, spentUsd: 0, stopped: null, attempts: [] };
const writeLedger = () => {
  const file = path.join(outDir, 'ledger.json');
  fs.writeFileSync(file + '.tmp', JSON.stringify({ live: LIVE, ...ledger, maxCalls: MAX_CALLS, budgetUsd: BUDGET_USD }, null, 2));
  fs.renameSync(file + '.tmp', file);
};
let current = null; // { model, caseId, sent: 0, record }

function costOf(model, u) {
  const p = PRICE[model];
  return (u.input_tokens ?? 0) * p.in + (u.output_tokens ?? 0) * p.out
    + (u.cache_creation_input_tokens ?? 0) * p.cacheWrite + (u.cache_read_input_tokens ?? 0) * p.cacheRead;
}

/* Worst case for one call: every input token billed as a cache write (the
   dearest input rate) plus a full max_tokens of output. Image tokens are
   estimated as w*h/750 per the vision docs; text as chars/3, generously. */
function worstCaseUsd(model, body, imgTokens) {
  const textChars = JSON.stringify(body.messages).replace(/"data":"[^"]*"/g, '').length;
  const inTok = imgTokens + Math.ceil(textChars / 3);
  return { inTok, usd: inTok * PRICE[model].cacheWrite + body.max_tokens * PRICE[model].out };
}

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url) !== 'https://api.anthropic.com/v1/messages') throw new Error('bench: unexpected network request refused');
  const rec = current.record;
  const body = JSON.parse(init.body);
  current.sent += 1;
  if (current.sent > 1) {
    // The function wants a second upstream call (retry or untuned fallback).
    rec.retryBlocked = true;
    throw Object.assign(new Error('bench: automatic retry refused'), { name: 'BenchRetryBlocked' });
  }
  // The only differences between arms: the model id, and for Haiku the
  // thinking switch, because only Sonnet 5.5 accepts `between_tools`. Haiku
  // 5.5 takes `disabled` at effort high or below; effort stays `medium`.
  body.model = current.model;
  if (current.model === HAIKU && body.thinking?.type === 'between_tools') body.thinking = { type: 'disabled' };
  const promptText = body.messages[0].content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  rec.request = {
    model: body.model, max_tokens: body.max_tokens, thinking: body.thinking, output_config: body.output_config,
    images: body.messages[0].content.filter((b) => b.type === 'image').length,
    promptSha256: crypto.createHash('sha256').update(promptText).digest('hex'),
    promptChars: promptText.length,
  };
  if (!rec.promptWritten) { fs.writeFileSync(path.join(outDir, `prompt-${current.caseId}.txt`), promptText); rec.promptWritten = true; }
  const wc = worstCaseUsd(current.model, body, rec.imageTokensEst);
  rec.worstCaseUsd = +wc.usd.toFixed(4);
  rec.inputTokensEst = wc.inTok;

  if (!LIVE) throw Object.assign(new Error('bench: dry run'), { name: 'BenchDryRun' });
  if (ledger.calls >= MAX_CALLS) throw Object.assign(new Error('bench: call cap reached'), { name: 'BenchCap' });
  if (ledger.spentUsd + wc.usd > BUDGET_USD) throw Object.assign(new Error('bench: budget would be exceeded'), { name: 'BenchBudget' });

  // Persist a conservative reservation BEFORE the request. A process crash,
  // transport failure or missing usage must not silently restore the budget.
  ledger.calls += 1;
  ledger.spentUsd += wc.usd;
  const attempt = { case: current.caseId, model: current.model, reservedUsd: wc.usd, status: 'reserved' };
  ledger.attempts.push(attempt);
  writeLedger();
  const t0 = performance.now();
  let res, text;
  try {
    res = await realFetch(url, { ...init, body: JSON.stringify(body) });
    text = await res.text();
  } catch (error) {
    attempt.status = 'transport-error';
    ledger.stopped = 'transport error; charge unknown, reservation retained';
    writeLedger();
    throw error;
  }
  rec.latencyMs = Math.round(performance.now() - t0);
  rec.httpStatus = res.status;
  let data = null;
  try { data = JSON.parse(text); } catch { /* recorded below */ }
  if (data?.usage) {
    rec.usage = data.usage;
    const actual = costOf(current.model, data.usage);
    rec.costUsd = actual;
    ledger.spentUsd += actual - wc.usd;
    attempt.status = 'usage-reported';
    attempt.costUsd = actual;
  } else {
    // Billed or not, we cannot tell: keep the reservation.
    attempt.status = 'usage-missing';
    rec.costUsd = null;
  }
  writeLedger();
  rec.stopReason = data?.stop_reason ?? null;
  rec.servedModel = data?.model ?? null;
  rec.rawText = (data?.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (!res.ok) rec.upstreamError = text.slice(0, 500);
  return new Response(text, { status: res.status, headers: { 'content-type': 'application/json' } });
};

await import(pathToFileURL(path.join(root, 'supabase/functions/analyze-space/index.ts')).href);
if (!handler) throw new Error('analyze-space did not register a handler');
const { validatePlan } = await import(pathToFileURL(path.join(root, 'supabase/functions/_shared/planSchema.js')).href);

// An approval is single-use within this checkout, even if a second thread
// picks a different output directory. The exclusive marker survives errors.
if (LIVE) {
  const approvals = path.join(root, 'bench-results', 'approvals');
  fs.mkdirSync(approvals, { recursive: true });
  if (fs.existsSync(outDir)) throw new Error('Refusing to reuse an existing live results directory');
  fs.writeFileSync(path.join(approvals, approvalId + '.json'),
    JSON.stringify({ approvalId, outDir, startedAt: new Date().toISOString() }), { flag: 'wx' });
  fs.mkdirSync(path.dirname(outDir), { recursive: true });
  fs.mkdirSync(outDir);
} else {
  fs.mkdirSync(path.dirname(outDir), { recursive: true });
  fs.mkdirSync(outDir); // dry runs must not overwrite live evidence either
}
writeLedger();
fs.writeFileSync(path.join(outDir, 'context.json'), JSON.stringify(context, null, 2));

function jpegSize(buf) { // width, height from the SOF marker
  for (let i = 2; i < buf.length;) {
    const len = buf.readUInt16BE(i + 2);
    if (buf[i + 1] >= 0xc0 && buf[i + 1] <= 0xc3) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  return [1568, 1568];
}

const results = [];
outer:
for (const c of CASES) {
  const buf = fs.readFileSync(path.join(root, 'tests/fixtures/photo-sensitivity', c.image));
  const [w, h] = jpegSize(buf);
  // The API downsizes past 1568px on the long edge; these fixtures are under it.
  const imageTokensEst = Math.ceil((w * h) / 750);
  for (const model of MODELS) {
    const record = {
      case: c.id, model, image: c.image, imageSha256: crypto.createHash('sha256').update(buf).digest('hex'),
      imagePx: [w, h], imageTokensEst, startedAt: new Date().toISOString(),
    };
    current = { model, caseId: c.id, sent: 0, record };
    const req = new Request('https://bench.local/functions/v1/analyze-space', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://tidymapper.com' },
      body: JSON.stringify({ images: [{ media_type: 'image/jpeg', data: buf.toString('base64') }], context }),
    });
    const t0 = performance.now();
    const res = await handler(req);
    record.functionMs = Math.round(performance.now() - t0);
    record.functionStatus = res.status;
    record.functionBody = await res.json();
    // Score the first answer even when the function would have retried it.
    if (record.rawText) {
      const a = record.rawText.indexOf('{'); const b = record.rawText.lastIndexOf('}');
      try { record.rawPlan = JSON.parse(record.rawText.slice(a, b + 1)); } catch { record.rawPlan = null; }
      if (record.rawPlan) {
        const v = validatePlan(structuredClone(record.rawPlan), context);
        record.validation = v.ok ? { ok: true } : { ok: false, errors: v.errors };
        if (v.ok) record.validatedPlan = v.value;
      }
    }
    results.push(record);
    fs.writeFileSync(path.join(outDir, `${c.id}-${model}.json`), JSON.stringify(record, null, 2));
    const line = `${c.id} ${model.padEnd(18)} status=${record.functionStatus} http=${record.httpStatus ?? '-'} ` +
      `latency=${record.latencyMs ?? '-'}ms cost=$${record.costUsd ?? '-'} worst=$${record.worstCaseUsd} ` +
      `valid=${record.validation?.ok ?? '-'} retryBlocked=${!!record.retryBlocked}`;
    console.log(line);

    if (LIVE) {
      const unexpected =
        record.httpStatus !== 200 ? `upstream HTTP ${record.httpStatus}` :
        record.stopReason !== 'end_turn' ? `stop_reason ${record.stopReason}` :
        !record.servedModel || !record.servedModel.startsWith(model) ? `served by ${record.servedModel}` :
        record.costUsd == null ? 'no usage reported' :
        record.costUsd > (ledger.attempts.at(-1)?.reservedUsd ?? 0) + 1e-12 ? 'cost above worst case' :
        ledger.spentUsd > BUDGET_USD ? 'budget exceeded' :
        record.retryBlocked ? 'unexpected retry requested' :
        record.functionStatus !== 200 ? `function HTTP ${record.functionStatus}` : null;
      if (unexpected) { ledger.stopped = `${c.id} ${model}: ${unexpected}`; console.error('STOP:', ledger.stopped); break outer; }
    }
  }
}
writeLedger();
console.log(`calls=${ledger.calls}/${MAX_CALLS} spent=$${ledger.spentUsd.toFixed(4)}/${BUDGET_USD} ${ledger.stopped ? 'STOPPED: ' + ledger.stopped : ''}`);
console.log(`results in ${outDir}`);
if (LIVE && ledger.stopped) process.exitCode = 1;
