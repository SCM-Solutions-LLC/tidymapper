import { test, expect } from './fixtures.mjs';

/* Below 431px the header used to drop the word "TidyMapper" everywhere, so a
   phone visitor on the landing page saw only the pin icon and had to reach
   the footer to learn the site's name (12-11). On the site pages the header
   button now shortens to "Start" so the name fits; the wizard keeps the icon
   alone, its row (step counter, Start over) has no room for both. */

const row = (page) => page.evaluate(() => {
  const inner = document.querySelector('.appbar-inner');
  return { overflow: inner.scrollWidth - inner.clientWidth, page: document.documentElement.scrollWidth - innerWidth };
});

for (const width of [360, 390, 430]) {
  test(`at ${width} the landing header names the site and still fits`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/index.html');
    await expect(page.locator('.appbar .brand-word')).toBeVisible();
    expect(await page.locator('#nav-cta').innerText()).toBe('Start');
    expect(await row(page)).toEqual({ overflow: 0, page: 0 });

    await page.evaluate(() => window.go('space'));
    await expect(page.locator('#screen-space')).toHaveClass(/active/);
    await expect(page.locator('.appbar .brand-word')).toBeHidden();
    expect(await row(page)).toEqual({ overflow: 0, page: 0 });
  });
}

/* Signed in, "My spaces" replaces "Sign in" and is about 22px wider: at 340
   the row overflowed by 5px (12-11), so the name steps aside below 360. */
for (const width of [340, 360]) {
  test(`signed in at ${width} the header still fits`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/index.html');
    await page.evaluate(() => {
      document.getElementById('acct-signin').classList.add('hide');
      document.getElementById('acct-btn').classList.remove('hide');
    });
    expect(await row(page)).toEqual({ overflow: 0, page: 0 });
  });
}

test('a wider screen keeps the full button label', async ({ page }) => {
  await page.setViewportSize({ width: 431, height: 800 });
  await page.goto('/index.html');
  expect(await page.locator('#nav-cta').innerText()).toBe('Plan my space');
  await expect(page.locator('.appbar .brand-word')).toBeVisible();
  expect(await row(page)).toEqual({ overflow: 0, page: 0 });
});
