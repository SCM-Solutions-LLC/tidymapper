/* Round 2 (2026-12-15): which model should READ the photos (scan-space)?
   Runs the deployed supabase/functions/scan-space/index.ts under Node with
   only the model settings swapped. Same photos, same prompt, same normalizer.
   Not part of CI and never run by default.

     node scripts/bench/scan-ab.mjs --r01-dir=DIR                    # dry run: builds all 12 requests, sends nothing
     node scripts/bench/scan-ab.mjs --r01-dir=DIR --live --approval-id=ID --ledger-dir=DIR --out=DIR

   Arms (owner's brief, 12-15 01:32 UTC):
   - claude-sonnet-5-5 exactly as scan-space sends it today: thinking
     between_tools, effort low, max_tokens 3000;
   - claude-haiku-5-5 with adaptive thinking at the same effort. max_tokens is
     raised to 8000 because adaptive thinking spends from the same allowance
     and a truncated answer would stop the run; the price of the extra room is
     under $0.003 per call at Haiku rates.
   Cases: R01 (two private photos of one real pantry, sent together), C01, C03.
   Two repetitions per model per case: 12 calls, interleaved so drift over
   time hits both models alike.

   Run control:
   - at most MAX_CALLS upstream calls and BUDGET_USD estimated spend in total,
     counted in a ledger in a directory shared by every thread of the project
     (--ledger-dir), so a second thread or a second run cannot spend again;
   - the approval id is claimed with an exclusive create in that directory:
     one approval, one run, ever;
   - before each call its worst case (all input at the cache-write price with
     a 1.5x image-token margin, plus a full max_tokens of output) is reserved
     and written to disk; the reservation is replaced by the billed cost only
     when the API reports usage;
   - no retries: scan-space makes one upstream call, and a second is refused;
   - an upstream error, refusal, truncation, wrong served model, missing usage,
     a cost above its reservation, or any spend past the cap stops the run.
     A 200 answer the function could not parse is a model result: it is
     recorded and scored as a failed read, and the run goes on. */
import { register } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const argv = process.argv.slice(2);
const opt = (k) => (argv.find((a) => a.startsWith(`--${k}=`)) || '').slice(k.length + 3);
const LIVE = argv.includes('--live');
const approvalId = opt('approval-id');
const r01Dir = opt('r01-dir');
const ledgerDir = opt('ledger-dir');
const outDir = path.resolve(opt('out') || path.join(root, 'bench-results', 'scan-dry-' + Date.now()));
if (!r01Dir) throw new Error('--r01-dir is required (the private R01 photos are not in the repo)');
if (LIVE) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(approvalId)) throw new Error('Live run requires --approval-id');
  if (!ledgerDir || !opt('out')) throw new Error('Live run requires --ledger-dir (shared) and an explicit --out');
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not set');
}

export const MAX_CALLS = 12;
export const BUDGET_USD = 1.0;
const SONNET = 'claude-sonnet-5-5';
const HAIKU = 'claude-haiku-5-5';
/* $ per token, first-party API (claude-api reference, cached 2026-11-03).
   Haiku 5.5's rate holds for prompts up to 100K tokens; these are ~5K.
   Cache writes are 1.25x input (5-minute TTL). */
const PRICE = {
  [SONNET]: { in: 2.0e-6, out: 10e-6, cacheWrite: 2.5e-6, cacheRead: 0.10e-6 },
  [HAIKU]: { in: 0.10e-6, out: 0.50e-6, cacheWrite: 0.125e-6, cacheRead: 0.01e-6 },
};
const ARMS = {
  [SONNET]: (body) => body, // production, untouched
  [HAIKU]: (body) => ({ ...body, model: HAIKU, thinking: { type: 'adaptive' }, max_tokens: 8000 }),
};
const fixtures = path.join(root, 'tests/fixtures/photo-sensitivity');
const CASES = [
  { id: 'R01', files: ['R01-a.jpg', 'R01-b.jpg'].map((f) => path.join(r01Dir, f)) },
  { id: 'C01', files: [path.join(fixtures, 'messy.jpg')] },
  { id: 'C03', files: [path.join(fixtures, 'crop.jpg')] },
];
const REPS = 2;
const PLAN = [];
for (let rep = 1; rep <= REPS; rep++) for (const c of CASES) for (const model of [SONNET, HAIKU]) PLAN.push({ rep, c, model });
if (PLAN.length > MAX_CALLS) throw new Error('matrix larger than the call cap');

/* ---------- the context the app sends (js/photoScan.js scanOptions) ---------- */
const { SETUP_TYPES, SPACE_CFG, optionsForHousehold } = await import(pathToFileURL(path.join(root, 'js/wizard-data.js')).href);
const { state } = await import(pathToFileURL(path.join(root, 'js/state.js')).href);
const context = {
  spaceType: 'pantry',
  setups: SETUP_TYPES.pantry.map((t) => ({ id: t.id, label: t.label })),
  categories: optionsForHousehold(SPACE_CFG.pantry.categories, state.household),
};

/* ---------- the shared ledger ---------- */
const ledgerFile = ledgerDir ? path.join(ledgerDir, 'ledger.json') : path.join(outDir, 'ledger.json');
let ledger = { approvalId: LIVE ? approvalId : null, maxCalls: MAX_CALLS, budgetUsd: BUDGET_USD, calls: 0, reservedOrSpentUsd: 0, stopped: null, attempts: [] };
function writeLedger() {
  fs.writeFileSync(ledgerFile + '.tmp', JSON.stringify({ live: LIVE, ...ledger }, null, 2));
  fs.renameSync(ledgerFile + '.tmp', ledgerFile);
}

function costOf(model, u) {
  const p = PRICE[model];
  return (u.input_tokens ?? 0) * p.in + (u.output_tokens ?? 0) * p.out
    + (u.cache_creation_input_tokens ?? 0) * p.cacheWrite + (u.cache_read_input_tokens ?? 0) * p.cacheRead;
}
/* What the call would cost with no cache at all: every input token at the
   base rate. The honest number to plan production on. */
function uncachedCostOf(model, u) {
  const p = PRICE[model];
  const inTok = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
  return inTok * p.in + (u.output_tokens ?? 0) * p.out;
}
export function worstCaseUsd(model, body, imageTokens) {
  const textChars = JSON.stringify(body.messages).replace(/"data":"[^"]*"/g, '').length;
  const inTok = Math.ceil(imageTokens * 1.5) + Math.ceil(textChars / 3);
  return { inTok, usd: inTok * PRICE[model].cacheWrite + body.max_tokens * PRICE[model].out };
}

/* ---------- run the deployed function under Node ---------- */
register(pathToFileURL(path.join(here, 'stub-hooks.mjs')).href);
let handler = null;
globalThis.Deno = {
  env: { get: (k) => (k === 'ANTHROPIC_API_KEY' ? process.env.ANTHROPIC_API_KEY ?? '' : undefined) },
  serve: (h) => { handler = h; },
};
let current = null;
const stop = (why) => { ledger.stopped = why; writeLedger(); return Object.assign(new Error('bench: ' + why), { name: 'BenchStop' }); };

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url) !== 'https://api.anthropic.com/v1/messages') throw new Error('bench: unexpected network request refused');
  const rec = current.record;
  current.sent += 1;
  if (current.sent > 1) { rec.retryBlocked = true; throw stop(`${rec.key}: a second upstream call was requested`); }
  const body = ARMS[current.model](JSON.parse(init.body));
  const promptText = body.messages[0].content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  rec.request = {
    model: body.model, max_tokens: body.max_tokens, thinking: body.thinking, output_config: body.output_config,
    images: body.messages[0].content.filter((b) => b.type === 'image').length,
    promptSha256: crypto.createHash('sha256').update(promptText).digest('hex'),
  };
  const wc = worstCaseUsd(current.model, body, rec.imageTokensEst);
  rec.reservedUsd = +wc.usd.toFixed(5);
  if (!LIVE) throw Object.assign(new Error('bench: dry run'), { name: 'BenchDryRun' });
  if (ledger.stopped) throw stop('ledger already stopped');
  if (ledger.calls >= MAX_CALLS) throw stop('call cap reached');
  if (ledger.reservedOrSpentUsd + wc.usd > BUDGET_USD) throw stop('budget would be exceeded');

  ledger.calls += 1;
  ledger.reservedOrSpentUsd += wc.usd;
  const attempt = { n: ledger.calls, key: rec.key, model: current.model, reservedUsd: rec.reservedUsd, status: 'reserved', at: new Date().toISOString() };
  ledger.attempts.push(attempt);
  writeLedger();

  const t0 = performance.now();
  let res, text;
  try {
    res = await realFetch(url, { ...init, body: JSON.stringify(body) });
    text = await res.text();
  } catch (error) {
    attempt.status = 'transport-error';
    throw stop(`${rec.key}: transport error (${error?.name}); charge unknown, reservation kept`);
  }
  rec.latencyMs = Math.round(performance.now() - t0);
  rec.httpStatus = res.status;
  let data = null;
  try { data = JSON.parse(text); } catch { /* recorded below */ }
  if (data?.usage) {
    rec.usage = data.usage;
    rec.costUsd = +costOf(current.model, data.usage).toFixed(6);
    rec.uncachedCostUsd = +uncachedCostOf(current.model, data.usage).toFixed(6);
    ledger.reservedOrSpentUsd += rec.costUsd - rec.reservedUsd;
    attempt.status = 'billed';
    attempt.costUsd = rec.costUsd;
  } else {
    attempt.status = 'usage-missing';
  }
  writeLedger();
  rec.stopReason = data?.stop_reason ?? null;
  rec.servedModel = data?.model ?? null;
  rec.rawText = (data?.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  rec.thinkingBlocks = (data?.content ?? []).filter((b) => b.type === 'thinking').length;
  if (!res.ok) rec.upstreamError = text.slice(0, 500);
  return new Response(text, { status: res.status, headers: { 'content-type': 'application/json' } });
};

await import(pathToFileURL(path.join(root, 'supabase/functions/scan-space/index.ts')).href);
if (!handler) throw new Error('scan-space did not register a handler');

/* ---------- claim the approval: exclusive across every thread ---------- */
if (LIVE) {
  fs.mkdirSync(ledgerDir, { recursive: true });
  // 'wx' fails if the file exists: a second run of the same approval, from
  // this thread or any other sharing the folder, cannot start.
  fs.writeFileSync(path.join(ledgerDir, `approval-${approvalId}.claim`),
    JSON.stringify({ approvalId, outDir, startedAt: new Date().toISOString(), pid: process.pid }), { flag: 'wx' });
  if (fs.existsSync(ledgerFile)) throw new Error('A ledger already exists in ' + ledgerDir + '; refusing to spend again');
  if (fs.existsSync(outDir)) throw new Error('Refusing to reuse an existing results directory');
}
fs.mkdirSync(outDir, { recursive: true });
writeLedger();
fs.writeFileSync(path.join(outDir, 'context.json'), JSON.stringify(context, null, 2));

function jpegSize(buf) {
  for (let i = 2; i < buf.length;) {
    const len = buf.readUInt16BE(i + 2);
    if (buf[i + 1] >= 0xc0 && buf[i + 1] <= 0xc3) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  return [1568, 1568];
}

const results = [];
for (const { rep, c, model } of PLAN) {
  const bufs = c.files.map((f) => fs.readFileSync(f));
  const imageTokensEst = bufs.map(jpegSize).reduce((s, [w, h]) => s + Math.ceil((w * h) / 750), 0);
  const record = {
    key: `${c.id}-${model}-r${rep}`, case: c.id, model, rep,
    imageSha256: bufs.map((b) => crypto.createHash('sha256').update(b).digest('hex')),
    imageTokensEst, startedAt: new Date().toISOString(),
  };
  current = { model, sent: 0, record };
  const req = new Request('http://bench.local/scan-space', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://tidymapper.com' },
    body: JSON.stringify({ images: bufs.map((b) => ({ media_type: 'image/jpeg', data: b.toString('base64') })), context }),
  });
  let stopped = null;
  try {
    const res = await handler(req);
    record.functionStatus = res.status;
    record.functionBody = await res.json();
  } catch (e) {
    if (e?.name === 'BenchDryRun') record.dryRun = true;
    else stopped = String(e?.message || e);
  }
  // The model's own answer, before the normalizer: raw quality is scored on this.
  if (record.rawText) {
    const t = record.rawText.trim(); const a = t.indexOf('{'); const b = t.lastIndexOf('}');
    try { record.rawScan = JSON.parse(t.slice(a, b + 1)); } catch { record.rawScan = null; }
  }
  record.validatedScan = record.functionBody?.scan ?? null;
  results.push(record);
  fs.writeFileSync(path.join(outDir, `${record.key}.json`), JSON.stringify(record, null, 2));
  console.log(`${record.key.padEnd(30)} ${record.dryRun ? 'dry' : record.functionStatus} reserve=$${record.reservedUsd} `
    + `${record.costUsd != null ? `cost=$${record.costUsd} ${record.latencyMs}ms in=${record.usage.input_tokens} out=${record.usage.output_tokens}` : ''}`);
  if (!LIVE) continue;
  const unexpected = stopped
    || ledger.stopped
    || (record.httpStatus !== 200 ? `upstream HTTP ${record.httpStatus}` : null)
    || (record.stopReason !== 'end_turn' ? `stop_reason ${record.stopReason}` : null)
    || (!record.servedModel || !record.servedModel.startsWith(model) ? `served by ${record.servedModel}` : null)
    || (record.costUsd == null ? 'no usage reported' : null)
    || (record.costUsd > record.reservedUsd + 1e-9 ? 'cost above its reservation' : null)
    || (ledger.reservedOrSpentUsd > BUDGET_USD ? 'budget exceeded' : null);
  if (unexpected) {
    if (!ledger.stopped) { ledger.stopped = `${record.key}: ${unexpected}`; writeLedger(); }
    console.error('STOP:', ledger.stopped);
    break;
  }
}
fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2));
const reserved = results.reduce((s, r) => s + (r.reservedUsd || 0), 0);
console.log(`calls=${ledger.calls}/${MAX_CALLS} spent=$${ledger.reservedOrSpentUsd.toFixed(4)}/$${BUDGET_USD}`
  + `${LIVE ? '' : ` (dry run; total worst case $${reserved.toFixed(4)})`}${ledger.stopped ? ' STOPPED: ' + ledger.stopped : ''}`);
if (LIVE && ledger.stopped) process.exitCode = 1;
