import { test, expect } from 'playwright/test';

/* A walk-in or an L-shaped room in the front-on editor: one wall at a time,
   a tab for each wall, and things moved from wall to wall by a drop on a
   tab or the move bar's "Next wall" (js/wallParts.js room, js/wallView.js).
   Saawan, 12-18: every space, "whether it is in a garage or in the fridge
   or anywhere in between, or the closet". */

test.use({ viewport: { width: 1280, height: 1000 } });

const ROOMS = [
  ['pantry', 'walkin', 'walkin-u'], ['pantry', 'lshape', 'l-run'], ['cabinet', 'lshapeK', 'l-run'],
  ['closet', 'walkinC', 'walkin-u'], ['closet', 'lshapeC', 'l-run'],
  ['linen', 'walkinL', 'walkin-u'], ['linen', 'lshapeL', 'l-run'],
];

async function openSpace(page, space, setup, layout) {
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof window.openPlanView === 'function');
  await page.evaluate(async ([sp, id]) => {
    const [{ scenarioKeyFor, SETUP_DIMS }, { getDemoScenario }, { normalizeAi }, { state }] = await Promise.all([
      import('/js/wizard-data.js'), import('/js/demo-scenarios.js'), import('/js/plan.js'), import('/js/state.js'),
    ]);
    const dd = SETUP_DIMS[id];
    state.space = sp; state.setup = id;
    state.dims = { w_in: Math.round(dd.w * 12), h_in: Math.round(dd.h * 12), d_in: Math.round(dd.d * 12), shelves: null, measured: false };
    state.ai = normalizeAi(getDemoScenario(scenarioKeyFor(sp, id), null, { kids: { present: 'no' }, pets: { present: 'no' }, mobility: [] }, null, id));
    await window.openPlanView();
  }, [space, setup]);
  await page.locator(`#v3d-wall[data-layout="${layout}"]`).waitFor({ state: 'attached', timeout: 20_000 });
  await page.locator('#v3d-wall').scrollIntoViewIfNeeded();
}

/* What the drawing shows now: the wall faced, the places on it, and every
   thing with whether it is drawn. */
const shown = (page) => page.evaluate(() => {
  const v = window.__v3dView;
  return {
    wall: v.wall, walls: v.walls.map((w) => w.id),
    keys: v.surfaces.map((s) => s.key),
    things: v.items.map((i) => ({ id: i.id, name: i.name, sk: i.sk, bin: !!i.container, hidden: i.el.hidden })),
  };
});
const face = async (page, id) => {
  await page.locator(`#v3d-wall .wv-wall-tab[data-wall="${id}"]`).click();
  await expect.poll(() => page.evaluate(() => window.__v3dView.wall)).toBe(id);
};
const tabCount = async (page, id) => Number(await page.locator(`#v3d-wall .wv-wall-tab[data-wall="${id}"] .wv-wall-n`).textContent());

// A crowded preset must keep every item when its zones are redistributed.
for (const [space, setup, layout] of [
  ['linen', 'walkinL', 'walkin-u'], ['linen', 'cabinetL', 'cabinet'], ['bathroom', 'wallshelf', 'shelves'],
]) {
  test(`${space} / ${setup} fits all sample items before the first edit`, async ({ page }) => {
    await openSpace(page, space, setup, layout);
    const sample = await page.evaluate(async space => {
      const { getDemoScenario } = await import('/js/demo-scenarios.js');
      return getDemoScenario(space).map.flatMap(row => row.items.map(item => item.name));
    }, space);
    const walls = await page.evaluate(() => window.__v3dView.walls?.map(w => w.id) || [null]);
    const names = [];
    for (const wall of walls) {
      if (wall) await face(page, wall);
      const view = await page.evaluate(() => ({
        full: window.__v3dView.surfaces.filter(s => s.full).map(s => s.row.zone),
        items: window.__v3dView.items.filter(i => !i.el.hidden).map(i => i.name),
      }));
      expect(view.full).toEqual([]);
      names.push(...view.items);
    }
    expect(names).toEqual(expect.arrayContaining(sample));
  });
}

for (const [space, setup, layout] of ROOMS) {
  test(`${space} / ${setup} opens front-on, one wall at a time, every row and thing on one wall`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openSpace(page, space, setup, layout);
    await expect(page.locator('#v3d-canvas')).toBeHidden();
    const first = await shown(page);
    expect(first.walls.length).toBeGreaterThan(1);
    await expect(page.locator('#v3d-wall .wv-wall-tab')).toHaveCount(first.walls.length);
    // It opens on the back wall, the one faced on walking in.
    expect(first.wall).toBe('back');
    const rows = await page.evaluate(async () => (await import('/js/state.js')).state.ai.map.length);
    const keysSeen = [], drawnOn = new Map();
    for (const w of first.walls) {
      await face(page, w);
      const now = await shown(page);
      keysSeen.push(...now.keys);
      // The tab says how many things stand on this wall, and that many are drawn there (a bin's contents count with the bin).
      const visible = now.things.filter((t) => !t.hidden);
      expect(await tabCount(page, w), w).toBe(visible.filter((t) => !t.sk.startsWith('in:')).length);
      for (const t of visible) {
        expect(drawnOn.has(t.id), `${t.name} is drawn on one wall only`).toBe(false);
        drawnOn.set(t.id, w);
      }
      await expect(page.locator('#v3d-wall .wv-item.wv-tall')).toHaveCount(0);
    }
    // Every row of the plan is a place on exactly one wall, and every thing is drawn on one.
    expect(new Set(keysSeen).size).toBe(keysSeen.length);
    expect(keysSeen.filter((k) => !k.includes(':')).length).toBe(rows);
    expect(drawnOn.size).toBe(first.things.length);
    expect(errors).toEqual([]);
  });
}

test('a thing dropped on another wall\'s tab goes to that wall, and is there when that wall is faced', async ({ page }) => {
  await openSpace(page, 'pantry', 'walkin', 'walkin-u');
  const start = await shown(page);
  const thing = start.things.find((t) => !t.hidden && !t.bin);
  const leftBefore = await tabCount(page, 'left'), backBefore = await tabCount(page, 'back');
  const tab = await page.locator('#v3d-wall .wv-wall-tab[data-wall="left"]').boundingBox();
  const from = await page.evaluate((id) => {
    const r = window.__v3dView.items.find((i) => i.id === id).el.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + Math.min(r.height / 2, 20)];
  }, thing.id);
  const to = [tab.x + tab.width / 2, tab.y + tab.height / 2];
  await page.mouse.move(...from);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(from[0] + (to[0] - from[0]) * i / 12, from[1] + (to[1] - from[1]) * i / 12);
  await expect(page.locator('#v3d-wall .wv-wall-tab[data-wall="left"]')).toHaveClass(/wv-wall-drop/);
  await page.mouse.up();
  // Gone from this wall, counted on the other.
  await expect.poll(async () => (await shown(page)).things.find((t) => t.id === thing.id).hidden).toBe(true);
  expect(await tabCount(page, 'left')).toBe(leftBefore + 1);
  expect(await tabCount(page, 'back')).toBe(backBefore - 1);
  await face(page, 'left');
  const there = (await shown(page)).things.find((t) => t.id === thing.id);
  expect(there.hidden).toBe(false);
  expect((await shown(page)).keys).toContain(there.sk);
});

test('the move bar sends the chosen thing to the next wall, and it stays there through the 3D view', async ({ page }) => {
  await openSpace(page, 'closet', 'walkinC', 'walkin-u');
  const start = await shown(page);
  const thing = start.things.find((t) => !t.hidden && !t.bin);
  await page.locator(`#v3d-wall .wv-item[data-item-id="${thing.id}"]`).click();
  const next = page.locator('#v3d-move [data-move="wall"]');
  await expect(next).toBeVisible();
  await next.click();
  await expect.poll(async () => (await shown(page)).things.find((t) => t.id === thing.id).hidden).toBe(true);
  await expect(page.locator('#v3d-move')).toBeHidden();
  /* The next wall round from the back is the right, and this closet's right
     wall is all rods: what cannot hang skips it, to the left wall. */
  const hangs = /dress|coat|shirt|jacket|blazer|skirt|pants|jumpsuit/i.test(thing.name);
  const went = hangs ? 'right' : 'left';
  await face(page, went);
  const moved = (await shown(page)).things.find((t) => t.id === thing.id);
  expect(moved.hidden, `${thing.name} is on the ${went} wall`).toBe(false);
  // Through the 3D view and back it is still on that wall.
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-canvas[data-layout]').waitFor({ state: 'attached', timeout: 20_000 });
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-wall[data-layout="walkin-u"]').waitFor({ state: 'attached' });
  await face(page, went);
  expect((await shown(page)).things.find((t) => t.id === thing.id).hidden).toBe(false);
});

test('the wall last faced is saved with the arrangement, and the room opens on it', async ({ page }) => {
  await openSpace(page, 'pantry', 'walkin', 'walkin-u');
  await face(page, 'right');
  await page.evaluate(async () => (await import('/js/screens/viewer3d.js')).saveArrangement());
  expect(await page.evaluate(async () => (await import('/js/state.js')).state.arrangement.faceWall)).toBe('right');
  // Opened afresh, as from the plan.
  await page.evaluate(async () => { const { go } = await import('/js/router.js'); go('results'); await window.openPlanView(); });
  await page.locator('#v3d-wall[data-layout="walkin-u"]').waitFor({ state: 'attached', timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => window.__v3dView.wall)).toBe('right');
  await expect(page.locator('#v3d-wall .wv-wall-tab.wv-wall-on')).toHaveAttribute('data-wall', 'right');
});

test('the 3D view hangs a walk-in\'s rod where the wall view does', async ({ page }) => {
  await openSpace(page, 'closet', 'walkinC', 'walkin-u');
  await face(page, 'left');
  const wall = await page.evaluate(() => { const r = window.__v3dView.surfaces.find((s) => s.kind === 'rod'); return { index: r.index, y: r.rodY }; });
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-canvas[data-layout="walkin-u"]').waitFor({ state: 'attached', timeout: 20_000 });
  const rod3d = await page.evaluate((index) => {
    const sf = window.__v3dView.surfaces.find((s) => s.index === index);
    return sf ? sf.y : null;
  }, wall.index);
  expect(rod3d).not.toBeNull();
  expect(Math.abs(rod3d - wall.y)).toBeLessThan(0.01);
});

test('the move bar has no "Next wall" for a unit with one wall', async ({ page }) => {
  await openSpace(page, 'pantry', 'reachin', 'shelves');
  await expect(page.locator('#v3d-wall .wv-wall-tab')).toHaveCount(0);
  await page.locator('#v3d-wall .wv-item').first().click();
  await expect(page.locator('#v3d-move')).toBeVisible();
  await expect(page.locator('#v3d-move [data-move="wall"]')).toBeHidden();
});
