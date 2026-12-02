import { test, expect } from 'playwright/test';

/* Visitors did not know the plan comes with a 3D view: the landing showed a
   print of it, captioned, with nothing to press. The showcase now names it and
   opens the sample plan straight into the viewer. three.js is the biggest
   chunk in the app, so it must still load on that tap and never with the
   page, however far the visitor scrolls. */

/* The library and its addons. js/three/viewerOptions.js reaches the landing
   through plan.js and is plain arithmetic, so the directory is not a signal. */
const THREE = /\/vendor\/three\//;

test('the landing 3D showcase opens the sample plan in the viewer, and three.js waits for the tap', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const threeLoads = [];
  page.on('request', r => { if (THREE.test(r.url())) threeLoads.push(r.url()); });

  await page.goto('/index.html');
  const showcase = page.locator('#sample-3d');
  await showcase.scrollIntoViewIfNeeded();
  await expect(showcase.locator('.story-label')).toHaveText('Interactive 3D view');
  await expect(showcase.locator('img')).toHaveJSProperty('complete', true);
  await page.waitForLoadState('networkidle');
  expect(threeLoads, 'three.js loaded before anyone asked for the 3D view').toEqual([]);

  await showcase.getByRole('button', { name: 'Try it in 3D' }).click();

  await expect(page.locator('#screen-viewer3d')).toHaveClass(/active/, { timeout: 20_000 });
  // Set on the line after buildScene returns: the scene was really built.
  await expect(page.locator('#v3d-canvas')).toHaveAttribute('data-layout', /.+/, { timeout: 20_000 });
  expect(threeLoads.length).toBeGreaterThan(0);

  // Back to plan lands on the sample report, which the tap also built.
  await page.locator('.viewer3d-only', { hasText: 'Back to plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/);
  await expect(page.locator('#res-byline')).toContainText(/sample|demo/i);
  expect(errors).toEqual([]);
});

test('the "a 3D view" link in What you get leads to the showcase', async ({ page }) => {
  await page.goto('/index.html');
  await page.locator('#product .sec-sub a[href="#sample-3d"]').click();
  await expect(page.locator('#sample-3d')).toBeInViewport();
});
