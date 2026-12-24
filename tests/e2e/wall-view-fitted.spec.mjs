import { test, expect } from 'playwright/test';
import { ifAsked } from './helpers.mjs';

/* The front-on editor for the units that are not plain shelves or drawers
   (js/wallParts.js): a closet with a rod, a counter, a sink cabinet, a
   workbench and a rack under a garage ceiling. Each is drawn as what it is,
   and packed the way a shelf is. Clothes hang from the rod, and nothing
   that cannot hang lands on it. Saawan, 12-18: "whether it is in a garage
   or in the fridge or anywhere in between, or the closet". */

/* Tall enough that a closet's shelf and its floor are on the screen together,
   so a drag from one to the other stays inside the window. */
test.use({ viewport: { width: 1280, height: 1000 } });

const FITTED = [
  ['closet', 'wardrobe', 'closet-rod'], ['closet', 'reachinC', 'closet-rod'], ['closet', 'builtin', 'closet-system'],
  ['pantry', 'butler', 'counter'], ['cabinet', 'counterup', 'counter'],
  ['bathroom', 'undersink', 'under-sink'], ['bathroom', 'vanitydr', 'under-sink'],
  ['garage', 'overhead', 'overhead-rack'], ['workbench', 'bench', 'workbench'],
];

/* The sample plan as the planner makes it: rows fitted to the setup, and the
   setup's usual measurements when nobody measured. */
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

/* Every thing as drawn: where it is kept and its box on the screen. */
const things = (page) => page.evaluate(() => window.__v3dView.items.map((i) => {
  const r = i.el.getBoundingClientRect();
  return { id: i.id, name: i.name, sk: i.sk, hung: !!i.hung, bin: !!i.container, rect: [r.x, r.y, r.right, r.bottom], h: r.height };
}));
const surfaces = (page) => page.evaluate(() => window.__v3dView.surfaces.map((s) => ({ key: s.key, kind: s.kind, part: s.part || '' })));
/* A place over a surface, scrolled into the window so a tap or a drop can reach it. */
const pointOn = (page, key, fx, fy) => page.evaluate(([k, x, y]) => {
  const v = window.__v3dView;
  const at = v.pointOn(k, x, y);
  if (at.y < 80 || at.y > window.innerHeight - 80) window.scrollBy(0, at.y - window.innerHeight / 2);
  return v.pointOn(k, x, y);
}, [key, fx, fy]);

async function drag(page, id, [key, fx, fy]) {
  const to = await pointOn(page, key, fx, fy);
  const from = await page.evaluate((itemId) => {
    const r = window.__v3dView.items.find((i) => i.id === itemId).el.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + Math.min(r.height / 2, 24)];
  }, id);
  await page.mouse.move(...from);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(from[0] + (to.x - from[0]) * i / 10, from[1] + (to.y - from[1]) * i / 10);
  await page.mouse.up();
  await page.waitForTimeout(550);
  await ifAsked(page);
}

for (const [space, setup, layout] of FITTED) {
  test(`${space} / ${setup} opens front-on, drawn as what it is, with every thing inside it`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openSpace(page, space, setup, layout);
    await expect(page.locator('#v3d-canvas')).toBeHidden();
    const stage = await page.locator('#v3d-wall .wv-stage').boundingBox();
    const all = await things(page);
    expect(all.length).toBeGreaterThan(3);
    for (const t of all) {
      expect(t.rect[0], `${t.name} left`).toBeGreaterThanOrEqual(stage.x - 1);
      expect(t.rect[2], `${t.name} right`).toBeLessThanOrEqual(stage.x + stage.width + 1);
      expect(t.rect[1], `${t.name} top`).toBeGreaterThanOrEqual(stage.y - 1);
      expect(t.rect[3], `${t.name} bottom`).toBeLessThanOrEqual(stage.y + stage.height + 1);
    }
    // Every row of the plan has a place in the drawing, and a name to open it from above.
    const rows = await page.evaluate(async () => (await import('/js/state.js')).state.ai.map.length);
    expect((await surfaces(page)).filter((s) => !s.key.includes(':')).length).toBe(rows);
    expect(await page.locator('#v3d-wall .wv-zone').count()).toBeGreaterThanOrEqual(rows);
    // At its usual size the sample fits: nothing too tall for its place, no place marked full.
    await expect(page.locator('#v3d-wall .wv-item.wv-tall')).toHaveCount(0);
    expect((await page.locator('#v3d-wall .wv-zone').allTextContents()).filter((t) => /full/.test(t))).toEqual([]);
    // A rod, a worktop and drawers together are neither shelves nor drawers.
    await expect(page.locator('#v3d-title')).toContainText('spot by spot');
    await expect(page.locator('#v3d-intro')).toContainText("a spot's name to see that spot from above");
    await expect(page.locator('#v3d-intro')).not.toContainText('shelf');
    expect(errors).toEqual([]);
  });
}

test('a closet: clothes hang from the rod, fold on a shelf, and nothing that cannot hang lands on the rod', async ({ page }) => {
  await openSpace(page, 'closet', 'wardrobe', 'closet-rod');
  const sfs = await surfaces(page);
  const rods = sfs.filter((s) => s.kind === 'rod');
  const shelf = sfs.find((s) => s.kind === 'shelf' && s.part !== 'floor');
  const floor = sfs.find((s) => s.part === 'floor');
  expect(rods.length).toBe(2);

  // What the plan keeps on the rod hangs from it: its top is at the rod, not on the floor.
  const rod = await page.locator('#v3d-wall .wv-rod').boundingBox();
  let all = await things(page);
  const hanging = all.filter((t) => rods.some((r) => r.key === t.sk));
  expect(hanging.length).toBeGreaterThan(1);
  for (const t of hanging) {
    expect(t.hung, `${t.name} hangs`).toBe(true);
    expect(Math.abs(t.rect[1] - rod.y), `${t.name} hangs from the rod`).toBeLessThan(14);
  }
  // The two stretches of the rod are side by side.
  const left = hanging.filter((t) => t.sk === rods[0].key), right = hanging.filter((t) => t.sk === rods[1].key);
  expect(Math.max(...left.map((t) => t.rect[2]))).toBeLessThanOrEqual(Math.min(...right.map((t) => t.rect[0])) + 1);

  // Shoes dragged to the rod do not hang: they go to the nearest place that holds them.
  const shoes = all.find((t) => /shoe/i.test(t.name));
  await drag(page, shoes.id, [rods[1].key, 0.5, 0.4]);
  all = await things(page);
  expect(rods.map((r) => r.key)).not.toContain(all.find((t) => t.id === shoes.id).sk);

  // A shirt dragged to the shelf is folded there, and hangs again back on the rod.
  const shirt = left[0];
  await drag(page, shirt.id, [shelf.key, 0.85, 0.3]);
  all = await things(page);
  const folded = all.find((t) => t.id === shirt.id);
  expect(folded.sk).toBe(shelf.key);
  expect(folded.hung).toBe(false);
  expect(folded.h).toBeLessThan(shirt.h * 0.6);
  await drag(page, shirt.id, [rods[1].key, 0.9, 0.5]);
  all = await things(page);
  expect(all.find((t) => t.id === shirt.id)).toMatchObject({ sk: rods[1].key, hung: true });

  // The arrow keys skip the rod for a thing that cannot hang.
  await page.evaluate((id) => window.__v3dView.items.find((i) => i.id === id).el.focus(), shoes.id);
  const before = (await things(page)).find((t) => t.id === shoes.id).sk;
  expect(before).toBe(floor.key);
  await page.keyboard.press('ArrowUp');
  expect((await things(page)).find((t) => t.id === shoes.id).sk).toBe(shelf.key);
  await page.keyboard.press('Escape');

  // A bin does not hang either: a tap on the rod says so and keeps the choice open for the floor.
  await page.locator('#v3d-bin-btn').click();
  let at = await pointOn(page, rods[0].key, 0.5, 0.1);
  await page.mouse.click(at.x, at.y);
  await expect(page.locator('#toast')).toContainText('not on the rod');
  expect((await things(page)).filter((t) => t.bin).length).toBe(0);
  at = await pointOn(page, floor.key, 0.5, 0.8);
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => (await things(page)).filter((t) => t.bin).map((t) => t.sk)).toEqual([floor.key]);
  await ifAsked(page);

  // Something added on the rod is clothing, and hangs.
  await page.locator('#v3d-own-btn').click();
  await page.locator('#v3d-own-name').fill('Winter coat');
  await page.keyboard.press('Enter');
  at = await pointOn(page, rods[0].key, 0.5, 0.1);
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => (await things(page)).find((t) => t.name === 'Winter coat')).toMatchObject({ sk: rods[0].key, hung: true });
  await ifAsked(page);

  // The rod from above: the clothes across it, between the wall and the front of the closet.
  const onRod = (await things(page)).filter((t) => t.sk === rods[0].key).length;
  await page.locator(`.wv-zone[data-key="${rods[0].key}"]`).click();
  await expect(page.locator('.wv-top')).toBeVisible();
  await expect(page.locator('.wv-top-edge').first()).toHaveText('Back wall');
  await expect(page.locator('.wv-topi')).toHaveCount(onRod);
  await page.locator('.wv-top-back').click();

  // Saved as it stands, and drawn the same when the plan is opened again.
  await page.locator('#v3d-save').click();
  await expect(page.locator('#toast')).toContainText('Arrangement saved');
  const saved = await page.evaluate(async () => {
    const { state } = await import('/js/state.js');
    return { coat: state.arrangement.extras.map((e) => e.name), bins: state.arrangement.containers.length };
  });
  expect(saved).toEqual({ coat: ['Winter coat'], bins: 1 });
  await page.evaluate(() => window.openPlanView());
  await expect.poll(async () => (await things(page)).find((t) => t.name === 'Winter coat')).toMatchObject({ sk: rods[0].key, hung: true });
});

test('a built-in closet has its shelves, its drawer and its rod each in their own place', async ({ page }) => {
  await openSpace(page, 'closet', 'builtin', 'closet-system');
  const sfs = await surfaces(page);
  const rod = sfs.find((s) => s.kind === 'rod'), drawer = sfs.find((s) => s.kind === 'drawer');
  expect(rod && drawer).toBeTruthy();
  const all = await things(page);
  // The drawer's things are inside its box.
  const box = await page.locator('#v3d-wall .wv-drawer-box').first().boundingBox();
  const inDrawer = all.filter((t) => t.sk === drawer.key);
  expect(inDrawer.length).toBeGreaterThan(0);
  for (const t of inDrawer) {
    expect(t.rect[0]).toBeGreaterThanOrEqual(box.x - 1);
    expect(t.rect[2]).toBeLessThanOrEqual(box.x + box.width + 1);
    expect(t.rect[3]).toBeLessThanOrEqual(box.y + box.height + 1);
  }
  // What hangs is clear of the drawer and of what stands on the floor under it.
  const hung = all.filter((t) => t.sk === rod.key);
  expect(hung.every((t) => t.hung)).toBe(true);
  for (const t of hung) expect(t.rect[3]).toBeLessThanOrEqual(box.y + 1);
  // Folded things go into the drawer by a drag, as they would into any drawer.
  const shirt = hung[0];
  await drag(page, shirt.id, [drawer.key, 0.7, 0.5]);
  expect((await things(page)).find((t) => t.id === shirt.id)).toMatchObject({ sk: drawer.key, hung: false });
});

test('a counter: things stand on the worktop, and one goes up into the cabinet over it', async ({ page }) => {
  await openSpace(page, 'pantry', 'butler', 'counter');
  const sfs = await surfaces(page);
  const top = sfs.find((s) => s.part === 'worktop');
  const slab = await page.locator('#v3d-wall .wv-worktop').boundingBox();
  let all = await things(page);
  const onTop = all.filter((t) => t.sk === top.key);
  expect(onTop.length).toBeGreaterThan(0);
  for (const t of onTop) expect(Math.abs(t.rect[3] - slab.y), `${t.name} stands on the worktop`).toBeLessThan(12);
  // Upper shelves are above the worktop's things, the cabinet below is under the slab.
  const uppers = sfs.slice(0, sfs.indexOf(top)).map((s) => s.key);
  expect(uppers.length).toBeGreaterThan(0);
  for (const t of all.filter((x) => uppers.includes(x.sk))) expect(t.rect[3]).toBeLessThan(Math.min(...onTop.map((x) => x.rect[1])) + 1);
  for (const t of all.filter((x) => sfs.indexOf(sfs.find((s) => s.key === x.sk)) > sfs.indexOf(top))) expect(t.rect[1]).toBeGreaterThan(slab.y - 1);
  const thing = onTop[onTop.length - 1];
  await drag(page, thing.id, [uppers[uppers.length - 1], 0.9, 0.4]);
  all = await things(page);
  expect(all.find((t) => t.id === thing.id).sk).toBe(uppers[uppers.length - 1]);
});

test('a sink cabinet is a cupboard around the pipes, and only a vanity with drawers has drawers', async ({ page }) => {
  await openSpace(page, 'bathroom', 'undersink', 'under-sink');
  expect((await surfaces(page)).filter((s) => s.kind === 'drawer').length).toBe(0);
  await expect(page.locator('#v3d-wall .wv-drawer-box')).toHaveCount(0);
  await expect(page.locator('#v3d-wall .wv-basin')).toHaveCount(1);
  await expect(page.locator('#v3d-wall .wv-pipe-trap')).toHaveCount(1);

  await openSpace(page, 'bathroom', 'vanitydr', 'under-sink');
  const sfs = await surfaces(page);
  const drawers = sfs.filter((s) => s.kind === 'drawer');
  expect(drawers.length).toBe(2);
  const boxes = await page.locator('#v3d-wall .wv-drawer-box').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.right, r.bottom]; }));
  expect(boxes.length).toBe(2);
  const all = await things(page);
  drawers.forEach((d, k) => {
    for (const t of all.filter((x) => x.sk === d.key)) {
      expect(t.rect[0], t.name).toBeGreaterThanOrEqual(boxes[k][0] - 1);
      expect(t.rect[2], t.name).toBeLessThanOrEqual(boxes[k][2] + 1);
      expect(t.rect[1], t.name).toBeGreaterThanOrEqual(boxes[k][1] - 1);
      expect(t.rect[3], t.name).toBeLessThanOrEqual(boxes[k][3] + 1);
    }
  });
  // The cupboard's things are beside the drawers, not behind them.
  for (const t of all.filter((x) => !drawers.some((d) => d.key === x.sk))) expect(t.rect[2]).toBeLessThanOrEqual(boxes[0][0] + 1);
});

test('a workbench: tools on the wall over the bench, things on the bench top, and a bin under it', async ({ page }) => {
  await openSpace(page, 'workbench', 'bench', 'workbench');
  const sfs = await surfaces(page);
  const peg = sfs.find((s) => s.part === 'peg'), top = sfs.find((s) => s.part === 'worktop'), below = sfs.find((s) => s.part === 'floor');
  expect(peg && top && below).toBeTruthy();
  await expect(page.locator('#v3d-wall .wv-pegboard').first()).toBeVisible();
  const slab = await page.locator('#v3d-wall .wv-worktop').boundingBox();
  const all = await things(page);
  for (const t of all.filter((x) => x.sk === peg.key)) expect(t.rect[3], `${t.name} is on the wall`).toBeLessThan(slab.y);
  for (const t of all.filter((x) => x.sk === top.key)) expect(Math.abs(t.rect[3] - slab.y), `${t.name} stands on the bench`).toBeLessThan(12);
  for (const t of all.filter((x) => x.sk === below.key)) expect(t.rect[1], `${t.name} is under the bench`).toBeGreaterThan(slab.y);
  await page.locator('#v3d-bin-btn').click();
  const at = await pointOn(page, below.key, 0.9, 0.3);
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => (await things(page)).filter((t) => t.bin).map((t) => t.sk)).toEqual([below.key]);
});

test('an overhead rack hangs from the ceiling, and each half of its deck opens from above', async ({ page }) => {
  await openSpace(page, 'garage', 'overhead', 'overhead-rack');
  const sfs = await surfaces(page);
  expect(sfs.map((s) => s.part)).toEqual(['deck', 'deck']);
  const ceiling = await page.locator('#v3d-wall .wv-ceiling').boundingBox();
  const deck = await page.locator('#v3d-wall .wv-deck-slab').boundingBox();
  expect(ceiling.y).toBeLessThan(deck.y);
  // Everything is on the deck, between it and the ceiling.
  for (const t of await things(page)) {
    expect(t.rect[1], t.name).toBeGreaterThanOrEqual(ceiling.y - 1);
    expect(t.rect[3], t.name).toBeLessThanOrEqual(deck.y + deck.height + 1);
  }
  const back = (await things(page)).filter((t) => t.sk === sfs[1].key).length;
  await page.locator(`.wv-zone[data-key="${sfs[1].key}"]`).click();
  await expect(page.locator('.wv-top')).toBeVisible();
  await expect(page.locator('.wv-topi')).toHaveCount(back);
});

test('the plan\'s buttons into the drawing do not speak of shelves for a closet or a counter', async ({ page }) => {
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
  for (const [space, setup] of [['closet', 'wardrobe'], ['pantry', 'butler']]) {
    const said = await words(space, setup);
    expect(said).toContain('Arrange things');
    expect(said).toContain('Arrange your things');
    expect(said).toContain('Arrange it spot by spot');
    expect(said.join(' ')).not.toMatch(/shel|drawer|3D view|in 3D$/);
  }
  // A walk-in closet opens front-on too, one wall at a time (wall-view-rooms.spec.mjs).
  expect(await words('closet', 'walkinC')).toContain('Arrange your shelves');
});
