/* Guest draft and recovery flows use local assets and answers only. */
import { test, expect } from './fixtures.mjs';

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

test.beforeEach(async ({ page, baseURL }) => {
  const base = new URL(baseURL);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)) {
    throw new Error('Run these guest-flow tests on the local server.');
  }
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === base.origin ? route.continue() : route.abort();
  });
  await page.goto('/index.html');
});

const next = (page) => page.locator('#flow-next').click();
const completed = (page) => page.locator('#res-steps .task.done .tname').allTextContents();
const draft = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('tidymap_draft_v2')));

async function chooseSpace(page, area) {
  await page.locator('#screen-landing .btn-primary').first().click();
  await page.locator('#space-cards .room-card[data-area="' + area + '"]').click();
  await next(page);
}

async function review(page, area, shopping = false) {
  await chooseSpace(page, area);
  for (const step of [
    'capture',
    'setup',
    'measure',
    'household',
    'contents',
    'goals',
    'style',
    'effort',
    'shopping',
  ]) {
    await expect(page.locator('#screen-' + step)).toBeVisible();
    if (step === 'shopping' && shopping) {
      await page.locator('#shopping-cards button', { hasText: 'Open to a few ideas' }).click();
    }
    await next(page);
  }
  await expect(page.locator('#screen-review')).toBeVisible();
}

async function build(page) {
  await next(page);
  await expect(page.locator('#screen-results')).toBeVisible({ timeout: 25000 });
}

async function sample(page) {
  await page.getByRole('button', { name: 'View a sample plan', exact: true }).click();
  await expect(page.locator('#screen-results')).toBeVisible();
  await expect(page.locator('#res-byline')).toContainText('Sample plan');
}

async function reloadReport(page) {
  await page.reload();
  await expect(page.locator('#screen-results')).toBeVisible({ timeout: 15000 });
}

test('previewing the sample preserves a guest’s workbench plan and progress', async ({ page }) => {
  await review(page, 'workbench');
  await build(page);
  await page.locator('#task-0 .mark').click();
  const title = await page.locator('#res-title').innerText();
  const checked = await completed(page);
  expect(checked).toHaveLength(1);
  await page.locator('.brand').click();
  await sample(page);
  // A fresh visit should resume the guest's own work, even if the preview has its own route.
  await page.goto('/index.html');
  await expect(page.locator('#screen-results')).toBeVisible({ timeout: 15000 });
  expect.soft(await page.locator('#res-title').innerText()).toBe(title);
  expect(await completed(page)).toEqual(checked);
});

for (const preview of [false, true]) {
  test(
    'pantry defaults match Review ' + (preview ? 'after the sample' : 'on a clean visit'),
    async ({ page }) => {
      if (preview) {
        await sample(page);
        await page.locator('.brand').click();
      }
      await review(page, 'pantry');
      const row = page.locator('#review-rows .wz-rev-row', { hasText: 'Measurements' });
      await expect(row).toContainText('3′ wide × 6′6″ tall × 1′6″ deep');
      await build(page);
      const saved = await draft(page);
      expect.soft(saved.ai.geometry).toMatchObject({ width: 36, height: 78, depth: 18 });
      expect(await page.locator('#chip-dims').innerText()).toContain('3′ × 6′6″');
    },
  );
}

test('restarting during a Review edit sends the new space to Photos', async ({ page }) => {
  await review(page, 'workbench');
  await page.locator('#review-rows [data-goto="measure"]').click();
  await expect(page.locator('#screen-measure')).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('button.restart').click();
  await chooseSpace(page, 'pantry');
  await expect(page.locator('.screen.active')).toHaveId('screen-capture');
});

async function markThreeSteps(page) {
  await review(page, 'pantry', true);
  await build(page);
  for (const i of [0, 1, 2]) await page.locator('#task-' + i + ' .mark').click();
  const checked = await completed(page);
  expect(checked).toHaveLength(3);
  return checked;
}

test('the $0 option preserves completed tasks after reload', async ({ page }) => {
  const checked = await markThreeSteps(page);
  const zero = page.getByRole('button', { name: 'Use $0 plan instead' });
  if (!(await zero.isVisible())) await page.locator('#ch-shop .ch-head').click();
  await zero.click();
  await expect(page.locator('#res-upgrades-wrap')).toBeHidden();
  await reloadReport(page);
  expect(await completed(page)).toEqual(checked);
});

test('Make it faster retains ticks only on the same tasks', async ({ page }) => {
  const checked = await markThreeSteps(page);
  await page.getByRole('button', { name: 'Adjust this plan', exact: true }).last().click();
  await page.locator('#customize-opts button', { hasText: 'Make it faster' }).click();
  await page.locator('#customize-result button').click();
  await expect(page.locator('#screen-results')).toBeVisible();
  await reloadReport(page);
  const remaining = await page.locator('#res-steps .tname').allTextContents();
  expect(remaining).toHaveLength(5);
  // The pantry fixture has unique titles. Compare identities, since the order changes.
  expect(await completed(page)).toEqual(remaining.filter((name) => checked.includes(name)));
});

test('visitors can read how photos and notes are processed before entering either', async ({ page }) => {
  await chooseSpace(page, 'pantry');
  const notice = page.locator('#photo-processing');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('Anthropic');
  expect(await notice.evaluate(el => el.getBoundingClientRect().bottom <=
    document.querySelector('#photo-tiles').getBoundingClientRect().top)).toBe(true);
  for (const step of ['capture', 'setup', 'measure']) {
    await expect(page.locator('#screen-' + step)).toBeVisible();
    await next(page);
  }
  await expect(page.locator('#household-notes')).toHaveAccessibleDescription(/Anthropic/);
  await expect(page.locator('#household-notes-privacy')).toBeVisible();
});
