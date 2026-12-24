import { test, expect } from './fixtures.mjs';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

/* The tidy-up reminder: from the finished plan to the reader's calendar. */
async function openSamplePlan(page) {
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'View a sample plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
}
const modal = (page) => page.locator('#reminder-modal');

test('the choices reach both the Google link and the calendar file', async ({ page }) => {
  await openSamplePlan(page);
  await page.getByRole('button', { name: 'Set a reminder' }).click();
  await expect(modal(page)).toBeVisible();
  await modal(page).getByRole('button', { name: 'Every month' }).click();
  await page.selectOption('#rem-day', { label: 'Saturday' });
  await page.fill('#rem-time', '18:30');
  await expect(page.locator('#rem-when')).toContainText(/Saturday, .* at 6:30\sPM\. Then the first Saturday of each month\./);

  const q = new URL(await page.locator('#rem-google').getAttribute('href')).searchParams;
  expect(q.get('recur')).toBe('RRULE:FREQ=MONTHLY;BYDAY=1SA');
  expect(q.get('dates')).toMatch(/T183000\//);

  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Apple, Outlook or other calendar' }).click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/-reminder\.ics$/);
  const ics = await readFile(await file.path(), 'utf8');
  expect(ics).toContain('RRULE:FREQ=MONTHLY;BYDAY=1SA');
  expect(ics).toMatch(/DTSTART:\d{8}T183000/);
  await expect(modal(page)).toBeHidden();
  await expect(page.locator('#toast')).toContainText('Open it to add the reminder');
});

test('the dialog keeps focus inside, passes axe, and Escape and Back close it', async ({ page }) => {
  await openSamplePlan(page);
  await page.evaluate(() => /** @type {any} */ (window).go('save'));
  const opener = page.locator('#save-opts .opt', { hasText: 'Set a tidy-up reminder' });
  await opener.click();
  await expect(page.locator('#rem-title')).toBeFocused();
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement.closest('#reminder-modal'))).toBe(true);
  }
  const { violations } = await new AxeBuilder({ page }).include('#reminder-modal').analyze();
  expect(violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(modal(page)).toBeHidden();
  await expect(opener).toBeFocused();

  await opener.click();
  await page.goBack();
  await expect(modal(page)).toBeHidden();
  await expect(page.locator('#screen-save')).toHaveClass(/active/);
});
