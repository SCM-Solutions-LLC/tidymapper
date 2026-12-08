import { test, expect } from 'playwright/test';

/* QA, 2026-12. Android 14+ Chrome answers accept="image/*" with a photo
   picker that has no camera, and the product library offered every category
   under every room. */

async function toPhotoStep(page) {
  await page.goto('/index.html');
  await page.evaluate(() => { try { localStorage.clear(); } catch (_) {} });
  await page.goto('/index.html');
  await page.evaluate(() => window.go('space'));
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  for (let i = 0; i < 3; i++) await page.locator('#flow-next').click();
  await expect(page.locator('#screen-capture')).toHaveClass(/active/);
}

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('the photo step offers the camera on a touch screen', async ({ page }) => {
    await toPhotoStep(page);
    const shoot = page.locator('#photo-tiles .wz-photo-camera');
    await expect(shoot).toBeVisible();
    await expect(page.locator('#camera-input')).toHaveAttribute('capture', 'environment');
    // a photo taken with it lands like any other
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), shoot.click()]);
    await chooser.setFiles(new URL('../../assets/photos/ex-cab-before.webp', import.meta.url).pathname);
    await expect(page.locator('#photo-tiles .wz-photo')).toHaveCount(1);
  });
});

test('a desktop gets no second photo button', async ({ page }) => {
  await toPhotoStep(page);
  await expect(page.locator('#photo-tiles .wz-photo-add')).toHaveCount(1);
});

test('the category chips follow the room', async ({ page }) => {
  await page.goto('/index.html');
  await page.evaluate(() => window.openProducts());
  const types = page.locator('#prod-type-filter .chip');
  await expect(types.first()).toBeVisible({ timeout: 10_000 });
  const all = await types.count();
  await expect(page.locator('#prod-type-filter .chip', { hasText: 'Can riser' })).toHaveCount(1);
  await page.locator('#prod-room-filter .chip', { hasText: 'Bedroom' }).click();
  await expect(page.locator('#prod-type-filter .chip', { hasText: 'Can riser' })).toHaveCount(0);
  expect(await types.count()).toBeLessThan(all);
  // every chip still offered under Bedroom shows products
  const labels = await types.allInnerTexts();
  for (const label of labels.filter(l => l !== 'Everything')) {
    await page.locator('#prod-type-filter .chip', { hasText: label }).click();
    await expect(page.locator('#prod-groups .pcards').first(), `${label} under Bedroom`).toBeVisible();
  }
});
