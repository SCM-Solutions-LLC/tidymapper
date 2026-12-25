import { test, expect, devices } from 'playwright/test';
import { expandChapters, openViewer, restockSingleBin } from './helpers.mjs';

/* The inventory (Saawan, 12-11: "choose from an inventory to add products to
   the areas"): the catalog's real products for the space, a bare type only
   where the catalog has none, then a tap on the shelf the pick is for. It is
   the same purchase as the Adjust tab's add control, so the same promises
   hold: on the list, in the cost, and marked as the user's own. */

async function openPlan(page) {
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'View a sample plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
  await expect(page.locator('#res-upgrades .prod').first()).toBeAttached({ timeout: 15_000 });
}

/** The centre on screen of an item that sits on the named level. */
const shelfPoint = (page, level) => page.evaluate((lv) => {
  const v = window.__v3dView;
  const r = v.renderer.domElement.getBoundingClientRect();
  const s = (v.surfaces || v.shelves).find((x) => x.row && (x.row.lv || '').toLowerCase() === lv);
  const m = v.items.find((i) => i.userData.shelfIndex === s.index);
  const p = m.position.clone().project(v.camera);
  return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
}, level);

for (const device of [null, 'iPhone 13', 'iPad (gen 7)']) {
  test.describe(device ? `by touch on ${device}` : 'with a mouse', () => {
    if (device) {
      const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices[device];
      test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });
    }

    test('a product picked from the inventory and tapped onto a shelf reaches the list as that product', async ({ page }) => {
      // Two clear bins that both fit the shelf, or the second tap asks first.
      await restockSingleBin(page);
      await openPlan(page);
      const before = await page.locator('#res-upgrades .prod').count();
      await openViewer(page, { sample: false });
      await page.locator('#v3d-canvas').scrollIntoViewIfNeeded();

      await page.locator('#v3d-inv-btn').click();
      await expect(page.locator('#v3d-inv')).toBeVisible();
      // Every product is listed once, and no type appears as a bare type beside its products.
      const ids = await page.locator('.v3d-inv-card[data-product]').evaluateAll((els) => els.map((e) => e.dataset.product));
      expect(ids.length).toBeGreaterThan(10);
      expect(new Set(ids).size).toBe(ids.length);
      const generic = await page.locator('.v3d-inv-card:not([data-product])').evaluateAll((els) => els.map((e) => e.dataset.type));
      const withProducts = await page.locator('.v3d-inv-card[data-product]').evaluateAll((els) => els.map((e) => e.dataset.type));
      expect(generic.filter((t) => withProducts.includes(t))).toEqual([]);

      // The last clear bin, not the first: the first is the one the list would
      // have picked by itself, so only the last shows the pick was kept.
      const card = page.locator('.v3d-inv-card[data-type="clear-bin"][data-product]').last();
      const pickedId = await card.getAttribute('data-product');
      const name = (await card.locator('strong').textContent()).trim();
      await card.click();
      await expect(page.locator('#v3d-inv')).toBeHidden();
      await expect(page.locator('#v3d-place')).toBeVisible();
      await expect(page.locator('#v3d-place-text')).toContainText('clear bin');

      const at = await shelfPoint(page, 'lower shelf');
      if (device) await page.touchscreen.tap(at.x, at.y);
      else await page.mouse.click(at.x, at.y);
      await expect(page.locator('#v3d-place')).toBeHidden();

      // Read back through normalizeAi: what a saved plan keeps of it.
      const need = await page.evaluate(async () => {
        const { normalizeAi } = await import('/js/plan.js');
        const { state } = await import('/js/state.js');
        const needs = normalizeAi(state.ai).productNeeds;
        return needs[needs.length - 1];
      });
      expect(need.addedByUser).toBe(true);
      expect(need.targetZone).toBe('Lower shelf');
      expect(need.pickedProductId).toBe(pickedId);

      /* A second clear bin, the first on the tray this time. Two picks of one
         type for one shelf: left to itself the list gives both rows the same
         best match, so two different products on it is the pick being kept. */
      await page.locator('#v3d-inv-btn').click();
      const other = page.locator('.v3d-inv-card[data-type="clear-bin"][data-product]').first();
      const otherId = await other.getAttribute('data-product');
      expect(otherId).not.toBe(pickedId);
      await other.click();
      const again = await shelfPoint(page, 'lower shelf');
      if (device) await page.touchscreen.tap(again.x, again.y);
      else await page.mouse.click(again.x, again.y);
      await expect(page.locator('#v3d-place')).toBeHidden();
      const rows = await page.evaluate(async () => (await import('/js/state.js')).state.shopping.slice(-2).map((r) => r.productId));
      expect(rows).toEqual([pickedId, otherId]);

      await page.evaluate(() => window.go('results'));
      await expandChapters(page);
      await expect(page.locator('#res-upgrades .prod')).toHaveCount(before + 2);
      await expect(page.locator('#res-upgrades')).toContainText(name.slice(0, 24));
    });
  });
}

test('Cancel leaves the plan alone and gives the drawing back', async ({ page }) => {
  await openPlan(page);
  await openViewer(page, { sample: false });
  const count = () => page.evaluate(async () => (await import('/js/state.js')).state.ai.productNeeds.length);
  const before = await count();
  await page.locator('#v3d-inv-btn').click();
  await page.locator('.v3d-inv-card[data-type="basket"]').first().click();
  await page.locator('#v3d-place-cancel').click();
  await expect(page.locator('#v3d-place')).toBeHidden();
  const at = await shelfPoint(page, 'lower shelf');
  await page.mouse.click(at.x, at.y);
  expect(await count()).toBe(before);
  // The click chose the item again, as it does outside placing.
  await expect(page.locator('#v3d-move')).toBeVisible();
});

test('a label set has no shelf to tap and goes straight on the list', async ({ page }) => {
  await openPlan(page);
  await openViewer(page, { sample: false });
  const count = () => page.evaluate(async () => (await import('/js/state.js')).state.ai.productNeeds.length);
  const before = await count();
  await page.locator('#v3d-inv-btn').click();
  await page.locator('.v3d-inv-card[data-type="label-set"]').first().click();
  await expect(page.locator('#v3d-place')).toBeHidden();
  expect(await count()).toBe(before + 1);
});
