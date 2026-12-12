import { test, expect } from './fixtures.mjs';

/* Two items from the QA tester's report (12-08) still open after the first
   round of fixes. */

const gotoStep = (page, id) => page.evaluate((s) => window.go(s), id);

/* Review marked an untouched household, effort and products answer as ours,
   but not an untouched size: the setup's starting measurements read as though
   the visitor had given them. */
test('Review calls an untouched size our default, and a changed one theirs', async ({ page }) => {
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'Plan my space' }).first().click();
  await page.locator('#space-cards button', { hasText: 'Pantry' }).first().click();
  await page.click('#flow-next');   // → photos
  await page.click('#flow-next');   // → setup
  await page.locator('#setup-cards .wz-setup', { hasText: 'Cabinet' }).first().click();
  await page.click('#flow-next');
  await gotoStep(page, 'review');
  const row = page.locator('.wz-rev-row', { hasText: 'Measurements' });
  await expect(row).toContainText('our default');

  await gotoStep(page, 'measure');
  await page.fill('#m-num-w', '4');
  await page.locator('#m-num-w').blur();
  await gotoStep(page, 'review');
  await expect(row).toContainText('4′');
  await expect(row).not.toContainText('our default');
});

/* "What it could look like" kept each shelf to one line, so on a phone the
   zone names past the first two ran off the right edge and the rest were cut
   to "Backup paper go…". Every chip, in every tab, now sits whole inside its
   shelf. */
test('the illustrated layout shows every zone name whole on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/index.html');
  await page.evaluate(() => window.runDemo());
  await expect(page.locator('#screen-results')).toHaveClass(/active/);
  await page.evaluate(() => document.querySelectorAll('.chapter.collapsed').forEach((c) => c.classList.remove('collapsed')));
  const tabs = page.locator('#after-tabs .after-tab');
  const count = await tabs.count();
  expect(count).toBeGreaterThan(1);
  for (let i = 0; i < count; i++) {
    await tabs.nth(i).click();
    const cut = await page.evaluate(() => {
      const out = [];
      for (const shelf of document.querySelectorAll('#after-cabinet .cab-shelf')) {
        const s = shelf.getBoundingClientRect();
        for (const chip of shelf.querySelectorAll('.cab-item')) {
          const c = chip.getBoundingClientRect();
          const nm = chip.querySelector('.nm');
          if (c.right > s.right + 0.5 || c.bottom > s.bottom + 0.5 || (nm && nm.scrollWidth > nm.clientWidth + 1)) {
            out.push(chip.textContent.trim());
          }
        }
      }
      return out;
    });
    expect(cut, `cut off in "${await tabs.nth(i).textContent()}"`).toEqual([]);
  }
});
