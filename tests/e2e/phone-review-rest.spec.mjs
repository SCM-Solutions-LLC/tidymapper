import { test, expect, devices } from './fixtures.mjs';

/* The rest of what the walk on Saawan's iPhone found (12-24), the parts that
   only a browser can show. The first ten are in phone-review.spec.mjs. */
const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['iPhone 13'];
test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

const sample = async (page) => {
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'View a sample plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
};

test('a plan made without photos offers no before to compare', async ({ page }) => {
  await sample(page);
  await page.evaluate(() => window.go('save'));
  await expect(page.locator('#screen-save')).toContainText('Share with family');
  await expect(page.locator('#screen-save')).not.toContainText('Compare before');
});

test('the sign-in box says why sharing needs it', async ({ page }) => {
  await page.goto('/index.html');
  const open = (intent) => page.evaluate(async (i) => (await import('/js/screens/account.js')).openAuth(i), intent);
  await open('share');
  await expect(page.locator('#auth-title')).toHaveText('Sign in to share this plan');
  await page.getByRole('button', { name: 'Close sign-in' }).click();
  await open();
  await expect(page.locator('#auth-title')).toHaveText('Save your spaces');
});

test('the step progress sits under the tabs, and the marked tab is in view', async ({ page }) => {
  await sample(page);
  await expect(page.locator('.report-toc a.here')).toHaveText('Summary');
  await page.evaluate(() => window.scrollBy(0, document.querySelector('.progwrap').getBoundingClientRect().top + 500));
  await expect(page.locator('.report-toc a.here')).toHaveText(/Step-by-step/);
  await expect.poll(() => page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const tab = r('.report-toc a.here');
    return r('.progwrap').top >= r('.report-toc').bottom - 2 && tab.left >= 0 && tab.right <= innerWidth;
  })).toBe(true);
});

test('footer links stand apart', async ({ page }) => {
  await page.goto('/index.html');
  const gap = await page.evaluate(() => {
    const [a, b] = [...document.querySelectorAll('.footer-nav > *')].map((e) => e.getBoundingClientRect());
    return b.left + 4 - (a.right - 4);
  });
  expect(gap).toBeGreaterThan(18);
});

test('the panel for a tapped thing does not cover it', async ({ page }) => {
  await sample(page);
  await page.getByRole('button', { name: /^Arrange/ }).first().click();
  const items = page.locator('.wv-item');
  await expect(items.first()).toBeVisible({ timeout: 20_000 });
  // The lowest thing on the screen, brought to the very bottom of it.
  const i = await items.evaluateAll((els) => els.map((e, k) => [k, e.getBoundingClientRect().top]).sort((a, b) => b[1] - a[1])[0][0]);
  await items.nth(i).evaluate((e) => window.scrollBy(0, e.getBoundingClientRect().bottom - innerHeight + 4));
  await items.nth(i).tap();
  await expect(page.locator('#v3d-move')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.querySelector('.wv-selected').getBoundingClientRect().bottom
    <= document.getElementById('v3d-move').getBoundingClientRect().top)).toBe(true);
});

test('a hair dryer is not a drill and a trowel is not a spoon', async ({ page }) => {
  await page.goto('/index.html');
  const shapes = await page.evaluate(async () => {
    const { toolShape, toolParts } = await import('/js/three/pieces.js');
    return ['Hair dryer', 'Trowel', 'Cordless drill', 'Wooden spoon'].map((n) => [toolShape(n), !!toolParts(toolShape(n))]);
  });
  expect(shapes).toEqual([['dryer', true], ['trowel', true], ['power', true], ['spoon', true]]);
});
