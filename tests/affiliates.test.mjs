import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AFFILIATES, withAffiliate, affiliateRel, affiliatesConfigured,
  affiliateDisclosure, AMAZON_ASSOCIATE_STATEMENT,
} from '../js/affiliates.js';

/* The affiliate switch is the retailer IDs in js/affiliates.js, nothing else.
   These pin both states: shipped empty, the site must claim nothing (plain
   links, no disclosure); filled in, every paid link must be marked sponsored
   and disclosed, with Amazon's exact sentence whenever Amazon is on. */

const AMAZON = 'https://www.amazon.com/dp/B000TEST';
const TARGET = 'https://www.target.com/p/-/A-1';

/* Run fn with some entries filled in, then put the shipped config back. */
function withConfig(patch, fn){
  const saved = structuredClone(AFFILIATES);
  try{ for(const [k, v] of Object.entries(patch)) AFFILIATES[k] = v; fn(); }
  finally{ for(const k of Object.keys(AFFILIATES)) AFFILIATES[k] = saved[k]; }
}

test('the site ships with every program off', () => {
  assert.equal(affiliatesConfigured(), false, 'an affiliate ID is committed; apply at go-live, not before');
  assert.equal(affiliateDisclosure(), '');
  assert.equal(withAffiliate(AMAZON, 'Amazon'), AMAZON);
  assert.equal(affiliateRel('Amazon'), 'noopener');
});

test('Amazon on: tagged link, sponsored rel, and the exact Associates sentence', () => {
  withConfig({ Amazon: { param: 'tag', value: 'tidymap-20' } }, () => {
    assert.equal(new URL(withAffiliate(AMAZON, 'Amazon')).searchParams.get('tag'), 'tidymap-20');
    assert.equal(affiliateRel('Amazon'), 'noopener sponsored nofollow');
    assert.equal(affiliateRel('Target'), 'noopener', 'a retailer without a program is not a paid link');
    assert.ok(affiliateDisclosure().includes('As an Amazon Associate I earn from qualifying purchases.'));
  });
  assert.equal(AMAZON_ASSOCIATE_STATEMENT, 'As an Amazon Associate I earn from qualifying purchases.',
    "Amazon's Operating Agreement requires this sentence word for word");
});

test('a non-Amazon program discloses without claiming to be an Amazon Associate', () => {
  withConfig({ Target: { wrap: 'https://goto.target.com/c/1/2/3?u={url}' } }, () => {
    assert.equal(withAffiliate(TARGET, 'Target'), `https://goto.target.com/c/1/2/3?u=${encodeURIComponent(TARGET)}`);
    assert.equal(affiliateRel('Target'), 'noopener sponsored nofollow');
    const d = affiliateDisclosure();
    assert.match(d, /commission/);
    assert.ok(!d.includes('Amazon'), d);
  });
});
