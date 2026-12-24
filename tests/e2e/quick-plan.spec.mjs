import { test, expect } from './fixtures.mjs';
import { fileURLToPath } from 'node:url';

/* "Build my plan now" on the photos step (2026-12-24): a photo, one safety
   question, then the same analysis Review starts. */

const PHOTO = fileURLToPath(new URL('../../assets/photos/ex-cab-before.webp', import.meta.url));
const SCAN = {
  seenSetup: 'walkin', shelfCount: 5, size: { w_in: 72, h_in: 84, d_in: 50 },
  containers: [], categories: ['Canned goods'],
  items: [{ name: 'Black beans', shelf: 2, count: 4, flags: [] }],
};
const PLAN = {
  spaceType: 'Pantry', summary: 'A test plan from the mocked backend.', categories: ['Canned goods'],
  map: [{ level: 'Top shelf', icon: 'up', zone: 'Backstock', why: 'Rarely reached.', eye: false, shelfIndex: 0,
    safety: { flag: null, why: null }, items: [{ name: 'Canned goods', size: 'm', flags: [] }], surface: 'shelf' }],
  geometry: { unit: 'in', width: 72, height: 84, depth: 50, shelfCount: 1, shelfYFracs: [0.1], estimated: true },
  layout: null, safetyNotes: [], productNeeds: [],
  steps: Array.from({ length: 7 }, (_, i) => ({ task: `Step ${i + 1}`, time: '5 min', why: 'It helps.' })),
  time: '45-60 min', cost: '$0',
};

const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function toPhotos(page) {
  const calls = [];
  await page.route('**/functions/v1/analyze-space', async (route) => {
    calls.push(JSON.parse(route.request().postData() || '{}'));
    await route.fulfill(json({ plan: PLAN, model: 'test-model', requestId: 't' }));
  });
  await page.goto('/index.html');
  await page.locator('#screen-landing .btn-primary').first().click();
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  await page.locator('#flow-next').click();
  return calls;
}
const chip = (page, name) => page.locator('#quick-plan-chips').getByRole('button', { name, exact: true });

test('a photo and one answer build the plan, from what the photos showed', async ({ page }) => {
  let release;
  const held = new Promise((r) => { release = r; });
  await page.route('**/functions/v1/scan-space', async (route) => { await held; await route.fulfill(json({ scan: SCAN, model: 't', requestId: 't' })); });
  const calls = await toPhotos(page);
  await expect(page.locator('#quick-plan')).toBeHidden();

  await page.setInputFiles('#photo-input', PHOTO);
  const build = page.locator('#quick-plan-build');
  // The trade-off is said by the button, before it is pressed.
  await expect(page.locator('#quick-plan-tradeoff')).toContainText('may not be as strong');
  await expect(build).toHaveAccessibleDescription(/press Continue instead/);
  // The question can be answered during the read; the button waits for it.
  await chip(page, 'Kids under 10').click();
  await expect(chip(page, 'Kids under 10')).toBeFocused();
  await expect(build).toBeDisabled();
  await expect(build).toHaveText('Reading your photos…');
  release();
  await expect(build).toBeEnabled();
  await build.click();

  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
  expect(calls).toHaveLength(1);
  expect(calls[0].images).toHaveLength(1);
  const { context } = calls[0];
  expect(context.setup).toMatchObject({ id: 'walkin', touched: false });
  expect(context.scan.items[0].name).toBe('Black beans');
  expect(context.household.kids).toMatchObject({ present: true, count: null, ageYears: { min: 0, max: 9 } });
  // The report repeats the answer, not a head count nobody gave.
  await expect(page.locator('#chip-household')).toHaveText('Kids under 10');
  // The loading screen is not in the way: Back is the photos, answer kept.
  await page.goBack();
  await expect(page.locator('#screen-capture')).toHaveClass(/active/);
  await expect(chip(page, 'Kids under 10')).toHaveAttribute('aria-pressed', 'true');
});

test('with no answer it asks for one, and builds nothing', async ({ page }) => {
  const calls = await toPhotos(page);
  await page.setInputFiles('#photo-input', PHOTO);
  // The scan is stubbed to fail here: a quick plan still works without it.
  await expect(page.locator('#photo-scan-note')).toBeVisible();
  await page.locator('#quick-plan-build').click();
  await expect(page.locator('#quick-plan-note')).toContainText('Pick an answer first');
  await expect(page.locator('#screen-capture')).toHaveClass(/active/);
  expect(calls).toHaveLength(0);
  await chip(page, 'None of these').click();
  await expect(page.locator('#quick-plan-note')).toBeEmpty();
  await page.locator('#quick-plan-build').click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
  expect(calls).toHaveLength(1);
  await expect(page.locator('#chip-household')).toBeHidden();
});

test('Continue still walks every question, and Review repeats the quick answer', async ({ page }) => {
  await toPhotos(page);
  await page.setInputFiles('#photo-input', PHOTO);
  await chip(page, 'Dog').click();
  await page.locator('#flow-next').click();
  await expect(page.locator('#screen-setup')).toHaveClass(/active/);
  await page.evaluate(() => /** @type {any} */ (window).go('review'));
  const row = page.locator('#review-rows .wz-rev-row', { hasText: 'Who uses it' });
  await expect(row.locator('.wr-value')).toHaveText('Dog');
  // Counting people on the household step makes the counts theirs.
  await row.getByRole('button', { name: 'Edit' }).click();
  await page.locator('#people-rows .wz-count').first().locator('.wc-btn').last().click();
  await page.locator('#flow-next').click();
  await expect(row.locator('.wr-value')).toHaveText('3 adults · 0 kids · 1 pet');
});

test('taking the last photo out takes the quick plan with it', async ({ page }) => {
  await toPhotos(page);
  await page.setInputFiles('#photo-input', PHOTO);
  await expect(page.locator('#quick-plan')).toBeVisible();
  await page.getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.locator('#quick-plan')).toBeHidden();
});

test('on a phone the first photo brings the whole panel into view, above the Continue bar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await toPhotos(page);
  await page.setInputFiles('#photo-input', PHOTO);
  await expect(page.locator('#photo-scan-note')).toBeVisible();
  const box = await page.evaluate(() => ({
    top: document.getElementById('quick-plan').getBoundingClientRect().top,
    bottom: document.getElementById('quick-plan-build').getBoundingClientRect().bottom,
    foot: document.getElementById('flow-foot').getBoundingClientRect().top,
  }));
  expect(box.top).toBeGreaterThan(0);
  expect(box.bottom).toBeLessThanOrEqual(box.foot);
});
