import { test, expect } from './fixtures.mjs';
import AxeBuilder from '@axe-core/playwright';
import { expandChapters, waitForFiniteAnimations } from './helpers.mjs';

/* WCAG 2 A/AA regression guard.

   The contrast pass that shipped with the semantic colour roles took this suite
   from 23 violations to zero; without a scan in the repo, the next token edit
   puts them back silently. So the whole reachable surface is scanned once —
   every wizard step, the report, the screens past it, the auth modal and the
   five legal documents.

   The broad scan runs at desktop width. Check compact shelf controls
   separately at phone widths where the layout changes. */

async function axeScan(page) {
  await waitForFiniteAnimations(page);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  // Reported as id + first offending node so a failure names the fix, not a count.
  return violations.map((v) => `${v.id} (${v.impact}) — ${v.nodes.length} node(s), first: ${v.nodes[0]?.target.join(' ')}`);
}

const next = (page) => page.locator('#flow-next').click();

/* One walk through the wizard, scanning where it stands after each answer.
   Re-driving from the landing page per screen costs ~8s a step and buys
   nothing: the DOM at step N is the same either way. */
const WIZARD_STEPS = [
  ['space', async (page) => page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click()],
  ['capture', null],
  ['setup', async (page) => expect(page.locator('#setup-cards .wz-setup.sel')).toHaveCount(1)],
  ['measure', async (page) => {
    await page.fill('#m-num-w', '3');
    await page.fill('#m-num-h', '6');
    await page.fill('#m-num-d', '1.33');
    await page.locator('#m-num-d').blur();
  }],
  ['household', async (page) => {
    await page.locator('.wz-count', { hasText: 'Kids' }).locator('.wc-btn[data-d="1"]').click();
    await page.locator('#mobility-chips .chip').first().click();
  }],
  ['contents', async (page) => page.locator('#contents-chips .chip').first().click()],
  ['goals', async (page) => page.locator('#goal-list .wz-goal').first().click()],
  ['style', async (page) => page.locator('#style-cards .wz-style').first().click()],
  ['effort', async (page) => page.locator('#effort-cards .wz-effort').first().click()],
  ['shopping', async (page) => page.locator('#shopping-cards .wz-shop', { hasText: 'Open to a few ideas' }).first().click()],
  ['review', null],
];

test('landing and every wizard step pass WCAG 2 A/AA', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/index.html');
  await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (_) {} });
  await page.goto('/index.html');

  expect(await axeScan(page), 'landing').toEqual([]);

  await page.locator('#screen-landing .btn-primary').first().click();
  for (const [screen, answer] of WIZARD_STEPS) {
    await expect(page.locator(`#screen-${screen}`)).toHaveClass(/active/);
    if (answer) await answer(page);
    expect(await axeScan(page), `wizard/${screen}`).toEqual([]);
    if (screen !== 'review') await next(page);
  }

  await expect(page.locator('#flow-next')).toContainText('Build my plan');
  await next(page);
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
  // Folded chapters hide most of the report from axe; open them the way a
  // reader does, so the scan covers the content rather than four headings.
  await expandChapters(page);
  expect(await axeScan(page), 'results').toEqual([]);
});

test('the screens past the report pass WCAG 2 A/AA', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'View a sample plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/);

  for (const screen of ['customize', 'save', 'feedback', 'done', 'products']) {
    await page.evaluate((s) => window.go(s), screen);
    await expect(page.locator(`#screen-${screen}`)).toHaveClass(/active/);
    expect(await axeScan(page), screen).toEqual([]);
  }

  // The sign-in modal, which axe should see as a labelled dialog.
  await page.evaluate(() => window.go('landing'));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await axeScan(page), 'auth modal').toEqual([]);
  await page.keyboard.press('Escape');

  /* The legal documents are separate pages with their own head and shell, so
     nothing above covers them. They are also the pages a reader is most likely
     to arrive at with a screen reader — an accessibility statement that fails
     an accessibility scan is the worst version of this. */
  for (const doc of ['privacy', 'terms', 'security', 'cookies', 'accessibility']) {
    await page.goto(`/${doc}.html`);
    expect(await axeScan(page), `${doc}.html`).toEqual([]);
  }
});

test('confirmations announce, and single-select cards expose their state', async ({ page }) => {
  /* Neither check is something axe makes. A toast with no live region is valid
     HTML that a screen reader never speaks, and a selected card marked only by
     a CSS class is a button that looks chosen and reads unchosen. */
  await page.goto('/index.html');
  const toast = page.locator('#toast');
  await expect(toast).toHaveAttribute('role', 'status');
  await expect(toast).toHaveAttribute('aria-live', 'polite');

  await page.locator('#screen-landing .btn-primary').first().click();
  await page.evaluate(() => window.go('effort'));
  const effort = page.locator('#effort-cards .wz-effort');
  await expect(effort.first()).toHaveAttribute('aria-pressed', /true|false/);
  await effort.nth(1).click();
  await expect(effort.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(effort.first()).toHaveAttribute('aria-pressed', 'false');

  await page.evaluate(() => window.go('shopping'));
  const shopping = page.locator('#shopping-cards .wz-shop');
  await shopping.nth(1).click();
  await expect(shopping.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(shopping.first()).toHaveAttribute('aria-pressed', 'false');
});

test('reduced motion keeps wizard steps and dialogs still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/index.html');
  await page.click('#nav-cta');
  await expect(page.locator('#screen-space.active')).toHaveCSS('animation-name', 'none');
  await page.click('#acct-signin');
  await expect(page.locator('#auth-modal .modal')).toHaveCSS('animation-name', 'none');
});

for (const width of [320, 390]) {
  test(`at ${width}px every shelf label is a usable target`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/index.html');
    await page.getByRole('button', { name: 'View a sample plan' }).click();
    await page.locator('.appbar .btn-primary.results-only').click();
    const labels = page.locator('#v3d-wall .wv-zone');
    await expect(labels.first()).toBeVisible();
    await waitForFiniteAnimations(page);
    for (const label of await labels.all()) {
      const box = await label.boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(24);
      expect(box.width).toBeGreaterThanOrEqual(24);
    }
    const { violations } = await new AxeBuilder({ page }).include('#v3d-wall .wv-zone').withRules(['target-size']).analyze();
    expect(violations).toEqual([]);
  });
}
