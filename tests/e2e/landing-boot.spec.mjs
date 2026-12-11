import { test, expect } from './fixtures.mjs';

/* Lighthouse mobile scored the deployed landing page 83 (12-11). Two causes,
   both on the built site (port 8124), which is what visitors get:

   1. The app's ~150KB of modules downloaded before the hero's text painted,
      and Lighthouse charges every byte requested before that paint to LCP.
      index.html now starts js/main.js after the first contentful paint.
   2. The first paint has only the inlined CSS. The sign-in dialog's `.hide`
      lived in components.css, which loads after that paint, so the dialog
      drew open above the hero and the page jumped 340px when it arrived;
      without landing.css inlined the hero itself drew as one unstyled column.
      Under real throttling that was a layout shift of 0.4 to 0.9. */

const BUILT = 'http://localhost:8124/';

test('on a plain visit the app starts after the first contentful paint', async ({ page }) => {
  await page.goto(BUILT);
  const t = await page.evaluate(() => {
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    const main = performance.getEntriesByType('resource').find((e) => e.name.endsWith('/js/main.js'));
    return { fcp: fcp?.startTime, main: main?.startTime };
  });
  expect(t.fcp, 'no first-contentful-paint entry').toBeGreaterThan(0);
  expect(t.main, 'main.js was never requested').toBeGreaterThan(0);
  expect(t.main, 'main.js was requested before anything painted').toBeGreaterThanOrEqual(t.fcp);
});

test('a visit with a hash starts the app at once and still lands on its step', async ({ page }) => {
  await page.goto(BUILT);
  await page.locator('#screen-landing .btn-primary').first().click();
  await expect(page.locator('#screen-space')).toHaveClass(/active/);
  // A reload on a wizard step carries a hash; it boots without waiting.
  await page.reload();
  await expect(page.locator('#screen-space')).toHaveClass(/active/);
});

for (const width of [390, 1440]) {
  test(`at ${width} the first paint lays out the hero exactly as the finished page does`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const box = () => page.evaluate(() => Object.fromEntries(
      // #main grows once the app builds its screens; the hero is what shifts.
      ['#start', '#start h1', '.hero-lede', '.hero-actions', '.hero-photo'].map((s) => {
        const r = document.querySelector(s).getBoundingClientRect();
        return [s, [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]];
      })));

    // Only the inlined CSS: what a slow phone paints before the rest arrives.
    await page.route(/\/css\/(components|screens|report|landing|app)\.css$/, (r) => r.abort());
    await page.route(/\/js\/main\.js$/, (r) => r.abort());
    await page.goto(BUILT, { waitUntil: 'commit' });
    await page.waitForLoadState('load');
    const first = await box();

    await page.unrouteAll();
    await page.goto(BUILT);
    expect(first).toEqual(await box());
  });
}
