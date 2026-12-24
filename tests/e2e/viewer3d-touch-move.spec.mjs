import { test, expect, devices } from 'playwright/test';
import { openViewer, putAnyway } from './helpers.mjs';

/* Moving things with a finger (Saawan, 12-11: "on the phone it's a little
   hard to move objects around"). One finger both turned the view and dragged
   an item, and a door rack's items are about 15px wide on a phone, so a touch
   that had to land on the item itself mostly turned the view instead.

   Now a tap chooses an item (near it is enough), a drag that starts on the
   chosen item moves it, a drag anywhere else turns the view, and a bar of
   move buttons moves the chosen item one step at a time. */


/** Each item's name, place, and centre on screen. */
async function itemsOnScreen(page) {
  await page.locator('#v3d-canvas').scrollIntoViewIfNeeded();
  return page.evaluate(() => {
    const v = window.__v3dView;
    const r = v.renderer.domElement.getBoundingClientRect();
    return v.items.map((m) => {
      const p = m.position.clone().project(v.camera);
      return {
        name: m.userData.name, shelf: m.userData.shelfIndex, slot: m.userData.slot,
        x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height,
      };
    });
  });
}

const placeOf = (page, name) => page.evaluate((n) => {
  const m = window.__v3dView.items.find((i) => i.userData.name === n);
  return [m.userData.shelfIndex, m.userData.slot];
}, name);

async function touch(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  return {
    tap: async (x, y) => { await send('touchStart', [{ x, y }]); await send('touchEnd', []); },
    drag: async (x, y, dx, dy, steps = 10) => {
      await send('touchStart', [{ x, y }]);
      for (let i = 1; i <= steps; i++) {
        await send('touchMove', [{ x: x + dx * i / steps, y: y + dy * i / steps }]);
        await page.waitForTimeout(16);
      }
      await send('touchEnd', []);
    },
  };
}

/* A phone, a tablet upright and a tablet on its side: the same gestures at
   three canvas sizes (Saawan, 12-11: "make sure it all works properly on
   the computer/laptop/ipad too"; the mouse is viewer3d-move-organizer). */
const TOUCH_DEVICES = ['iPhone 13', 'iPad (gen 7)', 'iPad (gen 7) landscape'];

for (const device of TOUCH_DEVICES) {
  test.describe(`by touch on ${device}`, () => {
    // Not the whole device: it carries defaultBrowserType, which a describe cannot set.
    const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices[device];
    test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

  test('a tap near a small item chooses it and shows the move bar', async ({ page }) => {
    await openViewer(page);
    const items = await itemsOnScreen(page);
    const spices = items.find((i) => i.name === 'Spices');
    const t = await touch(page);
    await expect(page.locator('#v3d-move')).toBeHidden();
    // 12px off its centre: a fingertip, not a stylus.
    await t.tap(spices.x - 12, spices.y + 8);
    await expect(page.locator('#v3d-move')).toBeVisible();
    await expect(page.locator('#v3d-move-name')).toContainText('Spices');
    // A tap does not move anything.
    expect(await placeOf(page, 'Spices')).toEqual([spices.shelf, spices.slot]);
  });

  test('a drag that starts off the chosen item turns the view, not the item', async ({ page }) => {
    await openViewer(page);
    const items = await itemsOnScreen(page);
    const t = await touch(page);
    const spices = items.find((i) => i.name === 'Spices');
    // Not chosen yet: the same drag that would have carried it off turns the view.
    const cam = () => page.evaluate(() => window.__v3dView.camera.position.toArray().map((n) => n.toFixed(2)).join());
    const before = await cam();
    await t.drag(spices.x, spices.y, -100, 120);
    await page.waitForTimeout(400);
    expect(await placeOf(page, 'Spices')).toEqual([spices.shelf, spices.slot]);
    expect(await cam()).not.toBe(before);
  });

  test('once chosen, a drag on the item moves it to another shelf', async ({ page }) => {
    await openViewer(page);
    const items = await itemsOnScreen(page);
    const t = await touch(page);
    const spices = items.find((i) => i.name === 'Spices');
    const target = items.find((i) => i.name === 'Bulk overflow');
    await t.tap(spices.x, spices.y);
    await expect(page.locator('#v3d-move')).toBeVisible();
    await t.drag(spices.x, spices.y, target.x - spices.x, target.y - spices.y);
    await page.waitForTimeout(300);
    expect((await placeOf(page, 'Spices'))[0]).toBe(target.shelf);
  });

  test('the move bar carries the chosen item along a shelf and between shelves', async ({ page }) => {
    await openViewer(page);
    const items = await itemsOnScreen(page);
    const t = await touch(page);
    const snacks = items.find((i) => i.name === 'Daily snacks');
    await t.tap(snacks.x, snacks.y);
    await expect(page.locator('#v3d-move-name')).toContainText('Daily snacks');

    await page.getByRole('button', { name: 'Right along the shelf' }).click();
    expect(await placeOf(page, 'Daily snacks')).toEqual([snacks.shelf, snacks.slot + 1]);

    await page.getByRole('button', { name: 'Down a shelf' }).click();
    expect((await placeOf(page, 'Daily snacks'))[0]).toBe(snacks.shelf + 1);
    await expect(page.locator('#v3d-move-name')).toContainText('Middle shelf');
    await putAnyway(page);

    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('#v3d-move')).toBeHidden();
  });

  /* "The labels can also get in the way from seeing things" (Saawan, 12-11).
     The switch was in the sidebar, below the drawing on a phone and behind the
     View tab; the drawing has its own button now, and the two agree. */
  test('the labels button on the drawing hides and shows the zone names', async ({ page }) => {
    await openViewer(page);
    const btn = page.locator('#v3d-labels-btn');
    const on = () => page.evaluate(() => window.__v3dView.zoneLabelsOn());
    await expect(btn).toHaveText('Hide labels');
    expect(await on()).toBe(true);
    await btn.tap();
    expect(await on()).toBe(false);
    await expect(btn).toHaveText('Show labels');
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#v3d-show-labels')).not.toBeChecked();
    await btn.tap();
    expect(await on()).toBe(true);
  });
  });
}
