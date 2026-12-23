import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { submitSiteFeedback } from '../js/db.js';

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
  const sql = read('supabase/migrations/20261223233000_site_feedback.sql');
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
