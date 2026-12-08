import { test, expect } from 'playwright/test';

/* Bugs from the December 2026 QA pass that only show in a real page. */

test.beforeEach(async ({ page }) => {
  await page.goto('/index.html');
  await page.evaluate(() => { try { localStorage.clear(); } catch (_) {} });
  await page.goto('/index.html');
});

test('Start over is on the running head during the planner', async ({ page }) => {
  await page.locator('#screen-landing .btn-primary').first().click();
  await expect(page.locator('#appbar-step')).toHaveText('Step 1 of 11');
  await expect(page.locator('.appbar .restart')).toBeVisible();
});

test('"Organize another space" opens a fresh planner, not the homepage', async ({ page }) => {
  await page.evaluate(() => window.runDemo());
  await expect(page.locator('#screen-results')).toHaveClass(/active/);
  await page.evaluate(() => window.go('done'));
  page.once('dialog', d => d.accept());
  await page.locator('#screen-done button', { hasText: 'Organize another space' }).click();
  await expect(page.locator('#screen-space')).toHaveClass(/active/);
  await expect(page.locator('#appbar-step')).toHaveText('Step 1 of 11');
});

test('the sign-in box opens with an empty code field', async ({ page }) => {
  await page.evaluate(() => window.openAuth());
  await page.evaluate(() => {
    document.getElementById('auth-step-code').classList.remove('hide');
    /** @type {HTMLInputElement} */ (document.getElementById('auth-code')).value = '12345678';
  });
  await page.evaluate(() => window.closeAuth());
  await page.evaluate(() => window.openAuth());
  await expect(page.locator('#auth-code')).toHaveValue('');
});

test('"Start another space" on Save & share opens Step 1', async ({ page }) => {
  await page.evaluate(() => window.runDemo());
  await expect(page.locator('#screen-results')).toHaveClass(/active/);
  await page.evaluate(() => window.go('save'));
  page.once('dialog', d => d.accept());
  await page.locator('#screen-save', { hasText: 'Start another space' }).getByText('Start another space').click();
  await expect(page.locator('#screen-space')).toHaveClass(/active/);
});

/* Signed in, a reload on the plan landed on the homepage with nothing restored:
   the draft was written for guests only and nothing pointed at the saved row.
   Now the draft names the row, and the reload reopens it without inserting a
   second copy. The backend is faked; nothing reaches Supabase. */
test('a signed-in reload on the plan reopens the saved space', async ({ page }) => {
  const { fakeSession, REF } = await import('./helpers.mjs');
  const ID = '11111111-2222-4333-8444-555555555555';
  let row = null;
  const posts = [];
  await page.addInitScript(([key, value]) => {
    if (!sessionStorage.getItem('seeded')) { localStorage.clear(); sessionStorage.setItem('seeded', '1'); }
    localStorage.setItem(key, JSON.stringify(value));
  }, [`sb-${REF}-auth-token`, fakeSession()]);
  await page.route(`**/${REF}.supabase.co/**`, async (route) => {
    const req = route.request();
    const url = req.url();
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (/\/auth\/v1\/token/.test(url)) return json(fakeSession());
    if (/\/auth\/v1\/user/.test(url)) return json(fakeSession().user);
    if (/\/rest\/v1\/spaces/.test(url) && req.method() === 'POST') {
      posts.push(url); row = { ...JSON.parse(req.postData() || '{}'), id: ID };
      return json({ id: ID }, 201);
    }
    if (/\/rest\/v1\/spaces/.test(url) && req.method() === 'PATCH') return json([{ id: ID }]);
    if (/\/rest\/v1\/spaces\?select=\*/.test(url) && req.method() === 'GET' && row) return json(row);
    if (/\/rest\/v1\//.test(url)) return json([]);
    return json({});
  });
  await page.goto('/index.html');
  await page.evaluate(() => window.go('space'));
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  for (let i = 0; i < 11; i++) await page.locator('#flow-next').click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 30_000 });
  await expect.poll(() => posts.length).toBe(1);
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 10_000 });
  await page.waitForTimeout(800);
  expect(posts, 'the reload must not insert the space a second time').toHaveLength(1);
});
