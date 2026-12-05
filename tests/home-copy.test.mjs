import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AREAS, ROOMS } from '../js/wizard-data.js';

// Two things a paid tester caught on the home page on 2026-12-05, pinned so
// they cannot come back quietly.

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../css/landing.css', import.meta.url), 'utf8');
const spaces = html.slice(html.indexOf('id="spaces"'), html.indexOf('id="product"'));

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen'];

test('the space count on the home page matches the planner', () => {
  const sub = spaces.match(/<p class="sec-sub">(\w+) spaces across (\w+) rooms/i);
  assert.ok(sub, 'the Spaces intro states a count');
  const areas = ROOMS.reduce((n, r) => n + (AREAS[r.id] || []).length, 0);
  assert.equal(WORDS.indexOf(sub[1].toLowerCase()), areas, `says "${sub[1]}", the planner has ${areas}`);
  assert.equal(WORDS.indexOf(sub[2].toLowerCase()), ROOMS.length, `says "${sub[2]}" rooms`);
});

test('no other list in the Spaces section reads as a list of spaces', () => {
  // The line under the cards named nine setups in one run ("cabinet, reach-in,
  // walk-in, ... or workbench") right under "Ten spaces", and was read as a
  // short list of the spaces. Any comma run of four or more there is a list.
  const foot = spaces.match(/<p class="space-foot">([^<]*)<\/p>/);
  assert.ok(foot, 'the Spaces footnote exists');
  assert.ok(foot[1].split(',').length < 4, `footnote lists things: "${foot[1]}"`);
});

test('a link inside a sentence can wrap with the sentence', () => {
  // An inline-block, or any <button>, cannot break across lines: a long one
  // jumped whole to the next line and left a gap where the link should be.
  for (const p of html.match(/<p\b[^>]*>(?:(?!<\/p>)[\s\S])*<\/p>/g)) {
    if (!/<button[^>]*class="[^"]*home-link/.test(p)) continue;
    // A button alone in its paragraph ("Resend code") has no sentence to break.
    const words = p.replace(/<button[\s\S]*?<\/button>/g, '').replace(/<[^>]+>/g, '').trim();
    assert.equal(words, '', `button in a sentence: ${p.slice(0, 120)}`);
  }
  const rule = css.match(/\n\.home-link\{([^}]*)\}/);
  assert.ok(rule, '.home-link rule found');
  assert.match(rule[1], /display:inline;/);
});

test('the sign-up thanks reads whole before the address is filled in', () => {
  const done = html.match(/<p class="signup-done[^"]*"[^>]*>([\s\S]*?)<\/p>/);
  assert.ok(done);
  assert.match(done[1], /<strong data-invite-email>[^<]+<\/strong>/, 'the slot has fallback text, not "write to ."');
});
