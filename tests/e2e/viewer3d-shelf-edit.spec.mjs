import { test, expect, devices } from 'playwright/test';
import { openViewer } from './helpers.mjs';

/* Shelf editing on the drawing (Saawan, 12-11: "what about adding/removing
   shelves, changing the height of it, etc? ... same idea for the other
   areas"). The count and height sliders under Adjust could do some of it,
   below the drawing on a phone and by number rather than by shelf. Here a
   tap on a shelf, or on the shelf's name under a chosen item, opens a bar
   for that shelf: raise, lower, add one below, remove. */

/** What the drawing holds: each surface with its height and what stands on it. */
const drawn = (page) => page.evaluate(() => {
  const v = window.__v3dView;
  return (v.surfaces || v.shelves).slice().sort((a, b) => a.index - b.index).map((s) => ({
    index: s.index, kind: s.kind, y: Math.round(Number(s.y) * 10) / 10, lv: s.row ? s.row.lv : null,
    items: v.items.filter((i) => i.userData.shelfIndex === s.index).length,
  }));
});
const level = (rows, lv) => rows.find((r) => r.lv === lv);

/** A point on the named level's own surface, at its left end, clear of the middle where items stand. */
const shelfPoint = (page, lv) => page.evaluate((name) => {
  const v = window.__v3dView;
  const r = v.renderer.domElement.getBoundingClientRect();
  const s = (v.surfaces || v.shelves).find((x) => x.row && x.row.lv === name);
  const p = s.hitbox.position.clone();
  p.x -= 11;
  const q = p.project(v.camera);
  return { x: r.left + (q.x + 1) / 2 * r.width, y: r.top + (1 - q.y) / 2 * r.height };
}, lv);

/** Open the bar for a level the way a reader would: on the shelf, or by its name under an item a finger landed on. */
async function openShelf(page, lv, touch, { named = true } = {}) {
  const at = await shelfPoint(page, lv);
  if (touch) await page.touchscreen.tap(at.x, at.y); else await page.mouse.click(at.x, at.y);
  if (await page.locator('#v3d-move').isVisible()) await page.locator('#v3d-move .v3d-move-shelf').click();
  await expect(page.locator('#v3d-shelf')).toBeVisible();
  if (named) await expect(page.locator('#v3d-shelf-name')).toContainText(lv);
}

async function openSetup(page, space, id) {
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof window.openViewer3d === 'function');
  await page.evaluate(async ([sp, setup]) => {
    const [{ scenarioKeyFor }, { getDemoScenario }, { normalizeAi }, { state }] = await Promise.all([
      import('/js/wizard-data.js'), import('/js/demo-scenarios.js'), import('/js/plan.js'), import('/js/state.js'),
    ]);
    state.space = sp; state.setup = setup; state.dims = null;
    state.ai = normalizeAi(getDemoScenario(scenarioKeyFor(sp, setup), null, { kids: { present: 'no' }, pets: { present: 'no' }, mobility: [] }, null));
    await window.openViewer3d();
  }, [space, id]);
  await page.locator('#v3d-canvas[data-layout]').waitFor({ state: 'attached', timeout: 20_000 });
  await page.locator('#v3d-canvas').scrollIntoViewIfNeeded();
}

for (const device of [null, 'iPhone 13', 'iPad (gen 7)']) {
  test.describe(device ? `by touch on ${device}` : 'with a mouse', () => {
    if (device) {
      const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices[device];
      test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });
    }

    test('a shelf opened on the drawing is raised and lowered there, and only that shelf moves', async ({ page }) => {
      await openViewer(page);
      await page.locator('#v3d-canvas').scrollIntoViewIfNeeded();
      const before = await drawn(page);
      await openShelf(page, 'Middle shelf', !!device);
      await expect(page.locator('#v3d-shelf-name')).toContainText('Shelf 3 of 4');

      await page.locator('#v3d-shelf [data-shelf="up"]').click();
      const up = await drawn(page);
      expect(level(up, 'Middle shelf').y).toBeGreaterThan(level(before, 'Middle shelf').y + 0.5);
      for (const lv of ['Top shelf', 'Eye level', 'Lower shelf', 'Door rack']) expect(level(up, lv).y, lv).toBe(level(before, lv).y);
      expect(up.map((r) => r.items)).toEqual(before.map((r) => r.items));
      // The bar stays on its shelf through the redraw and says the new height.
      await expect(page.locator('#v3d-shelf')).toBeVisible();
      await expect(page.locator('#v3d-shelf-name')).toContainText('Middle shelf');

      await page.locator('#v3d-shelf [data-shelf="down"]').click();
      await page.locator('#v3d-shelf [data-shelf="down"]').click();
      expect(level(await drawn(page), 'Middle shelf').y).toBeLessThan(level(before, 'Middle shelf').y - 0.5);
      await page.locator('#v3d-shelf [data-shelf="done"]').click();
      await expect(page.locator('#v3d-shelf')).toBeHidden();
    });

    test('a shelf is added below and taken out again with everything left on its own shelf', async ({ page }) => {
      await openViewer(page);
      await page.locator('#v3d-canvas').scrollIntoViewIfNeeded();
      const before = await drawn(page);
      const total = before.reduce((n, r) => n + r.items, 0);
      await openShelf(page, 'Middle shelf', !!device);

      await page.locator('#v3d-shelf [data-shelf="add"]').click();
      const added = await drawn(page);
      expect(added.map((r) => r.lv)).toEqual(['Top shelf', 'Eye level', 'Middle shelf', 'Empty shelf', 'Lower shelf', 'Door rack']);
      const bare = level(added, 'Empty shelf');
      expect(bare.items).toBe(0);
      expect(bare.y).toBeLessThan(level(added, 'Middle shelf').y);
      expect(bare.y).toBeGreaterThan(level(added, 'Lower shelf').y);
      for (const lv of ['Top shelf', 'Eye level', 'Middle shelf', 'Lower shelf', 'Door rack']) {
        expect(level(added, lv).items, lv).toBe(level(before, lv).items);
        expect(level(added, lv).y, lv).toBe(level(before, lv).y);
      }
      // The bar moved to the shelf it made.
      await expect(page.locator('#v3d-shelf-name')).toContainText('Shelf 4 of 5');

      await page.locator('#v3d-shelf [data-shelf="remove"]').click();
      expect((await drawn(page)).map((r) => [r.lv, r.y, r.items])).toEqual(before.map((r) => [r.lv, r.y, r.items]));

      // A shelf with things on it hands them to the shelf above rather than losing them.
      await page.locator('#v3d-shelf [data-shelf="done"]').click();
      await openShelf(page, 'Lower shelf', !!device);
      await page.locator('#v3d-shelf [data-shelf="remove"]').click();
      const merged = await drawn(page);
      expect(merged.map((r) => r.lv)).toEqual(['Top shelf', 'Eye level', 'Middle shelf + Lower shelf', 'Door rack']);
      expect(merged.reduce((n, r) => n + r.items, 0)).toBe(total);
      expect(await page.evaluate(() => window.__v3dView.items.every((i) => window.__v3dView.surfaces.some((s) => s.index === i.userData.shelfIndex)))).toBe(true);
    });
  });
}

test('a level drawn on the floor comes up off it in one press', async ({ page }) => {
  await openViewer(page);
  await page.locator('#v3d-canvas').scrollIntoViewIfNeeded();
  const floor = level(await drawn(page), 'Lower shelf').y;
  await openShelf(page, 'Lower shelf', false);
  await page.locator('#v3d-shelf [data-shelf="up"]').click();
  expect(level(await drawn(page), 'Lower shelf').y).toBeGreaterThan(floor + 3);
});

test('an added shelf is still there after the arrangement is saved and the view reopened', async ({ page }) => {
  await openViewer(page);
  await page.locator('#v3d-canvas').scrollIntoViewIfNeeded();
  await openShelf(page, 'Eye level', false);
  await page.locator('#v3d-shelf [data-shelf="add"]').click();
  await page.locator('#v3d-save').click();
  await page.evaluate(async () => {
    const { disposeViewer3d } = await import('/js/screens/viewer3d.js');
    disposeViewer3d();
    delete window.__v3dView;
    await window.openViewer3d();
  });
  await expect.poll(async () => (await drawn(page)).map((r) => r.lv)).toEqual(['Top shelf', 'Eye level', 'Empty shelf', 'Middle shelf', 'Lower shelf', 'Door rack']);
});

test('a reach-in pantry keeps a row a shelf when a height slider moves', async ({ page }) => {
  await openSetup(page, 'pantry', 'reachin');
  const before = await drawn(page);
  await page.locator('#v3d-tab-adjust').click();
  await page.locator('[data-shelf-height="1"]').evaluate((el) => {
    el.value = String(Number(el.value) + 2);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(async () => level(await drawn(page), 'Eye level')?.y).toBeGreaterThan(level(before, 'Eye level').y);
  const after = await drawn(page);
  expect(after.map((r) => [r.lv, r.items])).toEqual(before.map((r) => [r.lv, r.items]));
});

test('a drawer bank moves a drawer but does not offer to add or remove one', async ({ page }) => {
  await openSetup(page, 'drawers', 'tower');
  const before = await drawn(page);
  await openShelf(page, before[2].lv, false);
  await expect(page.locator('#v3d-shelf [data-shelf="add"]')).toBeHidden();
  await expect(page.locator('#v3d-shelf [data-shelf="remove"]')).toBeHidden();
  await page.locator('#v3d-shelf [data-shelf="up"]').click();
  expect((await drawn(page))[2].y).not.toBe(before[2].y);
});

test('a level the layout fixes says so and changes nothing', async ({ page }) => {
  await openSetup(page, 'dresser', 'underbed');
  const before = await drawn(page);
  // The bays stand side by side, so whichever one the click lands in will do.
  await openShelf(page, before[1].lv, false, { named: false });
  await page.locator('#v3d-shelf [data-shelf="down"]').click();
  await expect(page.locator('#toast')).toContainText('stays where it is');
  expect(await drawn(page)).toEqual(before);
  await expect(page.locator('#v3d-save')).toBeDisabled();
});

test('a fridge, whose parts are fixed, opens no shelf bar', async ({ page }) => {
  await openSetup(page, 'fridge', 'topfreezer');
  const rows = await drawn(page);
  const at = await shelfPoint(page, rows[1].lv);
  await page.mouse.click(at.x, at.y);
  if (await page.locator('#v3d-move').isVisible()) await expect(page.locator('#v3d-move .v3d-move-shelf')).toHaveCount(0);
  await expect(page.locator('#v3d-shelf')).toBeHidden();
});
