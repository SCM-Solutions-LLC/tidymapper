import { test, expect } from 'playwright/test';
import { validatePlan } from '../../supabase/functions/_shared/planSchema.js';
import { PLAN_1218, SCAN_1218 } from '../fixtures/fridge-1216.mjs';

/* Adding a thing by name in the wall view (js/itemLibrary.js, js/wallView.js
   `own`, js/screens/viewer3d.js). Saawan, 12-18: things come from the photo
   scan, "a ready-made library", or the user "typing their own". A name is
   picked or typed, then a shelf is tapped; the thing is moved, binned,
   saved and removed like any other. */

async function openFridge(page) {
  const served = validatePlan(structuredClone(PLAN_1218), { scan: SCAN_1218 });
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof window.openPlanView === 'function');
  await page.evaluate(async (plan) => {
    const [{ normalizeAi }, { state }] = await Promise.all([import('/js/plan.js'), import('/js/state.js')]);
    state.space = 'fridge'; state.setup = 'frenchdoor'; state.dims = null;
    state.ai = normalizeAi(plan);
    await window.openPlanView();
  }, served.value);
  await page.locator('#v3d-wall[data-layout="fridge"]').waitFor({ state: 'attached', timeout: 20_000 });
  await page.locator('#v3d-wall').scrollIntoViewIfNeeded();
}

/* A tap just over the edge of the top shelf, which has room. */
async function tapShelf(page, key = '0') {
  const tag = await page.locator(`.wv-zone[data-shelf-index="${key}"]`).boundingBox();
  const wall = await page.locator('#v3d-wall .wv-stage').boundingBox();
  await page.mouse.click(wall.x + wall.width / 2, tag.y - 12);
}

test('a thing picked from the list goes on the shelf that is tapped, drawn as what it is', async ({ page }) => {
  await openFridge(page);
  const before = await page.locator('.wv-item').count();
  await page.locator('#v3d-own-btn').click();
  await expect(page.locator('#v3d-own')).toBeVisible();
  // The fridge's own list, not the pantry's.
  await expect(page.locator('#v3d-own-list [data-own-name="Milk"]')).toBeVisible();
  await expect(page.locator('#v3d-own-list [data-own-name="Cereal"]')).toHaveCount(0);
  await page.locator('#v3d-own-list [data-own-name="Milk"]').click();
  await expect(page.locator('#v3d-own')).toBeHidden();
  await expect(page.locator('#v3d-place')).toContainText('Milk');
  await tapShelf(page);
  await expect(page.locator('.wv-item')).toHaveCount(before + 1);
  const milk = await page.evaluate(() => { const i = window.__v3dView.items.find((q) => q.own); return { name: i.name, kind: i.kind, sk: i.sk, id: i.id }; });
  expect(milk).toMatchObject({ name: 'Milk', kind: 'bottle', sk: '0', id: 'own~1' });
  await expect(page.locator('#v3d-save')).toBeEnabled();
});

test('a typed name is added, goes into a bin, survives the 3D view and a save, and can be removed', async ({ page }) => {
  await openFridge(page);
  await page.locator('#v3d-own-btn').click();
  await page.locator('#v3d-own-name').fill('  Kids   yogurt tubes ');
  await page.locator('#v3d-own-form button[type="submit"]').click();
  await tapShelf(page);
  const id = await page.evaluate(() => window.__v3dView.items.find((q) => q.own).id);
  await expect(page.locator(`.wv-item[data-item-id="${id}"]`)).toHaveAttribute('aria-label', /^Kids yogurt tubes,/);
  // Into a bin on the same shelf.
  const put = await page.evaluate((q) => { const v = window.__v3dView; const b = v.bin.add(v.surfaces.find((s) => s.key === '0')); return v.bin.put(q, b.id); }, id);
  expect(put).toBe(true);
  // Through the 3D view and back: still there, still in its bin.
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-canvas[data-layout]').waitFor({ state: 'attached', timeout: 30_000 });
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-wall[data-layout="fridge"]').waitFor({ state: 'attached', timeout: 20_000 });
  expect(await page.evaluate((q) => window.__v3dView.items.find((i) => i.id === q)?.sk, id)).toBe('in:bin~1');
  await page.evaluate(() => window.__v3dView._select(window.__v3dView.items.find((i) => i.container)));
  await page.locator('#v3d-save').click();
  await expect(page.locator('#toast')).toContainText('Arrangement saved');
  const saved = await page.evaluate(async () => (await import('/js/state.js')).state.arrangement);
  expect(saved.extras).toEqual([{ id, name: 'Kids yogurt tubes', size: 'm' }]);
  expect(saved.placements.find((p) => p.itemId === id).spot).toBe('in:bin~1');
  // Out of the bin, then removed from its move bar.
  await page.locator('#v3d-bin-in .v3d-bin-chip').click();
  await page.locator(`.wv-item[data-item-id="${id}"]`).click();
  await expect(page.locator('#v3d-move [data-move="remove"]')).toBeVisible();
  await page.locator('#v3d-move [data-move="remove"]').click();
  await expect(page.locator(`.wv-item[data-item-id="${id}"]`)).toHaveCount(0);
  expect(await page.evaluate(() => window.__v3dView.extras())).toEqual([]);
});

test('a thing from the plan has no Remove on its move bar', async ({ page }) => {
  await openFridge(page);
  await page.evaluate(() => { const v = window.__v3dView; v._select(v.items.find((i) => !i.own && !i.container)); });
  await expect(page.locator('#v3d-move')).toBeVisible();
  await expect(page.locator('#v3d-move [data-move="remove"]')).toBeHidden();
});
