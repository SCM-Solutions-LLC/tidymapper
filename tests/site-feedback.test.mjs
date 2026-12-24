import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { submitSiteFeedback } from '../js/db.js';
import { sendFeedbackAlert, MAX_ALERTS_PER_DAY } from '../supabase/functions/_shared/feedbackAlert.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const fn = read('supabase/functions/submit-form/index.ts');
const site = fn.slice(fn.indexOf("if (kind === 'site')"), fn.lastIndexOf("admin.from('feedback')"));

test('a site note is sent as its own kind and resolves only on confirmation', async () => {
  const calls = [];
  await submitSiteFeedback({ comments: 'Stuck on step 4' }, async (p) => { calls.push(p); return { ok: true }; });
  assert.deepEqual(calls, [{ kind: 'site', comments: 'Stuck on step 4' }]);
  await assert.rejects(() => submitSiteFeedback({}, async () => null), (e) => e.code === 'unconfirmed');
});

/* Merging deploys the function; the migration is applied by hand. If the two
   ever land out of order, only the new form may fail. */
test('the new columns are written by site notes only, and a migration adds each', () => {
  const plan = fn.slice(fn.lastIndexOf("admin.from('feedback')"));
  const sql = read('supabase/migrations/20261223233229_site_feedback.sql');
  for (const col of ['topic', 'page', 'reply_email']) {
    assert.match(site, new RegExp(`${col}:`), `site notes do not write ${col}`);
    assert.doesNotMatch(plan, new RegExp(`${col}:`), `plan feedback writes ${col}`);
    assert.match(sql, new RegExp(`add column ${col} text`), `no migration adds ${col}`);
  }
  assert.match(site, /user_id: caller\.userId/);
});

test('the form and the function agree on what an email address is', () => {
  const rule = fn.match(/const EMAIL_RE = \/(.+)\/;/)[1];
  assert.ok(read('js/screens/siteFeedback.js').includes(`/${rule}/.test(email)`));
});

test('every page with a footer has a way to give feedback', () => {
  const pages = readdirSync(new URL('..', import.meta.url)).filter((f) => f.endsWith('.html'));
  for (const file of pages) {
    const want = file === 'index.html' ? 'onclick="openSiteFeedback()"' : `index.html?feedback=${file.replace('.html', '')}"`;
    assert.ok(read(file).split('<footer')[1]?.includes(want), `${file}: no feedback link in the footer`);
  }
});

/* ---------- The owner's email alert ---------- */
const note = { topic: 'An idea\nBcc: x@y.co', comments: 'Add shoes.', page: 'space', reply_email: 'v@example.com' };
async function alert(over = {}, status = 200, n = note) {
  const sent = [];
  const result = await sendFeedbackAlert(n, {
    apiKey: 'k', to: 'owner@example.com', countToday: async () => 1,
    fetchFn: async (url, init) => { sent.push({ url, init, body: JSON.parse(init.body) }); return new Response('{}', { status }); },
    ...over,
  });
  return { result, sent };
}

test('a note is emailed to the owner, and a reply goes to the visitor', async () => {
  const { result, sent } = await alert();
  assert.equal(result, 'sent');
  assert.equal(sent[0].url, 'https://api.resend.com/emails');
  const { to, reply_to, subject, text } = sent[0].body;
  assert.deepEqual([to, reply_to], [['owner@example.com'], ['v@example.com']]);
  assert.doesNotMatch(subject, /\n/);
  assert.match(text, /Add shoes\.[\s\S]*Page: space/);
  const anon = await alert({}, 200, { ...note, reply_email: null });
  assert.equal('reply_to' in anon.sent[0].body, false);
});

test('alerts stop at the daily ceiling, and the last one says so', async () => {
  const last = await alert({ countToday: async () => MAX_ALERTS_PER_DAY });
  assert.match(last.sent[0].body.text, /alerts pause here/);
  const over = await alert({ countToday: async () => MAX_ALERTS_PER_DAY + 1 });
  assert.deepEqual([over.result, over.sent.length], ['capped', 0]);
});

test('an alert that cannot be sent never throws', async () => {
  assert.equal((await alert({ apiKey: undefined })).result, 'not_configured');
  assert.equal((await alert({ to: '' })).result, 'not_configured');
  assert.equal((await alert({}, 422)).result, 'failed');
  const uncounted = await alert({ countToday: async () => { throw new Error('db'); } });
  assert.deepEqual([uncounted.result, uncounted.sent.length], ['failed', 0]);
  assert.equal((await alert({ fetchFn: async () => { throw new Error('net'); } })).result, 'failed');
});

test('the alert waits for the row and does not hold up the answer', () => {
  assert.ok(site.indexOf('EdgeRuntime.waitUntil(sendFeedbackAlert(') > site.indexOf(".insert({ user_id: caller.userId, ...note })"));
  assert.doesNotMatch(site, /await sendFeedbackAlert/);
});
