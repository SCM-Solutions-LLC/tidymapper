import { test, expect } from './fixtures.mjs';
import AxeBuilder from '@axe-core/playwright';

/* The site feedback form: any visitor, any screen, no plan needed. The write
   is always answered here; nothing may reach the real submit-form. */
async function stub(page, status = 200) {
  const seen = [];
  await page.route('**/functions/v1/submit-form', async (route) => {
    seen.push(JSON.parse(route.request().postData() || '{}'));
    await route.fulfill({
      status, contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify(status === 200 ? { ok: true } : { error: 'internal' }),
    });
  });
  return seen;
}
const modal = (page) => page.locator('#sitefb-modal');

test('a visitor with no plan sends a note from the footer', async ({ page }) => {
  const seen = await stub(page);
  await page.goto('/');
  await page.click('.site-footer >> text=Give feedback');
  await expect(page.locator('#sitefb-text')).toBeFocused();

  await page.click('#sitefb-send');
  await expect(page.locator('#sitefb-msg')).toHaveText('Write a few words first.');
  await page.click('#sitefb-topics >> text=An idea');
  await page.fill('#sitefb-text', '  Add a shoe rack.  ');
  await page.fill('#sitefb-email', 'nope');
  await page.click('#sitefb-send');
  await expect(page.locator('#sitefb-msg')).toContainText('Check the email address');
  expect(seen).toEqual([]);

  await page.fill('#sitefb-email', 'someone@example.com');
  await page.click('#sitefb-send');
  await expect(page.locator('#sitefb-thanks')).toBeFocused();
  expect(seen).toEqual([{
    kind: 'site', topic: 'An idea', comments: 'Add a shoe rack.', email: 'someone@example.com', page: 'landing',
  }]);

  await page.click('#sitefb-done >> text=Close');
  await expect(modal(page)).toBeHidden();
  await expect(page.locator('.site-footer >> text=Give feedback')).toBeFocused();
  // A second note starts clean.
  await page.click('.site-footer >> text=Give feedback');
  await expect(page.locator('#sitefb-text')).toHaveValue('');
  await expect(page.locator('#sitefb-topics .sel')).toHaveCount(0);
});

test('a failed send says so and keeps the note, even after closing', async ({ page }) => {
  await stub(page, 500);
  await page.goto('/');
  await page.evaluate(() => window.openSiteFeedback());
  await page.fill('#sitefb-text', 'The 3D view is blank.');
  await page.click('#sitefb-send');
  await expect(page.locator('#sitefb-msg')).toContainText('did not reach us');
  await expect(page.locator('#sitefb-done')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(modal(page)).toBeHidden();
  await page.evaluate(() => window.openSiteFeedback());
  await expect(page.locator('#sitefb-text')).toHaveValue('The 3D view is blank.');
});

for (const width of [390, 1280]) {
  test(`the planner's own link is reachable at ${width}px, and Back closes only the dialog`, async ({ page }) => {
    const seen = await stub(page);
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/');
    await page.evaluate(() => window.go('space'));
    // Playwright refuses the click if the sticky nav covers the link.
    await page.click('.flow-feedback button');
    await expect(modal(page)).toBeVisible();
    await page.goBack();
    await expect(modal(page)).toBeHidden();
    await expect(page.locator('#screen-space')).toBeVisible();

    await page.click('.flow-feedback button');
    await page.fill('#sitefb-text', 'Which one is mine?');
    await page.click('#sitefb-send');
    await expect(page.locator('#sitefb-thanks')).toBeVisible();
    expect(seen[0].page).toBe('space');
  });
}

test('a guide page links straight to the form, once', async ({ page }) => {
  const seen = await stub(page);
  await page.goto('/pantry-organization.html');
  await page.click('footer >> text=Give feedback');
  await expect(modal(page)).toBeVisible();
  await expect(page).toHaveURL(/index\.html$/); // polls: page.url() can lag replaceState
  await page.fill('#sitefb-text', 'Good guide.');
  await page.click('#sitefb-send');
  await expect(page.locator('#sitefb-thanks')).toBeVisible();
  expect(seen[0].page).toBe('pantry-organization');
  await page.reload();
  await expect(modal(page)).toBeHidden();
});

test('the dialog traps Tab, fits a small phone and passes axe', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto('/');
  await page.evaluate(() => window.openSiteFeedback());
  await page.locator('#sitefb-send').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('#sitefb-modal .modal-x')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#sitefb-send')).toBeFocused();
  const box = await page.locator('.sitefb-modal').boundingBox();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(480);
  await page.waitForTimeout(500); // the dialog's rise fades its text in
  const { violations } = await new AxeBuilder({ page }).include('#sitefb-modal').analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});
