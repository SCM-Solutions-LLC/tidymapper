import { test, expect } from 'playwright/test';
import { ifAsked } from './helpers.mjs';

/* The front-on editor outside the pantry (js/wallView.js wallViewFits).
   Saawan, 12-18: put things in a container and drag it into the space,
   "whether it is in a garage or in the fridge or anywhere in between, or
   the closet". One wall of shelves is the same thing to arrange in a linen
   closet, a bathroom or a garage as it is in a pantry, so each of those
   opens in the wall view with its bins, its added items and its shelves
   seen from above. Spaces with drawers, rods or several walls still open
   in 3D. */

const SHELVED = [
  ['cabinet', 'tallcabK', 'cabinet'], ['cabinet', 'openshelf', 'shelves'],
  ['bathroom', 'wallshelf', 'shelves'], ['linen', 'cabinetL', 'cabinet'], ['linen', 'reachinL', 'shelves'],
  ['garage', 'utility', 'garage-rack'], ['garage', 'wallcab', 'cabinet'], ['workbench', 'wallcabW', 'cabinet'],
];

async function openSpace(page, space, setup) {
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
}

for (const [space, setup, layout] of SHELVED) {
  test(`${space} / ${setup} opens front-on, with every thing of the plan standing inside it`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openSpace(page, space, setup);
    await page.locator(`#v3d-wall[data-layout="${layout}"]`).waitFor({ state: 'attached', timeout: 20_000 });
    await expect(page.locator('#v3d-canvas')).toBeHidden();
    const drawn = await page.evaluate(() => {
      const v = window.__v3dView;
      const stage = document.querySelector('#v3d-wall .wv-stage').getBoundingClientRect();
      return {
        items: v.items.length, tags: document.querySelectorAll('.wv-zone').length, levels: v.surfaces.length,
        outside: v.items.filter((i) => { const r = i.el.getBoundingClientRect(); return r.width < 4 || r.x < stage.x - 1 || r.right > stage.right + 1 || r.y < stage.y - 1 || r.bottom > stage.bottom + 1; }).map((i) => i.name),
      };
    });
    expect(drawn.items).toBeGreaterThan(3);
    expect(drawn.tags).toBe(drawn.levels);
    expect(drawn.outside).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('a garage rack is drawn as a rack, and is packed like any shelf: a bin, a move, a look from above, saved', async ({ page }) => {
  await openSpace(page, 'garage', 'utility');
  await page.locator('#v3d-wall[data-layout="garage-rack"]').waitFor({ state: 'attached', timeout: 20_000 });
  await page.locator('#v3d-wall').scrollIntoViewIfNeeded();
  // Four posts and the floor it stands on, not a cupboard's case.
  await expect(page.locator('#v3d-wall .wv-post')).toHaveCount(4);
  await expect(page.locator('#v3d-wall .wv-ground')).toHaveCount(1);

  // The lowest row is the floor: its things stand on the ground line.
  const floor = await page.evaluate(() => {
    const v = window.__v3dView;
    const low = v.surfaces.slice().sort((a, b) => a.y - b.y)[0];
    const ground = document.querySelector('#v3d-wall .wv-ground').getBoundingClientRect();
    const feet = v.items.filter((i) => i.sk === low.key).map((i) => i.el.getBoundingClientRect().bottom);
    return { feet, ground: [ground.y, ground.bottom] };
  });
  expect(floor.feet.length).toBeGreaterThan(0);
  for (const y of floor.feet) { expect(y).toBeGreaterThan(floor.ground[0] - 2); expect(y).toBeLessThan(floor.ground[1] + 2); }

  // A thing moves down a shelf from the move bar.
  const moved = await page.evaluate(() => {
    const v = window.__v3dView;
    const it = v.items.find((i) => {
      if (i.organizer || i.container || i.shelfIndex !== 2) return false;
      const r = i.el.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return hit && hit.closest('.wv-item') === i.el;
    });
    return { id: it.id, from: it.shelfIndex };
  });
  await page.locator(`.wv-item[data-item-id="${moved.id}"]`).click();
  await page.locator('#v3d-move [data-move="down"]').click();
  const now = await page.evaluate((id) => window.__v3dView.placements().find((p) => p.itemId === id).shelfIndex, moved.id);
  expect(now).toBe(moved.from + 1);

  // The shelf from above, and a bin put on it there.
  await page.locator('.wv-zone[data-shelf-index="1"]').click();
  await expect(page.locator('.wv-top')).toBeVisible();
  await page.locator('#v3d-bin-btn').click();
  await expect(page.locator('.wv-topi-bin')).toHaveCount(1);
  await ifAsked(page);
  expect(await page.evaluate(() => window.__v3dView.containers().map((c) => c.shelfIndex))).toEqual([1]);
  await page.locator('.wv-top-back').click();
  await expect(page.locator('.wv-item.wv-box')).toHaveCount(1);

  await page.locator('#v3d-save').click();
  await expect(page.locator('#toast')).toContainText('Arrangement saved');
});

test('the plan names the view it opens for a garage, and a walk-in opens front-on too', async ({ page }) => {
  await openSpace(page, 'garage', 'utility');
  await page.locator('#v3d-wall[data-layout="garage-rack"]').waitFor({ state: 'attached', timeout: 20_000 });
  await expect(page.locator('#v3d-mode-btn')).toHaveText('See it in 3D');
  // A walk-in, one wall at a time (wall-view-rooms.spec.mjs), with the 3D view a button away.
  await openSpace(page, 'closet', 'walkinC');
  await page.locator('#v3d-wall[data-layout="walkin-u"]').waitFor({ state: 'attached', timeout: 20_000 });
  await expect(page.locator('#v3d-canvas')).toBeHidden();
  await expect(page.locator('#v3d-mode-btn')).toHaveText('See it in 3D');
});
