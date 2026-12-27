import { test, expect } from './fixtures.mjs';

/* The product library, reorganised 2026-12-08: each product once, sorted by
   room and space from the catalog's own `library_spaces`, a search box, and
   pictures that open large. */

async function openLibrary(page) {
  await page.goto('/index.html');
  await page.evaluate(() => window.openProducts());
  await expect(page.locator('#prod-groups .pcard').first()).toBeVisible({ timeout: 10_000 });
}

test('every product shows once until a room is picked', async ({ page }) => {
  await openLibrary(page);
  const names = await page.locator('#prod-groups .pc-name').allInnerTexts();
  expect(names.length).toBeGreaterThan(10);
  expect(new Set(names).size).toBe(names.length);
  await expect(page.locator('#prod-count')).toHaveText(`${names.length} products`);
});

test('the pantry lists the door rack and the mop holder', async ({ page }) => {
  await openLibrary(page);
  await page.locator('#prod-room-filter .chip', { hasText: 'Kitchen' }).click();
  await page.locator('#prod-space-filter .chip', { hasText: 'Pantry' }).click();
  await expect(page.locator('#proom-kitchen')).toHaveText('Pantry');
  const names = page.locator('#prod-groups .pc-name');
  await expect(names.filter({ hasText: 'Over the Door Pantry Organizer' })).toHaveCount(1);
  await expect(names.filter({ hasText: 'Mop Holder' })).toHaveCount(1);
  // and the bedroom closet no longer offers a mop holder
  await page.locator('#prod-room-filter .chip', { hasText: 'Bedroom' }).click();
  await expect(page.locator('#prod-groups .pc-name').filter({ hasText: 'Mop' })).toHaveCount(0);
});

test('search narrows the list and says how many it found', async ({ page }) => {
  await openLibrary(page);
  await page.locator('#prod-search').fill('mop');
  await expect(page.locator('#prod-groups .pcard')).toHaveCount(1);
  await expect(page.locator('#prod-count')).toContainText('1 product');
  await page.locator('#prod-search').fill('zzzz');
  await expect(page.locator('#prod-groups .pcard')).toHaveCount(0);
  await page.locator('[data-clear-filters]').click();
  await expect(page.locator('#prod-search')).toHaveValue('');
  expect(await page.locator('#prod-groups .pcard').count()).toBeGreaterThan(10);
});

test('a picture opens large from the keyboard, zooms, and gives focus back', async ({ page }) => {
  await openLibrary(page);
  const pic = page.locator('#prod-groups .pc-zoom').first();
  await pic.focus();
  await page.keyboard.press('Enter');
  const dlg = page.locator('#prod-zoom');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('#pzoom-img')).toHaveAttribute('alt', /^Illustration of /);
  await expect(dlg.locator('.pzoom-illus')).toBeVisible();
  await expect(page.locator('#pzoom-toggle')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#pzoom-toggle')).toHaveAttribute('aria-pressed', 'true');
  await expect(dlg.locator('.pzoom-stage')).toHaveClass(/zoomed/);
  const stage = await dlg.locator('.pzoom-stage').evaluate(s => [s.scrollWidth, s.clientWidth]);
  expect(stage[0]).toBeGreaterThan(stage[1] * 1.5);
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await expect(pic).toBeFocused();
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('a tap opens the picture and the close button shuts it', async ({ page }) => {
    await openLibrary(page);
    await page.locator('#prod-groups .pc-zoom').first().tap();
    const dlg = page.locator('#prod-zoom');
    await expect(dlg).toBeVisible();
    const box = await dlg.boundingBox();
    expect(box.width).toBeLessThanOrEqual(390);
    await dlg.locator('.pzoom-close').tap();
    await expect(dlg).toBeHidden();
  });
});

test('product cards keep fractional sizes and show only the two measured sides of a label', async ({ page }) => {
  const base = { available: true, library_spaces: ['pantry'], brand: 'Test', retailer: 'Target', price_usd: 10, img: null };
  await page.route('**/data/catalog.json', route => route.fulfill({ json: { products: [
    { ...base, id: 'bin', name: 'Bin', type: 'clear-bin', dims_in: { w: 10, h: 6, d: 7.16 }, url: 'https://www.target.com/p/bin' },
    { ...base, id: 'set', name: 'Labels', type: 'label-set', dims_in: { w: 3, h: 2, d: 0.01 }, tags: ['per-label-size'], url: 'https://www.target.com/p/labels' },
  ] } }));
  const size = name => page.locator('#prod-groups .pcard').filter({ has: page.getByRole('link', { name, exact: true }) }).locator('.pc-dims');
  await openLibrary(page);
  await expect(size('Bin')).toHaveText('10″ W × 6″ H × 7.16″ D');
  await expect(size('Labels')).toHaveText('3″ W × 2″ H per label');
  await page.evaluate(() => localStorage.setItem('tidymap_units', 'metric'));
  await openLibrary(page);
  await expect(size('Bin')).toHaveText('25.4 cm W × 15.2 cm H × 18.2 cm D');
  await expect(size('Labels')).toHaveText('7.6 cm W × 5.1 cm H per label');
});
