import { test, expect } from './fixtures.mjs';

/* What the first everyday tester stumbled over, 12-30 (docs/HANDOFF.md). */
async function openPantry(page) {
  await page.goto('/index.html');
  await page.evaluate(async () => {
    localStorage.setItem('tm_v3d_guide', '1');
    const [{ state }, { normalizeAi }, { buildResults }, { go }] = await Promise.all([
      import('/js/state.js'), import('/js/plan.js'), import('/js/screens/results.js'), import('/js/router.js'),
    ]);
    const it = (name, more) => ({ name, size: 'm', flags: [], ...more });
    const row = (level, zone, items, shelfIndex) => ({ level, zone, surface: 'shelf', items, shelfIndex, icon: 'alignCenter', why: 'Because.' });
    state.space = 'pantry'; state.setup = 'reachin'; state.setupTouched = true;
    state.dims = { w_in: 36, h_in: 80, d_in: 14, measured: true };
    state.ai = normalizeAi({
      spaceType: 'Pantry', summary: 'x', categories: [],
      map: [
        row('Top shelf', 'Cereal boxes · Crackers', ['Cereal boxes', 'Crackers', 'Granola bars', 'Pasta', 'Peanut butter', 'Tea', 'Coffee', 'Honey'].map((n) => it(n)), 0),
        row('Lower shelf', 'Chip bags · Canned soup', [it('Chip bags', { unsure: true }), it('Canned soup')], 1),
      ],
      geometry: { unit: 'in', width: 36, height: 80, depth: 14, shelfCount: 2, estimated: false },
      steps: [{ task: 'Wipe it down', time: '5 min', why: 'x', rows: [0] }],
    });
    state.planMeta = { model: 'claude', source: 'ai', analyzedAt: 1 };
    buildResults(); go('results');
    document.querySelectorAll('.chapter.collapsed').forEach((c) => c.classList.remove('collapsed'));
  });
}

test('a shelf says what goes at the back and what goes in front, and its list matches', async ({ page }) => {
  await openPantry(page);
  const shelf = page.locator('#res-map .shelf[data-row="0"]');
  await expect(shelf.locator('.map-rank[data-where="back"] .mi-name')).toHaveText(['Cereal boxes', 'Crackers', 'Granola bars', 'Pasta']);
  await expect(shelf.locator('.map-rank[data-where="front"] .mi')).toHaveCount(4);
  // One shelf to look at: each row in one line, and one board edge under both.
  const drawn = await shelf.evaluate((el) => ({
    lines: [...el.querySelectorAll('.map-rank')].map((r) => new Set([...r.querySelectorAll('.mi')].map((m) => Math.round(m.getBoundingClientRect().top))).size),
    edges: [...el.querySelectorAll('.map-ranks, .map-ranks *')].filter((n) => parseFloat(getComputedStyle(n).borderBottomWidth) >= 5).length,
  }));
  expect(drawn).toEqual({ lines: [1, 1], edges: 1 });
  await shelf.locator('.shelf-head').click();
  const listed = (await shelf.locator('.zone').innerText()).split(' · ');
  expect(listed).toHaveLength(await shelf.locator('.mi').count());

  const low = page.locator('#res-map .shelf[data-row="1"]');
  await expect(low.locator('.mi', { hasText: 'Chip bags' })).toContainText('not sure');
  await low.locator('.shelf-head').click();
  await expect(low.locator('.shelf-why')).toContainText('Not sure from your photo: Chip bags');
});

test('the wall view shows what stands behind, where it can be picked up', async ({ page }) => {
  await openPantry(page);
  await page.evaluate(async () => { await (await import('/js/screens/viewer3d.js')).openViewer3d(); });
  if (await page.locator('#v3d-pad').isVisible()) await page.click('#v3d-mode-btn');
  await expect(page.locator('#v3d-wall')).toBeVisible();
  const reach = await page.evaluate(() => {
    const view = /** @type {any} */ (window).__v3dView;
    return view.items.filter((i) => i.lane > 0).map((i) => {
      i.el.scrollIntoView({ block: 'center' });
      const r = i.el.getBoundingClientRect(), at = [0.1, 0.3, 0.5, 0.7, 0.9];
      return at.some((k) => at.some((j) => i.el.contains(document.elementFromPoint(r.left + r.width * k, r.top + r.height * j))));
    });
  });
  expect(reach).toEqual([true, true, true, true]);
});

test('with a thing chosen, only its own bar names a shelf', async ({ page }) => {
  await openPantry(page);
  await page.evaluate(async () => { await (await import('/js/screens/viewer3d.js')).openViewer3d(); });
  if (!(await page.locator('#v3d-pad').isVisible())) await page.click('#v3d-mode-btn');
  await expect(page.locator('#v3d-pad')).toBeVisible();
  await page.click('[data-around="down"]');
  const name = page.locator('#v3d-pad-name');
  await expect(name).toHaveText('Top shelf');
  await expect(name).toBeVisible();
  await page.evaluate(async () => { (await import('/js/screens/viewer3dAround.js')).hideShelfName(true); });
  await expect(name).toBeHidden();
  await page.click('[data-around="down"]');
  await expect(name).toHaveText('Lower shelf');
  await expect(name).toBeHidden();
});

test('a message waits to be read, and a press puts it away', async ({ page }) => {
  await page.goto('/index.html');
  const say = () => page.evaluate(async () => { (await import('/js/ui.js')).toast('Saved.'); });
  await say();
  const toast = page.locator('#toast');
  await page.waitForTimeout(3500);
  await expect(toast).toHaveClass(/show/);
  await toast.getByRole('button', { name: 'Dismiss' }).click();
  await expect(toast).toBeHidden();
  await say();
  await expect(toast).toBeHidden({ timeout: 7000 });
});
