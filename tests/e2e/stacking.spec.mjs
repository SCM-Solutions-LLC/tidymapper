import { test, expect } from 'playwright/test';

/* One thing on top of another. Saawan, 12-25: "people even place products on
   top of each other so is that something that will be taken into account as
   well?" (js/stacking.js says what can stand on what, js/wallView.js draws
   it, and js/planOverview.js shows it on the plan.) */

const FRIDGE = {
  spaceType: 'Fridge', summary: 'A fridge.', cats: ['Drinks'], problems: [], opportunities: [],
  map: [
    { shelfIndex: 0, lv: 'Top shelf', surface: 'shelf', zone: 'Leftovers', items: ['Takeout containers', 'Shredded cheese', 'Cream cheese', 'Eggs'] },
    { shelfIndex: 1, lv: 'Middle shelf', surface: 'shelf', zone: 'Drinks', items: ['Sparkling water cans', 'Beer bottles'] },
    { shelfIndex: 2, lv: 'Crisper drawer', surface: 'drawer', zone: 'Produce', items: ['Potatoes', 'Carrots'] },
    { shelfIndex: 3, lv: 'Left door: top bin', surface: 'door', zone: 'Condiments', items: ['Ketchup'] },
  ].map((m) => ({ ...m, why: 'Because.', eye: false, ic: 'alignCenter', safety: { flag: null, why: null }, items: m.items.map((name) => ({ name, size: 'm', flags: [] })) })),
  layout: { type: 'fridge', sections: [] },
  geometry: { unit: 'in', width: 36, height: 69, depth: 24, shelfCount: 4, estimated: true }, steps: [], observed: true,
};

async function openPlan(page) {
  await page.addInitScript(() => { try { localStorage.setItem('tm_v3d_guide', '1'); } catch { /* private mode */ } });
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof window.openPlanView === 'function');
  await page.evaluate(async (plan) => {
    const [{ normalizeAi }, { state }, results, { go }] = await Promise.all([
      import('/js/plan.js'), import('/js/state.js'), import('/js/screens/results.js'), import('/js/router.js'),
    ]);
    state.space = 'fridge'; state.setup = 'frenchdoor'; state.dims = null; state.ai = normalizeAi(plan);
    results.buildResults();
    go('results');
  }, FRIDGE);
}
async function openWall(page) {
  await page.evaluate(() => window.openPlanView());
  await page.locator('#v3d-wall[data-layout="fridge"]').waitFor({ state: 'attached', timeout: 20_000 });
  await page.locator('#v3d-wall').scrollIntoViewIfNeeded();
}
const thing = (page, name) => page.locator(`.wv-item[aria-label^="${name},"]`).first();
const spotOf = (page, name) => page.evaluate((n) => {
  const v = window.__v3dView, i = v.items.find((q) => (q.name || q.userData.name) === n);
  return v.placements().find((p) => p.itemId === (i.id && i.el ? i.id : i.userData.itemId));
}, name);

/* Held over the middle of `host`, its foot at the other's top. */
async function dropOn(page, item, host) {
  await host.scrollIntoViewIfNeeded();
  const a = await item.boundingBox(), b = await host.boundingBox();
  const from = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
  const to = { x: b.x + b.width / 2, y: b.y - a.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(from.x + (to.x - from.x) * i / 12, from.y + (to.y - from.y) * i / 12);
}
/* Whether `top` is drawn standing on `host`: over it, foot on its top. */
const standsOn = async (top, host) => {
  const a = await top.boundingBox(), b = await host.boundingBox();
  return Math.abs((a.x + a.width / 2) - (b.x + b.width / 2)) < 6 && Math.abs((a.y + a.height) - b.y) < 6;
};

test('a thing let go on top of another stays there, goes where it goes, and is saved', async ({ page }) => {
  await openPlan(page);
  await openWall(page);
  const cheese = thing(page, 'Shredded cheese'), box = thing(page, 'Takeout containers');
  await dropOn(page, cheese, box);
  await expect(box).toHaveClass(/wv-onto/);
  await page.mouse.up();
  await expect(cheese).toHaveAttribute('aria-label', /on top of Takeout containers/);
  await expect.poll(() => standsOn(cheese, box)).toBe(true);
  expect((await spotOf(page, 'Shredded cheese')).spot).toMatch(/^on:0-0-/);

  // The one below moves, and what is on it comes along.
  await box.focus();
  await page.keyboard.press('ArrowDown');
  await expect(cheese).toHaveAttribute('aria-label', /Middle shelf, on top of Takeout containers/);
  await expect.poll(() => standsOn(cheese, box)).toBe(true);

  // Through the 3D preview, where it is drawn on top too, and back.
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-canvas[data-layout]').waitFor({ state: 'attached', timeout: 30_000 });
  const lifted = await page.evaluate(() => {
    const at = (n) => window.__v3dView.items.find((m) => m.userData.name === n);
    const top = at('Shredded cheese'), host = at('Takeout containers');
    return { dx: Math.abs(top.position.x - host.position.x), gap: (top.position.y - top.scale.y / 2) - (host.position.y + host.scale.y / 2) };
  });
  expect(lifted.dx).toBeLessThan(6);
  expect(Math.abs(lifted.gap)).toBeLessThan(0.6);
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-wall[data-layout]').waitFor({ state: 'attached' });
  await expect(cheese).toHaveAttribute('aria-label', /on top of Takeout containers/);

  // Saved: the plan's own drawing and its list show it, before anything reloads.
  await page.locator('#v3d-save').click();
  await expect(page.locator('#plan-overview .ov-spot[data-row="1"]')).toHaveAttribute('aria-label', /Shredded cheese on Takeout containers/);
  await expect(page.locator('#plan-overview .ov-spot[data-row="1"] svg[data-group="stack"]')).toHaveCount(1);
  await expect(page.locator('#plan-overview .ov-spot[data-row="0"]')).not.toHaveAttribute('aria-label', /Shredded cheese/);
  await expect(page.locator('#res-map .shelf[data-row="1"]')).toContainText('Shredded cheese');
  await expect(page.locator('#res-map .shelf[data-row="0"]')).not.toContainText('Shredded cheese');
  await expect(page.locator('#plan-own')).toBeAttached();
  await expect(page.locator('#plan-own')).not.toHaveAttribute('hidden', /.*/);
  // And there again when it is opened again.
  await page.evaluate(async () => { (await import('/js/screens/viewer3d.js')).disposeViewer3d(); });
  await openWall(page);
  await expect(cheese).toHaveAttribute('aria-label', /on top of Takeout containers/);
});

test('nothing is stacked on eggs or a bottle: it goes beside', async ({ page }) => {
  await openPlan(page);
  await openWall(page);
  for (const host of ['Eggs', 'Beer bottles']) {
    await dropOn(page, thing(page, 'Cream cheese'), thing(page, host));
    await expect(thing(page, host)).not.toHaveClass(/wv-onto/);
    await page.mouse.up();
    expect((await spotOf(page, 'Cream cheese')).spot).toBeUndefined();
  }
});

test('the Stack button does the same without dragging, and takes it down again', async ({ page }) => {
  await openPlan(page);
  await openWall(page);
  await thing(page, 'Cream cheese').click();
  const btn = page.locator('#v3d-move [data-move="stack"]');
  await expect(btn).toHaveText('Stack');
  await page.waitForTimeout(450);   // past the bar's guard against the tap that opened it
  await btn.click();
  await expect(thing(page, 'Cream cheese')).toHaveAttribute('aria-label', /on top of/);
  await expect(btn).toHaveText('Take down');
  await btn.click();
  await expect(thing(page, 'Cream cheese')).not.toHaveAttribute('aria-label', /on top of/);
  await thing(page, 'Beer bottles').click();
  await expect(btn).toBeHidden();
});
