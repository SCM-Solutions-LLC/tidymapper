import { test, expect, devices } from 'playwright/test';
import { allInFront, putAnyway, tickExtras } from './helpers.mjs';

/* The wall view (js/wallView.js). Saawan, 12-17: the 3D viewer is "clunky
   and hard to move around, rotate, and move the objects within it". For a
   pantry unit the plan's buttons now open the space front-on, where things
   are dragged from shelf to shelf and snap into place; the 3D view is a
   preview one tap away, and shows the same arrangement. */

async function openWall(page, { tickAll = false } = {}) {
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'View a sample plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
  await expect(page.locator('#res-actions .btn-primary').first()).toHaveText('Arrange your shelves');
  if (tickAll) await tickExtras(page);
  await page.locator('#res-actions .btn-primary').first().click();
  await page.locator('#v3d-wall[data-layout]').waitFor({ state: 'attached', timeout: 20_000 });
}
const placementOf = (page, prefix) => page.evaluate(
  (p) => window.__v3dView.placements().find((x) => x.itemId.startsWith(p)), prefix);

for (const device of [null, 'iPhone 13']) {
  test.describe(device ? `on ${device}` : 'with a mouse', () => {
    if (device) {
      const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices[device];
      test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });
    }

    test('the sample pantry opens front-on, without three.js, with every item and zone drawn', async ({ page }) => {
      const three = [];
      page.on('request', (r) => { if (/three(\.module)?(\.min)?\.js|\/three\/scene\.js/.test(r.url())) three.push(r.url()); });
      await openWall(page);
      await expect(page.locator('#v3d-wall')).toBeVisible();
      await expect(page.locator('#v3d-canvas')).toBeHidden();
      await expect(page.locator('#v3d-title')).toContainText('shelf by shelf');
      await expect(page.locator('.wv-item')).toHaveCount(14);
      await expect(page.locator('.wv-zone')).toHaveCount(5);
      await expect(page.locator('.wv-zone').first()).toContainText('Backup paper goods');
      // The job only: the place is where the tag hangs (the 3D view does the same).
      await expect(page.locator('.wv-zone').first()).not.toContainText('Top shelf');
      expect(three).toEqual([]);
    });
  });
}

test('an item dragged to another shelf snaps there, marks the plan unsaved, and the 3D preview shows it', async ({ page }) => {
  await openWall(page);
  await allInFront(page);
  const item = page.locator('.wv-item[data-item-id^="1-0-"]');      // Daily snacks, eye level
  const target = page.locator('.wv-item[data-item-id^="2-1-"]');    // Pasta & grains, middle shelf
  await item.scrollIntoViewIfNeeded();
  const a = await item.boundingBox();
  const b = await target.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(a.x + a.width / 2 + (b.x + b.width / 2 - a.x - a.width / 2) * i / 10, a.y + a.height / 2 + (b.y - a.y) * i / 10);
  }
  await expect(item).toHaveClass(/wv-lifted/);
  await page.mouse.up();
  expect(await placementOf(page, '1-0-')).toMatchObject({ shelfIndex: 2 });
  await putAnyway(page);
  await expect(page.locator('#v3d-save')).toBeEnabled();
  // Laid out on the middle shelf: its bottom on that shelf, level with its neighbours.
  // (Polled: it slides and settles into place.)
  await expect.poll(async () => {
    const after = await item.boundingBox();
    const pasta = await target.boundingBox();
    return Math.abs((after.y + after.height) - (pasta.y + pasta.height));
  }).toBeLessThan(6);

  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-canvas[data-layout]').waitFor({ state: 'attached', timeout: 30_000 });
  expect(await placementOf(page, '1-0-')).toMatchObject({ shelfIndex: 2 });
  await expect(page.locator('#v3d-mode-btn')).toHaveText('Back to wall view');
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-wall[data-layout]').waitFor({ state: 'attached' });
  expect(await placementOf(page, '1-0-')).toMatchObject({ shelfIndex: 2 });
});

test('a chosen item moves with the arrow buttons and the keyboard', async ({ page }) => {
  await openWall(page);
  await allInFront(page);
  await page.locator('.wv-item[data-item-id^="0-0-"]').click();
  await expect(page.locator('#v3d-move')).toBeVisible();
  await expect(page.locator('#v3d-move-name')).toContainText('Paper goods');
  await page.locator('#v3d-move [data-move="down"]').click();
  expect(await placementOf(page, '0-0-')).toMatchObject({ shelfIndex: 1 });
  await putAnyway(page);
  await page.locator('.wv-item[data-item-id^="0-0-"]').focus();
  await page.keyboard.press('ArrowUp');
  expect(await placementOf(page, '0-0-')).toMatchObject({ shelfIndex: 0 });
  // Back on its shelf at the end, then one place to the left.
  expect(await placementOf(page, '0-0-')).toMatchObject({ slot: 2 });
  await page.keyboard.press('ArrowLeft');
  expect(await placementOf(page, '0-0-')).toMatchObject({ shelfIndex: 0, slot: 1 });
});

test('a shelf tapped in the wall view opens its bar, and raising it moves the board', async ({ page }) => {
  await openWall(page);
  const before = await page.evaluate(() => window.__v3dView.surfaces.map((s) => [s.index, s.y]));
  // A point on the middle shelf's front edge, clear of the items.
  await page.locator('.wv-zone', { hasText: 'Canned goods' }).scrollIntoViewIfNeeded();
  const at = await page.evaluate(() => {
    const zone = [...document.querySelectorAll('.wv-zone')].find((z) => z.textContent.startsWith('Canned goods'));
    const r = zone.getBoundingClientRect();
    return { x: r.right + 6, y: r.top - 5 };
  });
  await page.mouse.click(at.x, at.y);
  await expect(page.locator('#v3d-shelf')).toBeVisible();
  await expect(page.locator('#v3d-shelf-name')).toContainText('Middle shelf');
  await page.locator('#v3d-shelf [data-shelf="up"]').click();
  const after = await page.evaluate(() => window.__v3dView.surfaces.map((s) => [s.index, s.y]));
  const y = (rows, i) => rows.find((r) => r[0] === i)[1];
  expect(y(after, 2)).toBeGreaterThan(y(before, 2) + 0.5);
  expect(y(after, 0)).toBe(y(before, 0));
});

test('a bare openViewer3d() still opens the 3D view, with a way back to the wall', async ({ page }) => {
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'View a sample plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
  await page.evaluate(() => window.openViewer3d());
  await page.locator('#v3d-canvas[data-layout]').waitFor({ state: 'attached', timeout: 30_000 });
  await expect(page.locator('#v3d-wall')).toBeHidden();
  await expect(page.locator('#v3d-mode-btn')).toHaveText('Back to wall view');
});

/* Saawan, 12-17: "options to include things like can racks, risers to add
   products on top and below, options to add door racks". A shelf riser is
   two spots, a can riser is stepped, and a door rack added from the
   inventory hangs on the door as a rack things can be put in. */
async function dragTo(page, item, x, y) {
  const a = await item.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 - 6, a.y + a.height / 2 + 6);
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(a.x + a.width / 2 + (x - a.x - a.width / 2) * i / 10, a.y + a.height / 2 + (y - a.y - a.height / 2) * i / 10);
  }
  await page.mouse.up();
}

test('a shelf riser holds one thing on top and one underneath, and the spot under it is kept', async ({ page }) => {
  // The shelf riser is an optional extra, so the reader ticks it first.
  await openWall(page, { tickAll: true });
  const kinds = await page.evaluate(() => Object.fromEntries(window.__v3dView.items.filter((i) => i.riserKind).map((i) => [i.name, i.riserKind])));
  expect(kinds).toEqual({ Breakfast: 'shelf', 'Canned goods': 'can' });
  const riser = page.locator('.wv-item[data-item-id^="1-1-"]');   // Breakfast, on a shelf riser
  const coffee = page.locator('.wv-item[data-item-id^="1-2-"]');  // Coffee & tea, same shelf
  await riser.scrollIntoViewIfNeeded();
  const r = await riser.boundingBox();
  await dragTo(page, coffee, r.x + r.width / 2, r.y + r.height - 10);
  expect(await placementOf(page, '1-2-')).toMatchObject({ shelfIndex: 1, spot: 'under:1-1-breakfast' });
  await expect(coffee).toHaveAttribute('aria-label', /under the riser/);
  // Under the riser: inside its column, below its top.
  await expect.poll(async () => {
    const c = await coffee.boundingBox(), b = await riser.boundingBox();
    return c.x >= b.x - 1 && c.x + c.width <= b.x + b.width + 1 && c.y > b.y + b.height * 0.4;
  }).toBe(true);
  // Through the 3D preview and back, it is still under the riser.
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-canvas[data-layout]').waitFor({ state: 'attached', timeout: 30_000 });
  /* The 3D preview draws it there too: inside the riser's width, its top
     under the riser's top, not beside it on the shelf (12-17's limit). */
  await expect.poll(() => page.evaluate(() => window.__v3dView.kind !== 'wall')).toBe(true);
  expect(await placementOf(page, '1-2-')).toMatchObject({ shelfIndex: 1, spot: 'under:1-1-breakfast' });
  const inside = await page.evaluate(() => {
    const items = window.__v3dView.items;
    const coffee = items.find((m) => m.userData.itemId.startsWith('1-2-'));
    const host = items.find((m) => m.userData.itemId.startsWith('1-1-'));
    const org = host.userData.organizer;
    return {
      x: Math.abs(coffee.position.x - org.position.x) < org.scale.x / 2,
      under: coffee.position.y + coffee.scale.y / 2 < org.position.y + org.scale.y / 2,
      lifted: host.position.y - host.scale.y / 2 > coffee.position.y + coffee.scale.y / 2 - 0.01,
    };
  });
  expect(inside).toEqual({ x: true, under: true, lifted: true });
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-wall[data-layout]').waitFor({ state: 'attached' });
  expect(await placementOf(page, '1-2-')).toMatchObject({ spot: 'under:1-1-breakfast' });
});

test('a door rack added from the inventory hangs on the door and takes things', async ({ page }) => {
  await openWall(page);
  await page.locator('#v3d-inv-btn').click();
  await page.locator('#v3d-inv-list .v3d-inv-card[data-type="door-rack"]').first().click();
  await expect(page.locator('.wv-zone', { hasText: 'Added rack' })).toHaveCount(1);
  const rack = await page.evaluate(() => {
    const s = window.__v3dView.surfaces.find((x) => x.rack === 0);
    return s && { key: s.key, index: s.index };
  });
  expect(rack).toEqual({ key: '4:r0', index: 4 });
  // Drag a spice jar from the door's own rack up into the new one.
  const tag = page.locator('.wv-zone', { hasText: 'Added rack' });
  await tag.scrollIntoViewIfNeeded();
  const t = await tag.boundingBox();
  await dragTo(page, page.locator('.wv-item[data-item-id^="4-0-"]'), t.x + t.width / 2, t.y - 20);
  expect(await placementOf(page, '4-0-')).toMatchObject({ shelfIndex: 4, spot: 'rack:0' });
});
