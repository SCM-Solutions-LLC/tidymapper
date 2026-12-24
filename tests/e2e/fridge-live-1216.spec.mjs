import { test, expect } from './fixtures.mjs';
import { fileURLToPath } from 'node:url';
import { validatePlan } from '../../supabase/functions/_shared/planSchema.js';
import { PLAN_1216, SCAN_1216 } from '../fixtures/fridge-1216.mjs';

/* The live French-door run of 2026-12-16, walked end to end with its real
   photo read and the plan the server would now return for it (the validator
   applied, as analyze-space applies it). The unit tests in
   tests/fridge-live-1216.test.mjs hold each fix; this one checks what the
   reader sees: the size step, the freezer ask, one card per door rack with
   both doors present, and no frozen or duplicate item left on a rack. */

const PHOTO = fileURLToPath(new URL('../../assets/photos/ex-cab-before.webp', import.meta.url));

test('a French-door fridge read as 5 levels gets 5 door racks on two doors, once each', async ({ page }) => {
  const served = validatePlan(structuredClone(PLAN_1216), { scan: SCAN_1216 });
  expect(served.ok, served.errors.join('; ')).toBe(true);
  await page.route('**/functions/v1/scan-space', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ scan: SCAN_1216, model: 'test', requestId: 't' }),
  }));
  await page.route('**/functions/v1/analyze-space', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ plan: served.value, model: 'test', requestId: 't' }),
  }));

  await page.goto('/index.html');
  await page.locator('#screen-landing .btn-primary').first().click();
  await page.locator('#space-cards .room-card', { hasText: 'Fridge' }).first().click();
  await page.locator('#flow-next').click();
  await page.setInputFiles('#photo-input', PHOTO);
  await expect(page.locator('#photo-detected')).toBeVisible();
  await page.locator('#flow-next').click();                       // → setup
  await page.locator('#flow-next').click();                       // → measure
  // The read measured the 40in compartment; the card's 5'9" stands instead.
  await expect(page.locator('#m-num-h')).toHaveValue('5.75');
  await page.locator('#flow-next').click();                       // → household
  await page.locator('#flow-next').click();                       // → contents
  await expect(page.locator('#contents-freezer')).toBeVisible();
  await expect(page.locator('#contents-owned')).not.toContainText(/door|drawer organizer/i);
  await page.locator('#flow-next').click();                       // → goals
  await page.locator('#goal-list .wz-goal').first().click();
  for (let i = 0; i < 4; i++) await page.locator('#flow-next').click();   // goals → review
  await page.locator('#flow-next').click();                       // review → build
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });

  const state = await page.evaluate(async () => (await import('/js/state.js')).state.ai);
  expect(state.map.map((r) => r.shelfIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  expect(state.layout.sections.map((s) => s.id)).toContain('right-door');
  const text = await page.locator('#screen-results').innerText();
  for (const rack of ['Left door: top rack', 'Left door: middle rack', 'Left door: bottom rack', 'Right door: middle rack', 'Right door: bottom rack']) {
    // One row under its door's own heading, which already says which door. Before the fix each of the five was printed five times.
    const [door, bin] = rack.split(': ');
    const part = page.locator('#res-map .unit-part', { has: page.getByRole('heading', { name: door, exact: true }) });
    await expect(part.locator('.lv', { hasText: new RegExp(`^${bin}`, 'i') }), `${rack} on the page, once`).toHaveCount(1);
    // And at most one step that names it.
    expect(text.split(rack).length - 1, `${rack} is not repeated per rack`).toBeLessThanOrEqual(1);
  }
  expect((text.match(/Butter/g) || []).length, 'butter is not repeated on every rack').toBeLessThanOrEqual(2);
  expect(text).not.toMatch(/ice cream or dessert box.*top shelf/i);
  expect(text).not.toMatch(/raw meat/i);
  await page.screenshot({ path: test.info().outputPath('results.png'), fullPage: true });

  await page.evaluate(() => window.openViewer3d());
  await page.locator('#v3d-canvas[data-layout]').waitFor({ state: 'attached', timeout: 20_000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: test.info().outputPath('3d.png') });
});
