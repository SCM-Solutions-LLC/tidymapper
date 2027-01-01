import { test, expect, devices } from './fixtures.mjs';
import { allInFront, openViewer, putAnyway, restockSingleBin } from './helpers.mjs';

/* "What if i want to add or remove something from the list or rename
   something", and "something in the front of the shelf and something in the
   back of the shelf" (Saawan, 12-24). */

const all = (page) => page.evaluate(() => window.__v3dView.items.map((i) => i.userData.name));
const card = (page) => page.locator('#v3d-apart-card');
const inside = (page) => page.locator('.v3d-in-name').allTextContents();
const choose = (page, name) => page.evaluate((n) => { const v = window.__v3dView; return v.items.findIndex((i) => i.userData.name === n); }, name)
  .then(async (i) => { expect(i).toBeGreaterThan(-1); await page.locator('#v3d-canvas').focus();
    const at = await page.evaluate((k) => { const v = window.__v3dView, r = v.renderer.domElement.getBoundingClientRect(), p = v.items[k].position.clone().project(v.camera); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; }, i);
    await page.mouse.click(...at); await expect(page.locator('#v3d-move-name')).toContainText(name); });
const lookIn = async (page, name) => {
  await page.locator('#v3d-apart-btn').click();
  await page.locator('#v3d-apart-strip').getByRole('button', { name, exact: true }).click();
  await expect(card(page)).toContainText(name);
};
/* Save, then open it again the way a reopened plan does. */
const saveAndReopen = async (page) => {
  await page.locator('#v3d-save').click();
  await expect(page.locator('#toast')).toContainText('Arrangement saved');
  await page.evaluate(async () => {
    const { state } = await import('/js/state.js');
    const kept = JSON.parse(JSON.stringify(state.arrangement));
    (await import('/js/screens/viewer3d.js')).disposeViewer3d();
    state.arrangement = kept;
    await window.openViewer3d();
  });
  await page.waitForFunction(() => window.__v3dView && window.__v3dView.items.length);
};

test.describe('changing what is there', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('a box: the thing pressed is the one that goes, one is added, one renamed, and it is all there again after a save', async ({ page }) => {
    await openViewer(page);
    await lookIn(page, 'Daily snacks');
    const typical = await inside(page);
    expect(typical).toHaveLength(5);
    // The first press on a typical list: the row pressed, not the row of another order.
    await page.getByRole('button', { name: `Remove ${typical[0]}` }).click();
    expect(await inside(page)).toEqual(typical.slice(1));
    await expect(card(page)).toContainText('Inside');
    await expect(card(page)).not.toContainText('Typical things');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(card(page)).toContainText('Typical things');
    expect(await inside(page)).toEqual(typical);
    await page.getByRole('button', { name: `Remove ${typical[0]}` }).click();
    await page.locator('#v3d-apart-add').fill('Trail mix');
    await page.keyboard.press('Enter');
    await expect(page.locator('#v3d-apart-add')).toBeFocused();
    await page.getByRole('button', { name: `Rename ${typical[1]}` }).click();
    await page.locator('#v3d-apart-name').fill('Pretzels');
    await page.keyboard.press('Enter');
    const mine = ['Pretzels', ...typical.slice(2), 'Trail mix'];
    expect(await inside(page)).toEqual(mine);
    await card(page).getByRole('button', { name: 'Rename', exact: true }).click();
    await page.locator('#v3d-apart-name').fill('Lunch corner');
    await page.keyboard.press('Enter');
    await expect(card(page).locator('h2')).toHaveText('Lunch corner');
    // Drawn as many as the list says, in the same box on the same shelf.
    const box = () => page.evaluate(() => { const u = window.__v3dView.items.find((i) => i.userData.name === 'Lunch corner').userData; return [u.things.map((t) => t.name), u.visualUnitCount, u.organizer.userData.type, u.shelfIndex, u.example]; });
    const drawn = await box();
    expect(drawn).toEqual([mine, 5, 'clear-bin', 1, false]);
    await page.locator('#v3d-apart-btn').click();
    await saveAndReopen(page);
    expect(await box()).toEqual(drawn);
  });

  test('a list can be cleared and the box stands empty', async ({ page }) => {
    await openViewer(page);
    await lookIn(page, 'Daily snacks');
    await page.getByRole('button', { name: 'Clear the list and start my own' }).click();
    await expect(card(page)).toContainText('Nothing in here yet.');
    expect(await page.evaluate(() => { const v = window.__v3dView, m = v.items.find((i) => i.userData.name === 'Daily snacks'); return [m.visible, m.userData.organizer.visible, Number.isFinite(v.camera.position.length())]; })).toEqual([false, true, true]);
  });

  test('on the shelves: a thing is renamed, removed, brought back, and a new one added', async ({ page }) => {
    await openViewer(page);
    const before = await all(page);
    await choose(page, 'Large containers');
    await page.locator('[data-move="rename"]').click();
    await page.locator('#v3d-rename-name').fill('Rice cooker');
    await page.keyboard.press('Enter');
    await expect(page.locator('#v3d-move-name')).toContainText('Rice cooker');
    await page.locator('[data-move="remove"]').click();
    await expect(page.locator('#v3d-undo')).toContainText('“Rice cooker” removed.');
    expect(await all(page)).toHaveLength(before.length - 1);
    await page.locator('#v3d-undo-btn').click();
    await expect(page.locator('#v3d-undo')).toBeHidden();
    expect((await all(page)).sort()).toEqual(before.map((n) => (n === 'Large containers' ? 'Rice cooker' : n)).sort());
    await choose(page, 'Rice cooker');
    await page.locator('[data-move="remove"]').click();
    await page.locator('#v3d-own-btn').click();
    await page.locator('#v3d-own-name').fill('Popcorn maker');
    await page.locator('#v3d-own-form button[type="submit"]').click();
    const at = await page.evaluate(() => { const v = window.__v3dView, r = v.renderer.domElement.getBoundingClientRect(), p = v.surfaces.find((s) => s.index === 3).hitbox.position.clone().project(v.camera); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; });
    await page.mouse.click(...at);
    await expect(page.locator('#v3d-move-name')).toContainText('Popcorn maker');
    await saveAndReopen(page);
    const now = await all(page);
    expect(now).toContain('Popcorn maker');
    expect(now).not.toContain('Rice cooker');
    expect(now).not.toContain('Large containers');
    // And the wall view says the same.
    await page.locator('#v3d-mode-btn').click();
    await expect(page.locator('.wv-item[aria-label^="Popcorn maker"]')).toHaveCount(1);
    await expect(page.locator('.wv-item[aria-label^="Large containers"]')).toHaveCount(0);
  });

  test('a removed box does not hand its bins to its neighbour', async ({ page }) => {
    await openViewer(page);
    const kept = () => page.evaluate(() => Object.fromEntries(window.__v3dView.items.map((i) => [i.userData.name, i.userData.organizer ? i.userData.organizer.userData.type : ''])));
    const { 'Daily snacks': _gone, ...rest } = await kept();
    await lookIn(page, 'Daily snacks');
    await card(page).getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.locator('#v3d-apart-strip')).toContainText('“Daily snacks” removed.');
    expect(await kept()).toEqual(rest);
  });

  test('an empty bin is added in 3D, opens, and takes what is typed', async ({ page }) => {
    await openViewer(page);
    await page.locator('#v3d-own-btn').click();
    await page.getByRole('button', { name: 'An empty bin' }).click();
    const at = await page.evaluate(() => { const v = window.__v3dView, r = v.renderer.domElement.getBoundingClientRect(), p = v.surfaces.find((s) => s.index === 3).hitbox.position.clone().project(v.camera); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; });
    await page.mouse.click(...at);
    await putAnyway(page);
    await expect(card(page)).toContainText('Nothing in here yet.');
    for (const t of ['Batteries', 'Tape']) { await page.locator('#v3d-apart-add').fill(t); await page.keyboard.press('Enter'); }
    expect(await inside(page)).toEqual(['Batteries', 'Tape']);
    // Drawn as what is in it, not as a box called "Bin".
    expect(await page.evaluate(() => { const u = window.__v3dView.items.find((i) => i.userData.bin).userData; return u.kind === u.things[0].kind; })).toBe(true);
    await page.getByRole('button', { name: 'Remove Batteries' }).click();
    expect(await inside(page)).toEqual(['Tape']);
    await page.locator('#v3d-apart-btn').click();
    await saveAndReopen(page);
    expect(await page.evaluate(() => window.__v3dView.items.find((i) => i.userData.bin).userData.things.map((t) => t.name))).toEqual(['Tape']);
  });

  test('a visitor to a shared plan can look and change nothing', async ({ page }) => {
    await openViewer(page);
    await page.evaluate(async () => { (await import('/js/state.js')).state.shareView = true; });
    await lookIn(page, 'Daily snacks');
    await expect(card(page)).toContainText('Crackers');
    await expect(card(page).locator('[data-edit], input')).toHaveCount(0);
  });

  test('one thing goes behind another, clear of it and on the shelf, and stays there', async ({ page }) => {
    await openViewer(page, { extras: true });
    const shelf = () => page.evaluate(() => {
      const v = window.__v3dView, me = v.items.find((i) => i.userData.name === 'Coffee & tea'), sh = v.surfaces.find((s) => s.index === me.userData.shelfIndex);
      const box = (o) => ({ x0: o.position.x - o.scale.x / 2, x1: o.position.x + o.scale.x / 2, z0: o.position.z - o.scale.z / 2, z1: o.position.z + o.scale.z / 2 });
      const parts = (m) => (m.userData.organizer ? [m.userData.organizer] : [m, ...m.userData.displayCopies.filter((c) => c.visible)]).map(box);
      return { back: me.userData.atBack, me: parts(me), rest: v.items.filter((i) => i !== me && i.userData.shelfIndex === sh.index).map(parts).flat(), deep: v.depthOf(me).inches };
    });
    await choose(page, 'Coffee & tea');
    await page.locator('[data-move="depth"]').click();
    await expect(page.locator('#v3d-move-name')).toContainText('back');
    const check = (s) => {
      expect(s.back).toBe(true);
      const front = Math.min(...s.rest.map((r) => r.z0));
      s.me.forEach((m) => {
        expect(m.z1, 'it stands into the one in front').toBeLessThanOrEqual(front + 0.01);
        expect(m.z0, 'it is off the back of the shelf').toBeGreaterThanOrEqual(-s.deep / 2 - 0.01);
      });
      s.rest.forEach((r) => expect(r.z1).toBeLessThanOrEqual(s.deep / 2 + 0.01));
    };
    check(await shelf());
    await page.locator('[data-move="done"]').click();
    await saveAndReopen(page);
    check(await shelf());
    // The wall view has it in the back row too, and there and back changes nothing.
    await page.locator('#v3d-mode-btn').click();
    await page.waitForFunction(() => window.__v3dView.kind === 'wall');
    expect(await page.evaluate(() => window.__v3dView.placements().find((p) => /coffee-tea$/.test(p.itemId)).lane)).toBeGreaterThan(0);
    await page.locator('#v3d-mode-btn').click();
    await page.waitForFunction(() => window.__v3dView.kind !== 'wall');
    check(await shelf());
    await choose(page, 'Large containers');
    // Another shelf starts it at the front.
    await page.evaluate(() => { const v = window.__v3dView; v.setDepth(v.items.find((i) => i.userData.name === 'Large containers'), true); });
    await page.locator('[data-move="up"]').click();
    expect(await page.evaluate(() => window.__v3dView.items.find((i) => i.userData.name === 'Large containers').userData.lane)).toBe(0);
  });

  test('where a box fills the shelf front to back, it says there is no room behind and asks', async ({ page }) => {
    // Its 10 in bin fills the shelf; a shallower one leaves room behind.
    await restockSingleBin(page);
    await openViewer(page);
    await allInFront(page);
    await choose(page, 'Daily snacks');
    const now = () => page.evaluate(() => JSON.stringify(window.__v3dView.placements()));
    const lane = () => page.evaluate(() => window.__v3dView.placements().find((p) => /daily-snacks$/.test(p.itemId)).lane || 0);
    const before = await now();
    await page.locator('[data-move="depth"]').click();
    await expect(page.locator('#v3d-ask')).toContainText('No room behind');
    await page.waitForTimeout(400);
    await page.locator('#v3d-ask-no').click();
    expect(await now()).toBe(before);
    await page.locator('[data-move="depth"]').click();
    await page.waitForTimeout(400);
    await page.locator('#v3d-ask-yes').click();
    await expect(page.locator('#v3d-move-name')).toContainText('back');
    expect(await lane()).toBeGreaterThan(0);
    await page.locator('[data-move="done"]').click();
    await saveAndReopen(page);
    expect(await lane()).toBeGreaterThan(0);
  });
});

test.describe('by finger', () => {
  const { defaultBrowserType: _browser, ...phone } = devices['iPhone 13'];
  test.use({ ...phone, contextOptions: { reducedMotion: 'reduce' } });
  test('the page stays put when the list changes, and every button is big enough', async ({ page }) => {
    await openViewer(page);
    await lookIn(page, 'Daily snacks');
    await page.locator('#v3d-apart-add').scrollIntoViewIfNeeded();
    const y = await page.evaluate(() => window.scrollY);
    await page.locator('.v3d-in-out').nth(2).tap();
    expect(Math.abs(await page.evaluate(() => window.scrollY) - y)).toBeLessThan(80);
    for (const b of await card(page).locator('button').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(43.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});
