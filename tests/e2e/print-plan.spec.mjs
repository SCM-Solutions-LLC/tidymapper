import { test, expect } from './fixtures.mjs';

/* "Print or save as PDF" is the browser's print dialog over the report, so
   the print stylesheet is the PDF. Before it, the sample plan printed as nine
   pages that opened with the site's Sign in bar and carried every control on
   the report: Mark complete, Skip and Why? on each step, the steps toggle,
   the rating form, the action buttons, the footer. */

async function openSamplePlan(page) {
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'View a sample plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
}

// Stands in for the dialog: headless Chromium's window.print() returns at
// once, and the test needs to know it was called, not to print.
async function stubPrint(page) {
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__printed = 0;
    w.print = () => { w.__printed++; };
  });
}

test('on paper the report keeps the plan and drops the controls', async ({ page }) => {
  await openSamplePlan(page);
  await page.emulateMedia({ media: 'print' });

  const shown = (sel) => page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return 'missing';
    for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).display === 'none') return false;
    return true;
  }, sel);

  for (const sel of ['.appbar', '.site-footer', '.report-toc', '.plan-3d-badge', '.steps-bar',
    '#res-steps .acts', '#res-rate', '#res-actions', '.v3d-cta', '.shop-actions']) {
    expect(await shown(sel), `${sel} prints`).toBe(false);
  }
  for (const sel of ['#plan-hero-img', '#res-map .shelf', '#res-steps .task', '.print-colophon']) {
    expect(await shown(sel), `${sel} is missing from the printout`).toBe(true);
  }
  // A step's reason is a tap away on screen and the only copy on paper.
  expect(await shown('#res-steps .step-tip .why2')).toBe(true);

  // The masthead's band is a full-bleed shadow on screen and ink on paper.
  const band = await page.evaluate(() => getComputedStyle(document.querySelector('.report-mast')).boxShadow);
  expect(band).toBe('none');
});

test('every step prints when the screen was showing one at a time', async ({ page }) => {
  await openSamplePlan(page);
  await page.evaluate(() => /** @type {any} */ (window).setStepsView('focus'));
  await page.emulateMedia({ media: 'print' });
  const hidden = await page.evaluate(() =>
    [...document.querySelectorAll('#res-steps .task')].filter((t) => getComputedStyle(t).display === 'none').length);
  expect(hidden).toBe(0);
});

test('the report and Save & share both offer Print or save as PDF', async ({ page }) => {
  await openSamplePlan(page);
  await stubPrint(page);
  await page.locator('#res-actions').getByRole('button', { name: 'Print or save as PDF' }).click();
  await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__printed)).toBe(1);

  /* From Save & share the screen on show is the save options; printing there
     would print those. It goes back to the report first. */
  await page.evaluate(() => /** @type {any} */ (window).go('save'));
  await expect(page.locator('#screen-save')).toHaveClass(/active/);
  await page.locator('#screen-save').getByText('Print or save as PDF').click();
  await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__printed)).toBe(2);
  await expect(page.locator('#screen-results')).toHaveClass(/active/);
});
