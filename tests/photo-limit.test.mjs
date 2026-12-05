import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAX_PHOTOS } from '../js/media.js';

/* The photos step let a user add six photos while the loading screen sent
   only five, so the sixth was dropped without a word. One constant now drives
   both; this keeps it in step with the server, which rejects a request with
   more than MAX_IMAGES and would turn a sixth or seventh photo into a 400. */
test('the client photo limit matches what analyze-space accepts', () => {
  const src = readFileSync(new URL('../supabase/functions/analyze-space/index.ts', import.meta.url), 'utf8');
  const m = src.match(/const MAX_IMAGES = (\d+);/);
  assert.ok(m, 'analyze-space declares MAX_IMAGES');
  assert.equal(MAX_PHOTOS, Number(m[1]));
});
