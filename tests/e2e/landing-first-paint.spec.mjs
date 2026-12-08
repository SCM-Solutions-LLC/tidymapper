import { test, expect } from 'playwright/test';

/* Talha's Lighthouse run (QA, 12-08) scored the landing page 53-61. The
   landing screen faded in from opacity 0 at first paint, so its largest text
   did not count as painted until the boot scripts ran, and the simulated LCP
   came out at 6.6s. The rise is for moving between screens, not for arriving. */
const anim = page => page.locator('#screen-landing').evaluate(el => {
  const cs = getComputedStyle(el);
  return { name: cs.animationName, opacity: cs.opacity };
});

test('the landing page is visible at first paint and rises in only when you come back to it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/index.html');
  expect(await anim(page)).toEqual({ name: 'none', opacity: '1' });

  await page.evaluate(() => import('./js/router.js').then(m => m.go('products')));
  await expect(page.locator('#screen-products')).toHaveClass(/entering/);
  await page.evaluate(() => import('./js/router.js').then(m => m.go('landing')));
  await expect(page.locator('#screen-landing')).toHaveClass(/entering/);
  expect((await anim(page)).name).toBe('rise');
});
