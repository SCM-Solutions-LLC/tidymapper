// How analyze-space and scan-space read a model answer, and what a retry
// after an unreadable one says. No network: replies are built by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readModelReply, retryTurns } from '../supabase/functions/_shared/modelReply.js';

const reply = (text, stop = 'end_turn') => ({ content: [{ type: 'text', text }], stop_reason: stop });
const src = (name) => fs.readFileSync(new URL(`../supabase/functions/${name}/index.ts`, import.meta.url), 'utf8');

test('a whole answer parses, fences and all', () => {
  const r = readModelReply(reply('```json\n{"a":1,"b":{"c":2}}\n```'));
  assert.equal(r.ok, true);
  assert.deepEqual(r.json, { a: 1, b: { c: 2 } });
});

test('a cut-off answer is named truncated even when an inner object closes', () => {
  // '{"map":[{"a":1}' has a } from the inner object: the old reader sliced to
  // it and called the result unparseable, hiding that the limit was hit.
  const r = readModelReply(reply('{"map":[{"a":1},{"b":2}', 'max_tokens'));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'truncated');
  assert.equal(r.text, '{"map":[{"a":1},{"b":2}');
});

test('a cut-off answer that happens to parse is still truncated, not accepted', () => {
  const r = readModelReply(reply('{"a":1}', 'max_tokens'));
  assert.equal(r.error, 'truncated');
});

test('a refusal is refused, before any JSON search', () => {
  assert.equal(readModelReply(reply('I can\'t help with that. {"x":1}', 'refusal')).error, 'refused');
  assert.equal(readModelReply({ content: [], stop_reason: 'refusal' }).error, 'refused');
});

test('no JSON and broken JSON keep their own names', () => {
  assert.equal(readModelReply(reply('Sorry, no plan.')).error, 'no_json_in_response');
  assert.equal(readModelReply(reply('{"a":1,}')).error, 'unparseable_json');
  assert.equal(readModelReply(null).error, 'no_json_in_response');
});

test('a retry after a cut-off answer asks for a shorter whole answer', () => {
  const turns = retryTurns('truncated', '{"map":[');
  assert.deepEqual(turns.map((t) => t.role), ['assistant', 'user']);
  assert.equal(turns[0].content, '{"map":[', 'the model sees what it actually said');
  assert.match(turns[1].content, /cut off/);
  assert.match(turns[1].content, /shorter/);
  assert.doesNotMatch(turns[1].content, /not a single valid JSON/);
});

test('a retry after bad JSON shows the whole answer, not its last 200 characters', () => {
  const long = '{"summary":"' + 'x'.repeat(500) + '",}';
  const turns = retryTurns('unparseable_json', long);
  assert.equal(turns[0].content, long);
  assert.match(turns[1].content, /not a single valid JSON object/);
  assert.equal(retryTurns('no_json_in_response', '')[0].content, '(empty response)');
});

test('analyze-space retries with the shared turns, built from the raw answer', () => {
  const fn = src('analyze-space');
  assert.match(fn, /retryTurns\(result\.error, result\.rawText/);
  assert.doesNotMatch(fn, /content: result\.detail/, 'the retry must not show the model an error message as its own answer');
});

test('scan-space names a cut-off scan and refunds it, but not a refusal', () => {
  const fn = src('scan-space');
  assert.match(fn, /readModelReply\(data\)/);
  assert.match(fn, /if \(reply\.error !== 'refused'\) await refundUsage/);
  assert.match(fn, /json\(req, 502, \{ error: reply\.error \}\)/);
});
