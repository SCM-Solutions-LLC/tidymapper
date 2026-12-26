import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import {
  ANALYZE_ATTEMPT_USD, CLAUDE_RATES, GEMINI_RENDER_USD, HOLD_USD, claudeCostUsd,
} from '../supabase/functions/_shared/aiSpend.js';
import { buildSpendAlert, sendSpendAlert } from '../supabase/functions/_shared/spendAlert.js';
import { analyzeSpace, scanSpace, renderAfter, analysisFailureCopy, renderAfterErrorMessage, budgetBackText } from '../js/api.js';

/* The site-wide AI budget. The handlers below are the deployed code with only
   the caller, the per-person limiter and the network replaced, so these check
   that no model is called past the ceiling and that what is recorded is what
   was billed. */

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const hooks = `
const STUBS = {
  'auth.ts': "export const adminClient = () => globalThis.__admin; export const getCaller = async () => ({ userId: 'user-1', ipHash: 'h' });",
  'ratelimit.ts': 'export class RateLimitError extends Error {} export const checkAndLog = async () => {};',
};
export async function resolve(specifier, context, next) {
  for (const [name, src] of Object.entries(STUBS)) {
    if (specifier.endsWith('/_shared/' + name)) return { url: 'data:text/javascript,' + encodeURIComponent(src), shortCircuit: true };
  }
  return next(specifier, context);
}`;
register('data:text/javascript,' + encodeURIComponent(hooks));

const handlers = {};
let loading;
const env = {};
globalThis.Deno = { env: { get: (k) => (k in env ? env[k] : 'x') }, serve: (h) => { handlers[loading] = h; } };
for (const fn of ['analyze-space', 'scan-space', 'render-after']) {
  loading = fn;
  await import(`../supabase/functions/${fn}/index.ts`);
}

const IMG = { media_type: 'image/jpeg', data: 'QUJD' };
const BODIES = { 'analyze-space': { images: [IMG] }, 'scan-space': { images: [IMG] }, 'render-after': { image: IMG } };

/* Runs one request. `reserve` is what the database answers; `model` stands in
   for the provider. */
async function run(fn, { reserve = { data: { id: 7 }, error: null }, model }) {
  const seen = { emails: [], modelCalls: 0, reserved: [], settled: [], refunds: 0 };
  const chain = (table, done) => {
    const q = {};
    for (const m of ['select', 'eq', 'is', 'or', 'order', 'limit']) q[m] = () => q;
    q.update = (row) => { if (table === 'ai_spend') seen.settled.push(row); return q; };
    q.delete = () => { seen.refunds++; return q; };
    q.then = (ok, bad) => Promise.resolve(done).then(ok, bad);
    return q;
  };
  globalThis.__admin = {
    rpc: async (name, args) => { assert.equal(name, 'reserve_ai_spend'); seen.reserved.push(args); return reserve; },
    from: (table) => chain(table, { data: [{ id: 1 }], error: null }),
  };
  const realFetch = globalThis.fetch;
  const realError = console.error;
  console.error = () => {};
  const background = [];
  globalThis.EdgeRuntime = { waitUntil: (p) => { background.push(p); } };
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://api.resend.com/')) { seen.emails.push(JSON.parse(init.body)); return reply({}); }
    seen.modelCalls++;
    return model(seen.modelCalls);
  };
  try {
    const res = await handlers[fn](new Request('https://x.test', { method: 'POST', body: JSON.stringify(BODIES[fn]) }));
    await Promise.all(background);
    return { ...seen, status: res.status, body: await res.json() };
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
  }
}
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
const timeout = () => { throw new DOMException('late', 'TimeoutError'); };

for (const fn of Object.keys(BODIES)) {
  test(`${fn}: past the ceiling no model is called, even for a signed-in caller`, async () => {
    const r = await run(fn, { reserve: { data: { scope: 'month', retry_after: 900 }, error: null }, model: () => reply({}) });
    assert.equal(r.modelCalls, 0);
    assert.equal(r.status, 429);
    assert.deepEqual(r.body, { error: 'ai_budget', scope: 'month', retryAfterSeconds: 900 });
    assert.equal(r.refunds, 1, 'the caller lost an allowance to a call that never ran');
    assert.deepEqual(r.reserved, [{ p_fn: fn, p_usd: HOLD_USD[fn] }]);
  });

  test(`${fn}: when the check cannot run, no model is called`, async () => {
    const r = await run(fn, { reserve: { data: null, error: new Error('no such function') }, model: () => reply({}) });
    assert.equal(r.modelCalls, 0);
    assert.equal(r.status, 500);
  });

  test(`${fn}: a provider error costs nothing, a timeout is charged`, async () => {
    const failed = await run(fn, { model: () => reply({ error: {} }, 500) });
    assert.deepEqual(failed.settled, [{ usd: 0, settled: true }]);
    const late = await run(fn, { model: timeout });
    assert.equal(late.status, 504);
    const charge = fn === 'analyze-space' ? ANALYZE_ATTEMPT_USD : HOLD_USD[fn];
    assert.deepEqual(late.settled, [{ usd: charge, settled: true }]);
  });
}

test('both analyze-space calls are counted when the first answer needs a retry', async () => {
  const usage = { input_tokens: 4, cache_creation_input_tokens: 9746, cache_read_input_tokens: 0, output_tokens: 2310 };
  const r = await run('analyze-space', { model: () => reply({ content: [{ type: 'text', text: 'no json' }], usage }) });
  assert.equal(r.modelCalls, 2);
  assert.deepEqual(r.settled, [{ usd: 0.094946, settled: true }]);
});

test('an answer that breaks off midway is still charged, once', async () => {
  const cut = () => new Response('{"content":', { status: 200 });
  assert.deepEqual((await run('scan-space', { model: cut })).settled, [{ usd: HOLD_USD['scan-space'], settled: true }]);
  assert.deepEqual((await run('analyze-space', { model: cut })).settled, [{ usd: ANALYZE_ATTEMPT_USD, settled: true }]);
  assert.deepEqual((await run('render-after', { model: cut })).settled, [{ usd: GEMINI_RENDER_USD, settled: true }]);
});

test('the cost of a reply matches a billed one', () => {
  // model-benchmark run 2, C01: 9,746 cached tokens and 2,431 out.
  assert.equal(claudeCostUsd({ input_tokens: 4, cache_read_input_tokens: 9746, output_tokens: 2431 }).toFixed(6), '0.025293');
  assert.equal(claudeCostUsd({}), null);
  assert.equal(claudeCostUsd(undefined), null);
});

test('each hold covers the most its function can cost', () => {
  const num = (src, name) => Number(new RegExp(`const ${name} = ([0-9_]+)`).exec(src)[1].replace(/_/g, ''));
  const IMAGE_TOKENS = 4784;          // the most one image can cost, any size
  const inUsd = (t, rate) => (t * rate) / 1e6;
  const analyze = read('supabase/functions/analyze-space/index.ts');
  const scan = read('supabase/functions/scan-space/index.ts');
  for (const src of [analyze, scan]) assert.match(src, /const MODEL = 'claude-sonnet-5-5'/, 'the rates are for this model');
  assert.match(read('supabase/functions/render-after/index.ts'), /gemini-2\.5-flash-image'/, 'the price is for this model');

  // Prompt and context tokens, rounded up from about 10K and 2K measured.
  const out = num(analyze, 'MAX_TOKENS');
  const prompt = num(analyze, 'MAX_IMAGES') * IMAGE_TOKENS + 14_000;
  const first = inUsd(prompt, CLAUDE_RATES.cacheWrite) + inUsd(out, CLAUDE_RATES.output);
  assert.ok(first <= ANALYZE_ATTEMPT_USD, `one attempt can cost ${first}`);
  assert.equal(num(analyze, 'MAX_ATTEMPTS'), 2);
  const retry = first + inUsd(out, CLAUDE_RATES.input);   // the first answer is sent back
  assert.ok(first + retry <= HOLD_USD['analyze-space'], `a request can cost ${first + retry}`);

  const read1 = inUsd(num(scan, 'MAX_IMAGES') * IMAGE_TOKENS + 6_000, CLAUDE_RATES.input) + inUsd(num(scan, 'MAX_TOKENS'), CLAUDE_RATES.output);
  assert.ok(read1 <= HOLD_USD['scan-space'], `a read can cost ${read1}`);
});

test('every function that calls a model holds its cost first', () => {
  for (const fn of ['analyze-space', 'scan-space', 'render-after']) {
    const src = read(`supabase/functions/${fn}/index.ts`);
    assert.ok(src.indexOf(`reserveSpend(admin, '${fn}')`) > 0 && src.indexOf(`reserveSpend(admin, '${fn}')`) < src.indexOf('await fetch('), fn);
  }
});

/* ---------- the owner's email ---------- */

test('reaching the ceiling emails the owner, and an ordinary call does not', async () => {
  const capped = { reserve: { data: { scope: 'day', retry_after: 900 }, error: null }, model: () => reply({}) };
  env.FEEDBACK_ALERT_TO = 'owner@example.com';
  try {
    for (const fn of Object.keys(BODIES)) assert.deepEqual((await run(fn, capped)).emails.map((e) => e.to), [['owner@example.com']], fn);
    assert.equal((await run('scan-space', { model: () => reply({}, 500) })).emails.length, 0);
  } finally { delete env.FEEDBACK_ALERT_TO; }
});

/* A one-row ai_spend_limits that applies the filters the module sends. */
function limitsTable() {
  const row = { daily_usd: '5.00', monthly_usd: '30.00', day_alerted: null, month_alerted: null };
  const admin = { from: (table) => {
    assert.equal(table, 'ai_spend_limits');
    let patch; let hits = () => true;
    const q = {
      update: (p) => { patch = p; return q; },
      or: (f) => { const [, col, day] = f.match(/^(\w+)\.is\.null,\1\.lt\.(\S+)$/); hits = () => row[col] === null || row[col] < day; return q; },
      eq: (col, v) => { hits = () => row[col] === v; return q; },
      select: () => q,
      then: (ok) => { const hit = hits(); if (hit) Object.assign(row, patch); return Promise.resolve({ data: hit ? [{ ...row }] : [], error: null }).then(ok); },
    };
    return q;
  } };
  return { row, admin };
}
const quiet = async (fn) => {
  const { error, warn } = console;
  console.error = console.warn = () => {};
  try { return await fn(); } finally { Object.assign(console, { error, warn }); }
};

test('one email per ceiling per day or month, however many visitors are turned away', async () => {
  const { admin } = limitsTable();
  const sent = [];
  const go = (scope, at) => sendSpendAlert(admin, { scope, retryAfterSeconds: 60 }, {
    apiKey: 'k', to: 'o@example.com', now: Date.parse(at), fetchFn: async (u, i) => { sent.push(JSON.parse(i.body).subject); return reply({}); },
  });
  const results = await Promise.all([1, 2, 3].map(() => go('day', '2026-12-30T10:00Z')));
  assert.deepEqual(results.sort(), ['already_sent', 'already_sent', 'sent']);
  assert.equal(await go('day', '2026-12-31T00:01Z'), 'sent');
  assert.equal(await go('month', '2026-12-31T00:02Z'), 'sent');
  assert.equal(await go('month', '2026-12-31T23:00Z'), 'already_sent');
  assert.equal(await go('month', '2027-01-01T00:01Z'), 'sent');
  assert.equal(await go('month', '2027-01-02T00:01Z'), 'already_sent');
  assert.equal(sent.length, 4);
});

test('an email that did not go out is tried again, and never throws', async () => {
  const { admin, row } = limitsTable();
  const go = (deps) => quiet(() => sendSpendAlert(admin, { scope: 'day', retryAfterSeconds: 60 }, { apiKey: 'k', to: 'o@example.com', ...deps }));
  assert.equal(await go({ to: undefined }), 'not_configured');
  assert.equal(await go({ fetchFn: async () => reply({}, 500) }), 'failed');
  assert.equal(await go({ fetchFn: async () => { throw new Error('net'); } }), 'failed');
  assert.equal(row.day_alerted, null);
  assert.equal(await go({ fetchFn: async () => reply({}) }), 'sent');
  const broken = { from: () => { throw new Error('db'); } };
  assert.equal(await quiet(() => sendSpendAlert(broken, { scope: 'day', retryAfterSeconds: 60 }, { apiKey: 'k', to: 'o' })), 'failed');
});

test('the email says which limit, when photo plans are back, and how to raise it', () => {
  const day = buildSpendAlert('day', '5.00', new Date('2026-12-27T00:00:00Z'));
  assert.equal(day.subject, 'TidyMapper: the daily AI limit of $5 is used up');
  assert.match(day.text, /paused until December 26.* 7:00\sPM Eastern/);
  assert.match(day.text, /set daily_usd = 10;/);
  assert.match(buildSpendAlert('month', '30.00', new Date()).text, /set monthly_usd = 60;/);
});

/* ---------- what the visitor reads ---------- */

test('the wait is hours within a day and a date beyond it', () => {
  const now = new Date(2026, 11, 26, 12).getTime();
  assert.equal(budgetBackText(3 * 3600, now), 'in about 3 hours');
  assert.equal(budgetBackText(6 * 86400, now), 'on January 1');
  assert.equal(budgetBackText(null, now), 'a little later');
});

test('a used-up budget is not called this person\'s limit, or a failure', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => reply({ error: 'ai_budget', scope: 'day', retryAfterSeconds: 7200 }, 429);
  try {
    for (const call of [() => analyzeSpace([], {}), () => scanSpace([], {}), () => renderAfter({}, [])]) {
      await assert.rejects(call, (e) => {
        assert.equal(e.code, 'ai_budget');
        assert.match(e.message, /AI budget is used up\. Try again in about 2 hours\.$/);
        assert.equal(renderAfterErrorMessage(e), e.message);
        return true;
      });
    }
  } finally { globalThis.fetch = realFetch; }
  const copy = analysisFailureCopy('x', { code: 'ai_budget', retryAfterSeconds: 7200 });
  assert.equal(copy.noRetry, true);
  assert.doesNotMatch(copy.heading + copy.detail, /couldn.t|failed|limit/i);
  assert.match(copy.detail, /based on your selections, not your photos/);
});
