import { test, expect } from './fixtures.mjs';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/* The setup card seeds a default size so the measure step has numbers to
   show. Those defaults went to the analysis as "User-measured dimensions",
   so the model never sized the space from the photos, and the 3D view said
   "Built from your measurements" to someone who measured nothing. A size the
   user did not type now stays out of the request, and the drawing says its
   size was estimated from the photos. Driven with a real analysis response
   (tests/fixtures/photo-sensitivity). */

const FIX = (f) => fileURLToPath(new URL(`../fixtures/photo-sensitivity/${f}`, import.meta.url));

async function build(page, { typeDims, photo = 'messy' }) {
  const RESPONSE = fs.readFileSync(FIX(`${photo}-response.json`), 'utf8');
  const sent = [];
  await page.route('**/functions/v1/analyze-space', async (route) => {
    sent.push(JSON.parse(route.request().postData() || '{}'));
    await route.fulfill({ status: 200, contentType: 'application/json', body: RESPONSE });
  });
  await page.goto('/index.html');
  await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (_) {} });
  await page.goto('/index.html');
  await page.locator('#screen-landing .btn-primary').first().click();
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  await page.locator('#flow-next').click();          // space → photos
  await page.setInputFiles('#photo-input', FIX(`${photo}.jpg`));
  await page.locator('#photo-tiles .wz-photo').first().waitFor();
  await page.locator('#flow-next').click();          // photos → setup, left on the preselected card
  await page.locator('#flow-next').click();          // setup → measure
  if (typeDims) {
    await page.fill('#m-num-w', '4');
    await page.fill('#m-num-h', '7');
    await page.fill('#m-num-d', '1.5');
  }
  for (let i = 0; i < 8 && !(await page.locator('#screen-review.active').count()); i++) {
    await page.locator('#flow-next').click();
  }
  await page.locator('#screen-review.active').waitFor();
  await page.locator('#flow-next').click();          // review → build
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
  await page.evaluate(() => window.openViewer3d());
  await page.locator('#v3d-canvas[data-layout]').waitFor({ state: 'attached', timeout: 20_000 });
  return sent;
}

test('a size nobody typed is not sent as a measurement, and the 3D view is drawn at the photo\'s size', async ({ page }) => {
  const sent = await build(page, { typeDims: false });
  expect(sent).toHaveLength(1);
  expect(sent[0].context.dims).toBeNull();
  const status = page.locator('#v3d-status');
  await expect(status).toContainText('Dimensions are estimated from your photos.');
  await expect(status).not.toContainText('Built from your measurements');
  const geo = await page.evaluate(async () => { const { state } = await import('/js/state.js'); return state.ai.geometry; });
  expect([geo.width, geo.height, geo.depth]).toEqual([36, 84, 16]);   // the analysis's estimate
  expect(geo.estimated).toBe(true);
  // The floor row stands on the floor (the response put it at 0.78).
  expect(geo.shelfYFracs.at(-1)).toBe(0.92);
});

test('a size the user typed is sent as their measurement and the drawing says so', async ({ page }) => {
  const sent = await build(page, { typeDims: true });
  expect(sent[0].context.dims).toMatchObject({ w_in: 48, h_in: 84, d_in: 18, measured: true });
  await expect(page.locator('#v3d-status')).toContainText('Built from your measurements: 48″w × 84″h × 18″d');
});

/* The reach-in pantry's template has no floor, so the honesty pass renames
   the photo's "Floor level" to "Lowest level" and gives it a shelf surface.
   The floor is seated before that, while the model's word still says so. */
test('a floor row survives the reach-in rename and stands on the floor', async ({ page }) => {
  await build(page, { typeDims: false, photo: 'crop' });
  const geo = await page.evaluate(async () => { const { state } = await import('/js/state.js'); return state.ai.geometry; });
  expect(geo.shelfYFracs).toEqual([0.02, 0.46, 0.92]);
});
