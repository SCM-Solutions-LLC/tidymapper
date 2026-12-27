import { test, expect } from './fixtures.mjs';

/* Every other spec serves the source tree. The deploy runs
   scripts/build-site.sh first, and its CSS inliner once rebased the url(#n)
   inside the paper-grain data: SVG: the grain's rect lost its filter, painted
   black, and the landing page went black on production only (11-24). This
   reads the built page's background back as pixels; a computed style still
   says paper while the grain paints over it. */
test('the built landing page is paper, not black', async ({ page }) => {
  await page.goto('http://localhost:8124/');
  await page.waitForLoadState('load');
  const shot = await page.screenshot();
  const lum = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width; canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    // The left gutter beside the hero: bare page at any desktop width.
    const [r, g, b] = ctx.getImageData(20, Math.round(img.height * 0.55), 1, 1).data;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }, shot.toString('base64'));
  expect(lum, 'the page background should be warm paper').toBeGreaterThan(200);
});

test('a nested miss serves styled recovery links at the site root', async ({ page }) => {
  const root = 'http://localhost:8124/';
  const missing = root + 'old/page';
  const failed = [];
  page.on('response', r => {
    if (r.url().startsWith(root) && r.url() !== missing && !r.ok()) failed.push(r.url());
  });
  // GitHub Pages keeps the address the visitor entered when serving 404.html.
  await page.route(missing, async route => route.fulfill({
    response: await page.request.get(root + '404.html'), status: 404,
  }));
  await page.goto(missing);
  await page.evaluate(() => document.fonts.ready);
  expect(failed).toEqual([]);
  await expect(page.locator('link[href="/css/legal.css"]')).toHaveAttribute('rel', 'stylesheet');
  await page.locator('.skip-link').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await expect(page).toHaveURL(missing + '#main');
  await page.getByRole('link', { name: 'Back to TidyMapper' }).click();
  await expect(page).toHaveURL(root + 'index.html');
  await expect(page.locator('.hero-actions')).toBeVisible();
});

test('the headline is visible before the app boots and both actions fit a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route('**/js/main.js', r => r.abort());
  await page.goto('http://localhost:8124/', { waitUntil: 'commit' });
  await page.waitForLoadState('load');
  await page.evaluate(() => document.fonts.ready);
  expect(await page.locator('#start h1').isVisible()).toBe(true);
  for (const button of await page.locator('.hero-actions button').all()) {
    await expect(button).toBeInViewport({ ratio: 1 });
  }
});
