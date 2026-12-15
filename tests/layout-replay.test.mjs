// Multi-wall (L and U) plans after validation: what the 3D view and the
// plan card show must agree with what the repairs did. The fixtures are
// synthetic raw plans for a toddler + dog home (see their `note` field);
// scripts/bench/viewer-check.mjs --all replays the same files in 3D.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validatePlan, rowHeights } from '../supabase/functions/_shared/planSchema.js';
import { inferLSide } from '../js/three/viewerOptions.js';

const DIR = new URL('./fixtures/layout-replay/', import.meta.url);
const load = (name) => JSON.parse(fs.readFileSync(new URL(`${name}.json`, DIR), 'utf8'));
const HAZARD = new Set(['chemical', 'sharp', 'pet-toxic']);

function run(name) {
  const fx = load(name);
  const res = validatePlan(structuredClone(fx.rawPlan), fx.context);
  assert.equal(res.ok, true, `${name}: ${res.errors.join('; ')}`);
  return { raw: fx.rawPlan, plan: res.value };
}

const rowOf = (plan, itemName) => plan.map.find((r) => r.items.some((i) => i.name === itemName));

for (const name of ['lshape-toddler-dog', 'walkin-u-toddler-dog']) {
  test(`${name}: a moved item is not still named in the zone it left`, () => {
    const { raw, plan } = run(name);
    for (const rawRow of raw.map) {
      for (const item of rawRow.items) {
        const now = rowOf(plan, item.name);
        assert.ok(now, `${item.name} vanished`);
        if (now.level === rawRow.level) continue;
        const left = plan.map.find((r) => r.level === rawRow.level);
        const firstWord = item.name.split(/\s+/)[0].toLowerCase();
        assert.ok(!left.zone.toLowerCase().includes(firstWord),
          `${left.level} still titled "${left.zone}" after ${item.name} moved to ${now.level}`);
      }
    }
  });

  test(`${name}: hazards end up out of a toddler's reach, kid snacks within it`, () => {
    const { plan } = run(name);
    const h = rowHeights(plan);
    for (const row of plan.map) {
      for (const item of row.items) {
        if ((item.flags || []).some((f) => HAZARD.has(f))) {
          assert.ok(h.low.get(row) >= 48, `${item.name} on ${row.level} at ${h.low.get(row)}in`);
          assert.ok(!row.items.some((i) => (i.flags || []).includes('kid-frequent')),
            `${item.name} shares ${row.level} with a kid item`);
        }
        if ((item.flags || []).includes('kid-frequent')) {
          assert.ok(h.drawn.get(row) <= 48, `${item.name} on ${row.level} drawn at ${h.drawn.get(row)}in`);
        }
      }
    }
  });

  test(`${name}: nothing heavy or glass is drawn above the eye row`, () => {
    const { plan } = run(name);
    const h = rowHeights(plan);
    for (const row of plan.map) {
      if (h.drawn.get(row) <= 60) continue;
      for (const item of row.items) {
        assert.ok(!/slow cooker|canned|bulk|mixer|glass/i.test(item.name),
          `${item.name} left on ${row.level} at ${h.drawn.get(row)}in`);
      }
    }
  });

  test(`${name}: a step that sends an item somewhere names where it now is`, () => {
    const { plan } = run(name);
    for (const step of plan.steps) {
      for (const row of plan.map) {
        for (const item of row.items) {
          const word = item.name.split(/\s+/).slice(-1)[0].toLowerCase();
          if (word.length < 4 || !step.task.toLowerCase().includes(word)) continue;
          const m = step.task.match(/\b(?:on|to|onto)\s+the\s+(.+)$/i);
          if (!m || /low shelf$/i.test(m[1]) && !/\b(left|back|right)\b/i.test(m[1])) continue;
          assert.equal(m[1].toLowerCase(), row.level.toLowerCase(), `step "${step.task}" but ${item.name} is on ${row.level}`);
        }
      }
    }
  });
}

test('an L plan with left and back rows is drawn with its run on the left', () => {
  const { plan } = run('lshape-toddler-dog');
  assert.equal(inferLSide('l-run', plan.map), 'left');
});
