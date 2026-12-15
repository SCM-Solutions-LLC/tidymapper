// The scan benchmark scorer: claim identity, completeness gating, one verdict
// per claim, lineage through the normalizer, billed vs uncached cost.
// Synthetic answers only; no private photos or truth.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimsOf, verdictsFor, scoreRecord, lineage, costOf } from '../scripts/bench/scanScoreLib.mjs';
import { normalizeScan, nameKey } from '../supabase/functions/_shared/scanSchema.js';

const allowed = { setups: ['reachin'], categories: [] };
const deps = { normalizeScan, nameKey, allowed };
const truth = { groups: [{ id: 'cereal' }, { id: 'beans' }], structure: { setupOk: ['reachin'], shelfCountOk: [4] } };
const rec = (items, extra = {}) => ({
  key: 'X-r1', case: 'X', model: 'm', rep: 1, httpStatus: 200, stopReason: 'end_turn',
  costUsd: 0.01, uncachedCostUsd: 0.01, usage: {},
  rawScan: { seenSetup: 'reachin', shelfCount: 4, containers: [], categories: [], items }, ...extra,
});

test('two entries with one name in two places are two claims', () => {
  const c = claimsOf({ items: [{ name: 'Cereal', shelf: 1 }, { name: 'Cereal', shelf: 3 }, { name: 'Cereal', shelf: 3 }] });
  assert.deepEqual(c.map((x) => x.id), ['Cereal@-/1', 'Cereal@-/3', 'Cereal@-/3#2']);
});

test('a claim the review never judged blocks strict precision instead of passing', () => {
  const r = scoreRecord(rec([{ name: 'Cereal', shelf: 1 }, { name: 'Mystery box', shelf: 2 }]),
    truth, { recognized: { cereal: ['Cereal'] } }, deps);
  assert.equal(r.status, 'BLOCKED');
  assert.equal(r.raw.precisionStatus, 'BLOCKED');
  assert.equal(r.raw.precision, null, 'no strict number while a claim is unjudged');
  assert.equal(r.raw.provisionalPrecision, 1, 'the provisional figure is still shown, labelled');
  assert.match(r.reasons[0], /Mystery box@-\/2/);
});

test('with every claim judged, precision is scored', () => {
  const r = scoreRecord(rec([{ name: 'Cereal', shelf: 1 }, { name: 'Mystery box', shelf: 2 }]),
    truth, { recognized: { cereal: ['Cereal'] }, fp: { 'Mystery box': 'not in photo' } }, deps);
  assert.equal(r.status, 'SCORED');
  assert.equal(r.raw.precision, 0.5);
  assert.equal(r.raw.recall, 0.5);
  assert.deepEqual(r.raw.missed, ['beans']);
});

test('a claim given two verdicts blocks the run instead of being subtracted twice', () => {
  const r = scoreRecord(rec([{ name: 'Cheerios', shelf: 1 }]), truth,
    { fp: { Cheerios: 'misread' }, duplicates: { Cheerios: 'twice' } }, deps);
  assert.equal(r.status, 'BLOCKED');
  assert.match(r.reasons.join(), /two verdicts for Cheerios@-\/1: fp and duplicate/);
});

test('a bare name that matches two claims must be written as an id', () => {
  const raw = claimsOf({ items: [{ name: 'Cereal', shelf: 1 }, { name: 'Cereal', shelf: 3 }] });
  const v = verdictsFor(raw, { fp: { Cereal: 'x' } });
  assert.match(v.errors[0], /matches 2 claims/);
  const ok = verdictsFor(raw, { verdicts: { 'Cereal@-/1': 'supported', 'Cereal@-/3': 'fp' } });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.verdict.get('Cereal@-/3'), 'fp');
});

test('a review naming a claim the answer never made is an error', () => {
  const v = verdictsFor(claimsOf({ items: [{ name: 'Cereal', shelf: 1 }] }), { fp: { Ceral: 'typo' } });
  assert.match(v.errors[0], /"Ceral" is not a claim/);
});

test('evidence follows a claim the normalizer merged under another name', () => {
  // Same shelf, two names for one thing: normalizeScan keeps the first name
  // and records the second in seenAs. The review cited the second.
  const r = scoreRecord(rec([{ name: 'Black beans (cans)', shelf: 2 }, { name: 'Canned black beans', shelf: 2 }]),
    truth, { recognized: { beans: ['Canned black beans'] }, supported: ['Black beans (cans)'] }, deps);
  assert.equal(r.validated.claims, 1, 'merged to one entry');
  assert.equal(r.validated.recall, 0.5, 'the merged entry still evidences beans');
  assert.deepEqual(r.validated.droppedRawClaims, []);
});

test('a duplicate the normalizer merged away no longer counts against the validated stage', () => {
  const r = scoreRecord(rec([{ name: 'Cereal boxes', shelf: 1 }, { name: 'Cereal box', shelf: 1 }]),
    truth, { recognized: { cereal: ['Cereal boxes'] }, duplicates: { 'Cereal box': 'same boxes' } }, deps);
  assert.equal(r.raw.duplicates, 1);
  assert.equal(r.validated.duplicates, 0);
  assert.equal(r.validated.precision, 1);
});

test('lineage keeps two shelves apart', () => {
  const raw = claimsOf({ items: [{ name: 'Cereal', shelf: 1 }, { name: 'Cereal', shelf: 3 }] });
  const lin = lineage(raw, normalizeScan({ items: [{ name: 'Cereal', shelf: 1 }, { name: 'Cereal', shelf: 3 }], shelfCount: 4 }, allowed), nameKey);
  assert.deepEqual(lin.entries.map((e) => e.sources), [['Cereal@-/1'], ['Cereal@-/3']]);
});

test('a run with no answer is BLOCKED with its reason, not scored as zero', () => {
  const r = scoreRecord(rec([], { rawScan: null, httpStatus: 200, stopReason: 'max_tokens' }), truth, {}, deps);
  assert.equal(r.status, 'BLOCKED');
  assert.match(r.reasons[0], /max_tokens/);
  assert.equal(scoreRecord(rec([]), null, {}, deps).reasons[0], 'no truth for this case');
  assert.equal(scoreRecord(rec([]), truth, undefined, deps).reasons[0], 'no semantic review');
});

test('billed and uncached cost are both reported, and a cache hit is named', () => {
  assert.deepEqual(costOf({ costUsd: 0.004, uncachedCostUsd: 0.01, usage: { cache_read_input_tokens: 900 } }),
    { billedUsd: 0.004, uncachedUsd: 0.01, cacheHit: true });
  assert.deepEqual(costOf({ costUsd: 0.01, usage: {} }), { billedUsd: 0.01, uncachedUsd: 0.01, cacheHit: false });
});
