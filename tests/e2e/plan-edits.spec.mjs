import { test, expect } from './fixtures.mjs';
import { fakeSession, REF } from './helpers.mjs';

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

/* The catalog changes weekly. Use two clear bins so the reader can choose
   a particular one, then make the shelf too shallow for both of them. */
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  const bin = (id, depth, price) => ({
    id, type: 'clear-bin', name: id, dims_in: { w: 8, h: 4, d: depth },
    price_usd: price, retailer: 'Target', url: 'https://www.target.com/p/' + id,
  });
  await page.route('**/data/catalog.json*', route => route.fulfill({ json: {
    products: [bin('Default-bin', 8, 8), bin('Chosen-bin', 11, 10)],
  }}));
});

/* Every write lands in the one in-memory row a reload will read. Merely
   inspecting localStorage would miss the server copy coming back on reset. */
async function mockAccount(page) {
  const session = fakeSession();
  await page.addInitScript(([key, value]) => localStorage.setItem(key, JSON.stringify(value)),
    ['sb-' + REF + '-auth-token', session]);
  const id = '11111111-2222-4333-8444-555555555555';
  let row;
  await page.route('**/' + REF + '.supabase.co/**', route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (path === '/auth/v1/user') return route.fulfill({ json: session.user });
    if (path !== '/rest/v1/spaces') return route.fulfill({ json: [] });
    if (req.method() === 'GET') return route.fulfill({ json: row });
    row = { ...row, ...req.postDataJSON(), id };
    return route.fulfill({ json: req.method() === 'POST' ? { id } : [{ id }] });
  });
  return () => row;
}

async function pantry(page) {
  await page.goto('/index.html');
  await page.locator('#screen-landing .btn-primary').first().click();
  await page.locator('#space-cards [data-area="pantry"]').click();
  for (let i=0; i<9; i++) await page.locator('#flow-next').click();
  await page.locator('#shopping-cards button', { hasText: 'Open to a few ideas' }).click();
  await page.locator('#flow-next').click();
  await page.locator('#flow-next').click();
  await expect(page.locator('#screen-results')).toBeVisible({ timeout: 25000 });
  await expect(page.locator('#res-upgrades .prod').first()).toContainText('Default-bin');
}

const back = page => page.locator('#screen-viewer3d').getByRole('button', { name: /Back to plan/ }).click();
const open = page => page.locator('.plan-3d-badge').click();
const exported = page => page.evaluate(async () => (await import('/js/planExport.js')).shoppingListText());

for (const signedIn of [false, true]) {
  test('saving and resetting a shallow shelf updates the cart for a ' + (signedIn ? 'member' : 'guest'), async ({ page }) => {
    const stored = signedIn ? await mockAccount(page)
      : () => page.evaluate(() => JSON.parse(localStorage.getItem('tidymap_draft_v2')));
    await pantry(page);
    const product = page.locator('#res-upgrades .prod').first();
    const total = page.locator('#res-shop-total');
    const check = product.getByRole('checkbox');
    await product.locator('summary').click();
    await product.locator('select').selectOption('Chosen-bin');
    await expect(check).toBeChecked();
    await expect(total).toContainText('$20');
    await page.locator('#task-0 .mark').click();

    await open(page);
    await page.locator('#v3d-tab-adjust').click();
    await page.locator('.v3d-adv-title').click();
    await page.locator('#v3d-d').press('Home');
    await expect(page.locator('#v3d-status')).toContainText('Save arrangement');
    await page.locator('#v3d-save').click();
    await expect(page.locator('#v3d-status')).not.toContainText('Save arrangement');
    await expect.poll(async () => (await stored())?.arrangement?.geometry?.depth).toBe(6);
    expect((await stored()).shopping[0]).toMatchObject({ productId: 'Chosen-bin', checked: false, fit: 'no-fit' });
    await back(page);

    for (const reload of [false, true]) {
      if (reload) await page.reload();
      await expect(product).toContainText('Chosen-bin');
      await expect(product).toContainText('Too big for this space');
      await expect(product.locator('.pmeta')).toContainText('6″d');
      await expect(product.locator('.pmore a').first()).toHaveAttribute('href', /max%206%20inch%20deep/);
      await expect(product).not.toContainText('recommended');
      await expect(check).not.toBeChecked();
      await expect(total).not.toContainText('$20');
      await expect(page.locator('#res-shopping')).not.toContainText('Chosen-bin');
      await expect(page.locator('#task-0')).toHaveClass(/done/);
      expect(await exported(page)).not.toContain('Chosen-bin');
    }

    if (!signedIn) {
      page.once('dialog', dialog => dialog.dismiss());
      await check.click();
      await expect(check).not.toBeChecked();
      page.once('dialog', dialog => dialog.accept());
      await check.click();
      await expect(check).toBeChecked();
      await expect(total).toContainText('$20');
      expect(await exported(page)).toContain('Too big for this space');
      expect(await exported(page)).toContain('6″ deep');
    }

    await open(page);
    await expect(page.locator('#v3d-size-line')).toContainText('6″ deep');
    await page.getByRole('button', { name: 'Reset to recommended' }).click();
    await expect(page.locator('#v3d-size-line')).toContainText('1′6″ deep');
    await expect(page.locator('#v3d-save')).toBeDisabled();
    await expect.poll(async () => (await stored()).arrangement).toBeNull();
    expect((await stored()).shopping[0]).toMatchObject({ productId: 'Chosen-bin', checked: true, fit: 'fits' });
    await back(page);
    await page.reload();
    await expect(check).toBeChecked();
    await expect(total).toContainText('$20');
    await expect(product).toContainText('18" shelf depth');
    expect(await exported(page)).toContain('Chosen-bin');
    await open(page);
    await expect(page.locator('#v3d-size-line')).toContainText('1′6″ deep');
  });
}

test('a shortened account plan drops the last removed tick and never counts a completed step as skipped', async ({ page }) => {
  const stored = await mockAccount(page);
  await pantry(page);
  await page.locator('#task-1 .mark').click();
  await expect.poll(() => stored()?.progress.stepsDone[1]).toBe(true);
  await page.locator('#task-3 .quiet').first().click();
  await page.getByRole('button', { name: 'Adjust this plan', exact: true }).last().click();
  await page.locator('#customize-opts button', { hasText: 'Make it faster' }).click();
  await page.locator('#customize-result button').click();
  await expect(page.locator('#prog-text')).toContainText('0 of 5 complete · 1 set aside');
  await expect.poll(() => stored().plan.steps.length).toBe(5);
  expect(stored().progress.stepsDone).toEqual([false, false, false, false, false]);
  const moved = page.locator('#res-steps .task.skipped');
  await expect(moved).toContainText('Move light backups');
  await moved.locator('.mark').click();
  await expect(page.locator('#prog-text')).toHaveText('Step 1 of 5 complete');
  await expect(moved).toHaveCount(0);
  await expect(page.locator('#task-2 .quiet').first()).toHaveText('Skip');
});
