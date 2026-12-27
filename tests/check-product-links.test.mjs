import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Exercise the real CLI, including its exit code and report handoff. Keep the
// fixture under tests so Node can resolve the project's installed parser.
function fixture(t) {
  const cwd = mkdtempSync(new URL('./.links-', import.meta.url));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, 'scripts'));
  mkdirSync(join(cwd, 'data'));
  for (const file of ['check-product-links', 'product-availability', 'retailer-offers', 'walmart-stock']) {
    copyFileSync(new URL(`../scripts/${file}.mjs`, import.meta.url), join(cwd, 'scripts', file + '.mjs'));
  }
  const products = [
    { id: 'bin', url: 'https://www.amazon.com/dp/B000000001' },
    { id: 'tray', url: 'https://www.amazon.com/dp/B000000002' },
    { id: 'holder', url: 'https://www.amazon.com/dp/B000000003', available: false },
    { id: 'basket', url: 'https://www.walmart.com/ip/123', checked: '2026-10-01' },
    { id: 'latch', url: 'https://www.walmart.com/ip/456', available: false },
  ];
  writeFileSync(join(cwd, 'data/catalog.json'), JSON.stringify({ products }));
  writeFileSync(join(cwd, 'previous.json'), JSON.stringify({ flagged: ['basket'] }));
  writeFileSync(join(cwd, 'offline.mjs'), `
    globalThis.fetch = async input => {
      const { hostname, pathname } = new URL(input);
      if (hostname === 'developer.api.walmart.com') {
        // A discontinued item invalidates its batch. Active IDs must be independent.
        if (new URL(input).searchParams.get('ids').includes('456')) return new Response('', {status: 404});
        return Response.json({ items: [{ itemId: 123, availableOnline: true }] });
      }
      if (hostname === 'www.walmart.com') {
        const page = new Response('<title>Robot or human?</title>', { headers: { 'content-type': 'text/html' } });
        return Object.defineProperty(page, 'url', { value: 'https://www.walmart.com/blocked?token=private-query#private-fragment' });
      }
      const pages = {
        // The real buy box can be beyond the old one-megabyte response cap.
        '/dp/B000000001': '<script>Currently unavailable.' + ' '.repeat(1_010_000) + '</script><div id="availability">In Stock</div>',
        '/dp/B000000002': '<div id="availability">Currently unavailable.</div>',
        '/dp/B000000003': '<p>See all buying options</p>',
      };
      return new Response(pages[pathname], { headers: { 'content-type': 'text/html' } });
    };
  `);
  return (exitCode, env = {}, previous = 'previous.json') => {
    const summary = join(cwd, 'summary.md');
    writeFileSync(summary, '');
    const run = spawnSync(process.execPath, [
      '--import', './offline.mjs', 'scripts/check-product-links.mjs', '--report=report.json', '--previous=' + previous,
    ], { cwd, env: { ...env, GITHUB_STEP_SUMMARY: summary }, encoding: 'utf8' });
    assert.equal(run.status, exitCode, run.stderr + run.stdout);
    const json = readFileSync(join(cwd, 'report.json'), 'utf8');
    const markdown = readFileSync(summary, 'utf8');
    assert.match(markdown, /latch.*blocked/);
    assert.match(markdown, /holder.*unknown/);
    assert.doesNotMatch(run.stdout, /loads fine now/);
    assert.doesNotMatch(json + markdown + run.stdout + run.stderr, /private-query|private-fragment|BEGIN PRIVATE KEY|test-consumer/);
    return JSON.parse(json);
  };
}

test('weekly checker flags only the sold-out item and fails when it repeats', t => {
  const check = fixture(t);
  const first = check(0);
  assert.deepEqual(first.results.map(r => r.verdict), ['ok', 'unavailable', 'unknown', 'blocked', 'blocked']);
  assert.equal(first.results[3].catalogChecked, '2026-10-01');
  assert.deepEqual(first.flagged, ['tray']);
  assert.deepEqual(first.unverified, ['holder', 'basket', 'latch']);
  assert.deepEqual(first.failing, []);
  assert.deepEqual(check(1, {}, 'report.json').failing, ['tray']);
  assert.deepEqual(check(0, { WALMART_CONSUMER_ID: 'test-consumer' }).unverified, first.unverified);
});

test('an API match resolves only the matching blocked Walmart page', t => {
  const check = fixture(t);
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const report = check(0, {
    WALMART_CONSUMER_ID: 'test-consumer',
    WALMART_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    WALMART_KEY_VERSION: '1',
  });
  assert.equal(report.results[3].verdict, 'ok');
  assert.match(report.results[3].reason, /Walmart API/);
  assert.equal(report.results[3].source, 'walmart-api');
  assert.deepEqual(report.unverified, ['holder', 'latch']);
});
