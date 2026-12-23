import { test, expect } from 'playwright/test';

/* Drawers in the front-on editor (js/wallParts.js, js/wallView.js). A
   dresser, a bank of kitchen drawers, a tool chest and the drawers under a
   bed are packed the way shelves are: each drawer is looked into from the
   front, a thing is dragged from one to another, and a drawer opens from
   above, which is how a drawer is really seen. Saawan, 12-18: "whether it is
   in a garage or in the fridge or anywhere in between, or the closet". */

const DRAWERS = [
  ['drawers', 'tower', 'drawer-bank'], ['drawers', 'incounter', 'drawer-bank'], ['drawers', 'sideboard', 'drawer-bank'],
  ['dresser', 'dresser', 'drawer-bank'], ['dresser', 'chest', 'drawer-bank'], ['dresser', 'underbed', 'under-bed'],
  ['workbench', 'toolchest', 'drawer-bank'],
];

async function openSpace(page, space, setup, layout) {
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof window.openPlanView === 'function');
  await page.evaluate(async ([sp, id]) => {
    const [{ scenarioKeyFor }, { getDemoScenario }, { normalizeAi }, { state }] = await Promise.all([
      import('/js/wizard-data.js'), import('/js/demo-scenarios.js'), import('/js/plan.js'), import('/js/state.js'),
    ]);
    state.space = sp; state.setup = id; state.dims = null;
    state.ai = normalizeAi(getDemoScenario(scenarioKeyFor(sp, id), null, { kids: { present: 'no' }, pets: { present: 'no' }, mobility: [] }, null, id));
    await window.openPlanView();
  }, [space, setup]);
  await page.locator(`#v3d-wall[data-layout="${layout}"]`).waitFor({ state: 'attached', timeout: 20_000 });
  await page.locator('#v3d-wall').scrollIntoViewIfNeeded();
}

/* Every drawer's box as drawn, and what stands in it. */
const boxes = (page) => page.evaluate(() => {
  const v = window.__v3dView;
  const fronts = [...document.querySelectorAll('#v3d-wall .wv-drawer-box')].map((el) => el.getBoundingClientRect());
  return v.surfaces.filter((s) => s.kind === 'drawer').map((sf, k) => {
    const f = fronts[k];
    return { key: sf.key, box: [f.x, f.y, f.right, f.bottom], things: v.items.filter((i) => i.sk === sf.key).map((i) => {
      const r = i.el.getBoundingClientRect();
      return { id: i.id, name: i.name, rect: [r.x, r.y, r.right, r.bottom], loose: !i.organizer && !i.container };
    }) };
  });
});

for (const [space, setup, layout] of DRAWERS) {
  test(`${space} / ${setup}: every drawer is a box with its things standing inside it`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openSpace(page, space, setup, layout);
    await expect(page.locator('#v3d-canvas')).toBeHidden();
    const drawn = await boxes(page);
    expect(drawn.length).toBeGreaterThan(1);
    let things = 0;
    for (const d of drawn) {
      for (const t of d.things) {
        things++;
        expect(t.rect[0], `${t.name} left`).toBeGreaterThanOrEqual(d.box[0] - 1);
        expect(t.rect[2], `${t.name} right`).toBeLessThanOrEqual(d.box[2] + 1);
        expect(t.rect[1], `${t.name} top`).toBeGreaterThanOrEqual(d.box[1] - 1);
        expect(t.rect[3], `${t.name} bottom`).toBeLessThanOrEqual(d.box[3] + 1);
      }
    }
    expect(things).toBeGreaterThan(3);
    // The plan put each thing in its drawer, so none is flagged too tall for it.
    await expect(page.locator('#v3d-wall .wv-item.wv-tall')).toHaveCount(0);
    await expect(page.locator('#v3d-title')).toContainText('drawer by drawer');
    await expect(page.locator('#v3d-intro')).toContainText("a drawer's name to see that drawer from above");
    await expect(page.locator('#v3d-intro')).not.toContainText('shelf');
    expect(errors).toEqual([]);
  });
}

test('a dresser: things stand on its top, one is dragged into another drawer, and a drawer opens from above', async ({ page }) => {
  await openSpace(page, 'dresser', 'dresser', 'drawer-bank');
  // The top is a top: what is on it stands on the unit, above every drawer.
  const top = await page.evaluate(() => {
    const v = window.__v3dView;
    const sf = v.surfaces.find((s) => s.part === 'worktop');
    const slab = document.querySelector('#v3d-wall .wv-worktop').getBoundingClientRect();
    return { key: sf.key, slab: slab.y, feet: v.items.filter((i) => i.sk === sf.key).map((i) => i.el.getBoundingClientRect().bottom) };
  });
  expect(top.feet.length).toBeGreaterThan(0);
  // (a little way back from its front edge, so a few pixels under the edge's line)
  for (const y of top.feet) expect(Math.abs(y - top.slab)).toBeLessThan(12);

  // Drag a thing from one drawer into the next one down.
  const drawn = await boxes(page);
  const from = drawn[0], to = drawn[1];
  const thing = from.things[from.things.length - 1];
  const a = [(thing.rect[0] + thing.rect[2]) / 2, (thing.rect[1] + thing.rect[3]) / 2];
  const b = [to.box[2] - 40, (to.box[1] + to.box[3]) / 2];
  await page.mouse.move(...a);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(a[0] + (b[0] - a[0]) * i / 10, a[1] + (b[1] - a[1]) * i / 10);
  await page.mouse.up();
  await page.waitForTimeout(550);
  const after = await boxes(page);
  expect(after[1].things.map((t) => t.id)).toContain(thing.id);
  expect(after[0].things.map((t) => t.id)).not.toContain(thing.id);
  const moved = after[1].things.find((t) => t.id === thing.id);
  expect(moved.rect[1]).toBeGreaterThanOrEqual(after[1].box[1] - 1);
  expect(moved.rect[3]).toBeLessThanOrEqual(after[1].box[3] + 1);

  // The drawer from above: its own words on the edges, and a bin put in it there.
  await page.locator(`.wv-zone[data-key="${to.key}"]`).click();
  await expect(page.locator('.wv-top')).toBeVisible();
  await expect(page.locator('.wv-top-edge').first()).toHaveText('Back of the drawer');
  await expect(page.locator('.wv-topi')).toHaveCount(after[1].things.length);
  await page.locator('#v3d-bin-btn').click();
  await expect(page.locator('.wv-topi-bin')).toHaveCount(1);
  await page.locator('.wv-top-back').click();
  const bin = await page.evaluate(() => {
    const v = window.__v3dView, b = v.items.find((i) => i.container), r = b.el.getBoundingClientRect();
    return { sk: b.sk, rect: [r.x, r.y, r.right, r.bottom] };
  });
  expect(bin.sk).toBe(to.key);
  const home = (await boxes(page))[1].box;
  expect(bin.rect[0]).toBeGreaterThanOrEqual(home[0] - 1);
  expect(bin.rect[2]).toBeLessThanOrEqual(home[2] + 1);

  // The move bar speaks of drawers.
  await page.locator(`.wv-item[data-item-id="${thing.id}"]`).click();
  await expect(page.locator('#v3d-move [data-move="up"]')).toHaveAttribute('aria-label', 'Up a drawer');
  await page.locator('#v3d-move [data-move="done"]').click();

  await page.locator('#v3d-save').click();
  await expect(page.locator('#toast')).toContainText('Arrangement saved');
});

test('a tap in the open space over a dresser puts an added thing on its top', async ({ page }) => {
  // The 12-23 QA pass: only a thin strip along the edge took the tap, so an
  // added thing could not be put on top the way anyone would try it.
  await openSpace(page, 'dresser', 'dresser', 'drawer-bank');
  await page.locator('#v3d-own-btn').click();
  await page.locator('#v3d-own-name').fill('Jewelry box');
  await page.locator('#v3d-own-form button[type="submit"]').click();
  const top = await page.evaluate(() => window.__v3dView.surfaces.find((s) => s.kind !== 'drawer').key);
  const at = await page.evaluate((k) => window.__v3dView.pointOn(k, 0.75, 0.5), top);
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => page.evaluate(() => window.__v3dView.items.filter((i) => i.own).map((i) => i.sk))).toEqual([top]);
});

test('under a bed the drawers lie side by side, and the move bar goes to the next one', async ({ page }) => {
  await openSpace(page, 'dresser', 'underbed', 'under-bed');
  const drawn = await boxes(page);
  // Side by side at one height, left to right, under the mattress.
  for (let k = 1; k < drawn.length; k++) {
    expect(drawn[k].box[0]).toBeGreaterThan(drawn[k - 1].box[2] - 1);
    expect(Math.abs(drawn[k].box[1] - drawn[0].box[1])).toBeLessThan(1);
  }
  const mattress = await page.locator('#v3d-wall .wv-mattress').boundingBox();
  expect(mattress.y + mattress.height).toBeLessThanOrEqual(drawn[0].box[1] + 1);

  const thing = drawn[0].things.find((t) => t.loose) || drawn[0].things[0];
  await page.locator(`.wv-item[data-item-id="${thing.id}"]`).click({ position: { x: 6, y: 6 } });
  const down = page.locator('#v3d-move [data-move="down"]');
  await expect(down).toHaveAttribute('aria-label', 'To the next drawer');
  await expect(page.locator('#v3d-move [data-move="up"]')).toHaveAttribute('aria-label', 'To the drawer before');
  await down.click();
  const after = await boxes(page);
  expect(after[1].things.map((t) => t.id)).toContain(thing.id);
});

test('the plan\'s buttons into the drawing speak of drawers for a dresser and of shelves for a pantry', async ({ page }) => {
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof window.openPlanView === 'function');
  const words = (space, setup) => page.evaluate(async ([sp, id]) => {
    const [{ scenarioKeyFor }, { getDemoScenario }, { normalizeAi }, { state }, { syncPlanViewLabels }] = await Promise.all([
      import('/js/wizard-data.js'), import('/js/demo-scenarios.js'), import('/js/plan.js'), import('/js/state.js'), import('/js/screens/results.js'),
    ]);
    state.space = sp; state.setup = id; state.dims = null;
    state.ai = normalizeAi(getDemoScenario(scenarioKeyFor(sp, id), null, { kids: { present: 'no' }, pets: { present: 'no' }, mobility: [] }, null, id));
    syncPlanViewLabels();
    return [...document.querySelectorAll('[data-plan-view-wall]')].map((el) => el.textContent);
  }, [space, setup]);
  const dresser = await words('dresser', 'dresser');
  expect(dresser).toContain('Arrange drawers');
  expect(dresser).toContain('Arrange it drawer by drawer');
  expect(dresser.join(' ')).not.toMatch(/shel|3D view|in 3D$/);
  const pantry = await words('pantry', 'reachin');
  expect(pantry).toContain('Arrange shelves');
  expect(pantry.join(' ')).not.toMatch(/drawer/);
});
