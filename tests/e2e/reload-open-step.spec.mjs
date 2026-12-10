import { test, expect } from 'playwright/test';

/* The draft was written only when a step was left, so a reload lost whatever
   was answered on the step still open, while the toast said "Your answers are
   still here" (QA retest, 2026-12-10: add a kid on Step 5, reload, Kids 0). */

test('a reload keeps answers given on the step that is still open', async ({ page }) => {
  await page.goto('/index.html');
  await page.locator('#screen-landing .btn-primary').first().click();
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  await page.locator('#flow-next').click();          // space
  await page.locator('#flow-next').click();          // setup
  await page.locator('#flow-next').click();          // measure
  await page.locator('#flow-next').click();          // capture → household
  await expect(page.locator('#screen-household')).toHaveClass(/active/);

  await page.locator('.wc-btn[data-k="kidCount"][data-d="1"]').click();
  await expect(page.locator('#count-kidCount')).toHaveText('1');

  // No Continue: the answer is still on the open step when the page reloads.
  await page.reload();
  await expect(page.locator('#screen-household')).toHaveClass(/active/);
  await expect(page.locator('#count-kidCount')).toHaveText('1');
});
