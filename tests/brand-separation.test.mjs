/* TidyMapper is its own customer-facing brand. SCM Solutions LLC is the legal
   operator and stays named where the law or the reader needs it (terms,
   privacy, the dated line on each policy page, the copyright line), but no
   page links to the company site or credits it as the builder, and search
   metadata names TidyMapper. The contact
   address is TidyMapper's own everywhere a reader sees one. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const pages = readdirSync(root).filter(f => f.endsWith('.html'));
const read = f => readFileSync(new URL(f, root), 'utf8');

test('no page links to the company site or credits it as the builder', () => {
  assert.ok(pages.length >= 15, 'page list looks wrong');
  for (const f of pages) {
    const src = read(f);
    assert.doesNotMatch(src, /https?:\/\/(www\.)?scmsolutions\.org/i, `${f}: links to scmsolutions.org`);
    assert.doesNotMatch(src, /built by\s+(<a[^>]*>)?\s*SCM Solutions/i, `${f}: "built by SCM Solutions"`);
  }
});

test('structured data never names the company as publisher', () => {
  for (const f of pages) {
    for (const m of read(f).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      assert.doesNotMatch(m[1], /SCM Solutions/i, `${f}: JSON-LD names SCM Solutions`);
    }
  }
});

test('the legal operator is still disclosed where it must be', () => {
  for (const f of ['terms.html', 'privacy.html']) {
    assert.match(read(f), /SCM Solutions LLC/, `${f}: the legal operator is gone`);
  }
  assert.match(read('terms.html'), /agreement between you and SCM Solutions LLC/);
  assert.match(read('index.html'), /&copy; <span data-year>\d{4}<\/span> SCM Solutions LLC/);
});

test('the sign-in email template does not promote the company', () => {
  assert.doesNotMatch(read('supabase/templates/otp-email.html'), /built by/i);
});

test('every contact address a reader sees is the TidyMapper one', () => {
  for (const f of [...pages, 'supabase/templates/otp-email.html']) {
    assert.doesNotMatch(read(f), /contact@scmsolutions\.org/, `${f}: still shows the company address`);
  }
  const footers = pages
    .map(f => [f, read(f).match(/<footer[\s\S]*?<\/footer>/)?.[0] ?? ''])
    .filter(([, footer]) => footer.includes('mailto:'));
  assert.ok(footers.length >= 8, 'footer contact lines have gone missing');
  for (const [f, footer] of footers) {
    assert.match(footer, /mailto:contact@tidymapper\.com">contact@tidymapper\.com</, `${f}: footer address`);
  }
});
