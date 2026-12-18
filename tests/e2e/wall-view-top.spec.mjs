import { test, expect, devices } from 'playwright/test';
import { validatePlan } from '../../supabase/functions/_shared/planSchema.js';
import { PLAN_1218, SCAN_1218 } from '../fixtures/fridge-1216.mjs';

/* One shelf seen from above (js/wallView.js, the top view). Saawan, 12-18:
   "be able to see it not only from the side but also a bird's eye view ...
   be able to look at each shelf on its own, so that they can see what
   they're exactly putting in there". A shelf's name tag opens that shelf
   alone, from above; things are dragged along it and toward its back, and
   into and out of a bin. A thing in a back row carries `lane` on its
   placement. Run on the plan from Saawan's own French door. */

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

/* The shelf with the most loose things on it: its key, its rows, those things. */
const busiest = (page) => page.evaluate(() => {
  const v = window.__v3dView;
  const loose = (key) => v.items.filter((i) => i.sk === key && !i.container && !i.organizer);
  const sf = v.surfaces.filter((s) => s.kind === 'shelf').sort((a, b) => loose(b.key).length - loose(a.key).length)[0];
  return { key: sf.key, lanes: sf.lanes, all: v.items.filter((i) => i.sk === sf.key).length, ids: loose(sf.key).map((i) => i.id) };
});
const placementOf = (page, id) => page.evaluate((q) => window.__v3dView.placements().find((p) => p.itemId === q), id);
const topItem = (page, id) => page.locator(`.wv-topi[data-item-id="${id}"]`);

/* Carry a footprint to a point on the page. */
async function carry(page, id, to) {
  const from = await topItem(page, id).boundingBox();
  expect(from.y + from.height, 'the footprint is below the window: scroll the board into sight first').toBeLessThan(page.viewportSize().height);
  const a = [from.x + from.width / 2, from.y + from.height / 2];
  await page.mouse.move(...a);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(a[0] + (to[0] - a[0]) * i / 10, a[1] + (to[1] - a[1]) * i / 10);
  await page.mouse.up();
  await page.waitForTimeout(350);
}

test('a shelf\'s name opens that shelf alone from above, and Back or Escape returns to the front', async ({ page }) => {
  await openFridge(page);
  const { key, all, lanes } = await busiest(page);
  expect(lanes, 'a fridge shelf is deep enough for more than one row').toBeGreaterThan(1);
  const tag = page.locator(`.wv-zone[data-key="${key}"]`);
  await expect(tag).toHaveAttribute('aria-label', /See this from above/);
  await tag.click();
  await expect(page.locator('.wv-top')).toBeVisible();
  await expect(page.locator('.wv-stage')).toBeHidden();
  await expect(page.locator('.wv-top-name')).toContainText('from above');
  // Every thing on the shelf is there, and nothing from another shelf.
  await expect(page.locator('.wv-topi')).toHaveCount(all);
  // To scale: nothing wider than the board, and all of it on the board.
  const fits = await page.evaluate(() => {
    const b = document.querySelector('.wv-top-board').getBoundingClientRect();
    return [...document.querySelectorAll('.wv-topi')].every((el) => { const r = el.getBoundingClientRect(); return r.left >= b.left - 2 && r.right <= b.right + 2 && r.top >= b.top - 2 && r.bottom <= b.bottom + 2; });
  });
  expect(fits, 'a footprint is off the shelf').toBe(true);
  // The neighbour buttons step through the shelves.
  const name = await page.locator('.wv-top-name').textContent();
  await page.locator('.wv-top-nav [data-top-step="1"]').click();
  await expect(page.locator('.wv-top-name')).not.toHaveText(name);
  await page.locator('.wv-top-nav [data-top-step="-1"]').click();
  await expect(page.locator('.wv-top-name')).toHaveText(name);
  await page.locator('.wv-top-back').click();
  await expect(page.locator('.wv-top')).toBeHidden();
  await expect(page.locator('.wv-stage')).toBeVisible();
  // By keyboard: Enter on the tag, Escape to return, focus back on the tag.
  await page.locator(`.wv-zone[data-key="${key}"]`).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.wv-top')).toBeVisible();
  await page.locator('.wv-top-back').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('.wv-top')).toBeHidden();
  await expect(page.locator(`.wv-zone[data-key="${key}"]`)).toBeFocused();
});

test('a thing dragged toward the back stands in a back row, the front view says so, and it survives the 3D view and a save', async ({ page }) => {
  await openFridge(page);
  const { key, lanes, ids } = await busiest(page);
  const id = ids[0];
  expect(await placementOf(page, id)).not.toHaveProperty('lane');
  await page.locator(`.wv-zone[data-key="${key}"]`).click();
  const before = await topItem(page, id).boundingBox();
  const board = await page.locator('.wv-top-board').boundingBox();
  await carry(page, id, [board.x + board.width - 30, board.y + 14]);
  expect(await placementOf(page, id)).toMatchObject({ shelfIndex: Number(key), lane: lanes - 1 });
  const after = await topItem(page, id).boundingBox();
  expect(after.y, 'it is not drawn further up the board, toward the back').toBeLessThan(before.y - 20);
  await expect(page.locator('#v3d-save')).toBeEnabled();
  // The front view: it stands behind, and the shelf's tag counts it.
  await page.locator('.wv-top-back').click();
  await expect(page.locator(`.wv-zone[data-key="${key}"]`)).toContainText('1 behind');
  await expect(page.locator(`.wv-item[data-item-id="${id}"]`)).toHaveClass(/wv-behind/);
  // Through the 3D view, which knows nothing of rows, and back.
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-canvas[data-layout]').waitFor({ state: 'attached', timeout: 30_000 });
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-wall[data-layout="fridge"]').waitFor({ state: 'attached', timeout: 20_000 });
  expect(await placementOf(page, id)).toMatchObject({ lane: lanes - 1 });
  await page.locator('#v3d-save').click();
  await expect(page.locator('#toast')).toContainText('Arrangement saved');
  const saved = await page.evaluate(async () => (await import('/js/state.js')).state.arrangement);
  expect(saved.placements.find((p) => p.itemId === id)).toMatchObject({ lane: lanes - 1 });
});

test('from above, a bin is added to the open shelf, and a thing is dragged into it and out again', async ({ page }) => {
  await openFridge(page);
  const { key, ids } = await busiest(page);
  await page.locator(`.wv-zone[data-key="${key}"]`).click();
  // No shelf to tap: the open shelf is the one meant.
  await page.locator('#v3d-bin-btn').click();
  const bin = page.locator('.wv-topi.wv-topi-bin');
  await expect(bin).toHaveCount(1);
  expect(await page.evaluate(() => window.__v3dView.containers()[0].shelfIndex)).toBe(Number(key));
  await page.locator('#v3d-move [data-move="done"]').click();
  // The button is over the drawing, so reaching it scrolled the board down.
  await page.locator('.wv-top-nav').scrollIntoViewIfNeeded();
  const id = ids[0];
  const box = await bin.boundingBox();
  await carry(page, id, [box.x + box.width / 2, box.y + box.height * 0.7]);
  expect((await placementOf(page, id)).spot).toBe('in:bin~1');
  await expect(topItem(page, id)).toHaveClass(/wv-topi-in/);
  const within = await page.evaluate((q) => {
    const b = document.querySelector('.wv-topi-bin').getBoundingClientRect(), r = document.querySelector(`.wv-topi[data-item-id="${q}"]`).getBoundingClientRect();
    return r.left >= b.left - 1 && r.right <= b.right + 1 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1;
  }, id);
  expect(within, 'the thing is not drawn inside the bin').toBe(true);
  // Out again: onto the board, clear of the bin.
  const board = await page.locator('.wv-top-board').boundingBox();
  const now = await bin.boundingBox();
  const clearX = now.x - board.x > board.x + board.width - (now.x + now.width) ? board.x + 20 : board.x + board.width - 20;
  await carry(page, id, [clearX, board.y + board.height - 16]);
  expect(await placementOf(page, id)).not.toHaveProperty('spot');
  await expect(topItem(page, id)).not.toHaveClass(/wv-topi-in/);
});

test.describe('on a phone', () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['iPhone 13'];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

  test('the shelf from above fits the screen, and the move bar sends the chosen thing toward the back and the front', async ({ page }) => {
    await openFridge(page);
    const { key, ids } = await busiest(page);
    await page.locator(`.wv-zone[data-key="${key}"]`).tap();
    await expect(page.locator('.wv-top')).toBeVisible();
    const board = await page.locator('.wv-top-board').boundingBox();
    expect(board.x).toBeGreaterThanOrEqual(0);
    expect(board.x + board.width).toBeLessThanOrEqual(viewport.width);
    const id = ids[0];
    await topItem(page, id).tap();
    await expect(topItem(page, id)).toHaveClass(/wv-selected/);
    const up = page.locator('#v3d-move [data-move="up"]'), down = page.locator('#v3d-move [data-move="down"]');
    await expect(up).toHaveAttribute('aria-label', 'Toward the back of the shelf');
    await up.tap();
    expect(await placementOf(page, id)).toMatchObject({ shelfIndex: Number(key), lane: 1 });
    await down.tap();
    expect(await placementOf(page, id)).not.toHaveProperty('lane');
    expect((await placementOf(page, id)).shelfIndex).toBe(Number(key));
    // Back at the front, the arrows are shelves again.
    await page.locator('#v3d-move [data-move="done"]').tap();
    await page.locator('.wv-top-back').tap();
    await expect(up).toHaveAttribute('aria-label', 'Up a shelf');
  });
});
