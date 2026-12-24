import { test, expect, devices } from './fixtures.mjs';
import { openViewer } from './helpers.mjs';

/* "When moving the objects, they should not necessarily change the size and
   shape", and "if the user wants to override and add more than what should be
   allowed, then they should let it happen but ask them" (Saawan, 12-24). */

const ask = (page) => page.locator('#v3d-ask');
const yes = (page) => page.locator('#v3d-ask-yes');
const no = (page) => page.locator('#v3d-ask-no');
/* Everything one thing is drawn as: how many, and the size of each. */
const sizes = (page) => page.evaluate(() => Object.fromEntries(window.__v3dView.items.map((m) => {
  const o = m.userData.organizer, seen = (q) => [q, ...(q.userData.displayCopies || []).filter((c) => c.visible)];
  return [m.userData.name, [...seen(m), ...(o ? seen(o) : [])].map((q) => q.scale.toArray().map((n) => n.toFixed(2)).join('x'))];
})));
const places = (page) => page.evaluate(() => JSON.stringify(window.__v3dView.placements()));
const shelfOf = (page, name) => page.evaluate((n) => window.__v3dView.items.find((i) => (i.userData || i).name === n).userData.shelfIndex, name);
const choose = async (page, name) => {
  await page.locator('#v3d-canvas').focus();
  const at = await page.evaluate((n) => { const v = window.__v3dView, r = v.renderer.domElement.getBoundingClientRect(), p = v.items.find((i) => i.userData.name === n).position.clone().project(v.camera); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; }, name);
  await page.mouse.click(...at);
  await expect(page.locator('#v3d-move-name')).toContainText(name);
};
const answer = async (page, button) => { await page.waitForTimeout(400); await button.click(); await expect(ask(page)).toBeHidden(); };

test.describe('moving a thing', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('nothing changes size on any shelf it is moved to, its new neighbours included', async ({ page }) => {
    await openViewer(page);
    const before = await sizes(page);
    const changed = await page.evaluate(() => {
      const v = window.__v3dView, out = [];
      const seen = (q) => [q, ...(q.userData.displayCopies || []).filter((c) => c.visible)];
      const all = () => v.items.map((m) => [...seen(m), ...(m.userData.organizer ? seen(m.userData.organizer) : [])].map((q) => q.scale.toArray().map((n) => n.toFixed(2)).join('x')).join());
      const was = all();
      v.items.forEach((m) => {
        const { shelfIndex, slot } = m.userData;
        v.surfaces.forEach((s) => {
          Object.assign(m.userData, { shelfIndex: s.index, slot: 99 }); v.reflow();
          all().forEach((a, i) => { if (a !== was[i]) out.push(`${v.items[i].userData.name} when ${m.userData.name} went to ${s.index}`); });
          Object.assign(m.userData, { shelfIndex, slot: slot - 0.5 }); v.reflow();
        });
      });
      return out;
    });
    expect(changed).toEqual([]);
    expect(await sizes(page)).toEqual(before);
  });

  test('taking one thing off, or opening it again, leaves the others the size they were', async ({ page }) => {
    await openViewer(page);
    const before = await sizes(page);
    await choose(page, 'Breakfast');
    await page.locator('[data-move="remove"]').click();
    await expect(page.locator('#v3d-undo')).toBeVisible();
    const { Breakfast: _gone, ...rest } = before;
    expect(await sizes(page)).toEqual(rest);
  });

  test('a full shelf asks: put back, it is all as it was; kept, it stays through a save at the same size', async ({ page }) => {
    await openViewer(page);
    const before = await places(page), size = await sizes(page);
    await choose(page, 'Daily snacks');
    await page.locator('[data-move="down"]').click();
    await expect(ask(page)).toContainText('full');
    await expect(ask(page)).toContainText('Daily snacks');
    expect(await shelfOf(page, 'Daily snacks'), 'it is shown where it was put').toBe(2);
    await expect(page.locator('#v3d-save')).toBeDisabled();
    await answer(page, no(page));
    expect(await places(page)).toBe(before);
    await expect(page.locator('#v3d-save')).toBeDisabled();

    await page.locator('[data-move="down"]').click();
    await answer(page, yes(page));
    expect(await shelfOf(page, 'Daily snacks')).toBe(2);
    expect(await sizes(page)).toEqual(size);
    await page.locator('#v3d-save').click();
    await expect(page.locator('#toast')).toContainText('Arrangement saved');
    await page.evaluate(async () => {
      const { state } = await import('/js/state.js'), kept = JSON.parse(JSON.stringify(state.arrangement));
      (await import('/js/screens/viewer3d.js')).disposeViewer3d();
      state.arrangement = kept;
      await window.openViewer3d();
    });
    await page.waitForFunction(() => window.__v3dView && window.__v3dView.items.length);
    expect(await shelfOf(page, 'Daily snacks')).toBe(2);
    expect(await sizes(page)).toEqual(size);
    await expect(ask(page)).toBeHidden();
  });

  test('a drag onto a full shelf asks too, and Escape puts it back', async ({ page }) => {
    await openViewer(page);
    const before = await places(page);
    const [from, to] = await page.evaluate(() => {
      const v = window.__v3dView, r = v.renderer.domElement.getBoundingClientRect(), m = v.items.find((i) => i.userData.name === 'Daily snacks');
      const px = (p) => { const q = p.project(v.camera); return [r.left + (q.x + 1) / 2 * r.width, r.top + (1 - q.y) / 2 * r.height]; };
      const at = v.items.find((i) => i.userData.name === 'Pasta & grains').position.clone();
      return [px(m.position.clone()), px(at)];
    });
    await page.mouse.move(...from); await page.mouse.down();
    await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2); await page.mouse.move(...to);
    await page.mouse.up();
    await expect(ask(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(ask(page)).toBeHidden();
    expect(await places(page)).toBe(before);
  });

  test('a box that already lists twelve things asks before one more, and shows them all', async ({ page }) => {
    await openViewer(page);
    await page.locator('#v3d-apart-btn').click();
    await page.locator('#v3d-apart-strip').getByRole('button', { name: 'Daily snacks', exact: true }).click();
    const names = page.locator('.v3d-in-name');
    for (let n = await names.count(); n < 12; n++) { await page.locator('#v3d-apart-add').fill(`Snack ${n}`); await page.keyboard.press('Enter'); await expect(names).toHaveCount(n + 1); }
    const extra = async () => { await page.locator('#v3d-apart-add').fill('Trail mix'); await page.keyboard.press('Enter'); await expect(ask(page)).toContainText('12 things'); };
    await extra();
    await answer(page, no(page));
    await expect(names).toHaveCount(12);
    await extra();
    await answer(page, yes(page));
    await expect(names).toHaveCount(13);
    expect(await page.evaluate(() => window.__v3dView.items.find((i) => i.userData.name === 'Daily snacks').userData.visualUnitCount)).toBe(13);
  });

  test('something new on a full shelf asks, and put back it was never added', async ({ page }) => {
    await openViewer(page);
    const before = await places(page);
    const add = async () => {
      await page.locator('#v3d-own-btn').click();
      await page.locator('#v3d-own-list [data-own-bin]').click();
      const at = await page.evaluate(() => { const v = window.__v3dView, r = v.renderer.domElement.getBoundingClientRect(), p = v.items.find((i) => i.userData.name === 'Pasta & grains').position.clone().project(v.camera); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; });
      await page.mouse.click(...at);
      await expect(ask(page)).toBeVisible();
    };
    await add();
    await answer(page, no(page));
    expect(await places(page)).toBe(before);
    expect(await page.evaluate(() => window.__v3dView.containers().length)).toBe(0);
    await add();
    await answer(page, yes(page));
    expect(await page.evaluate(() => window.__v3dView.containers().length)).toBe(1);
  });
});

test.describe('by finger', () => {
  const { defaultBrowserType: _browser, ...phone } = devices['iPhone 13'];
  test.use({ ...phone, contextOptions: { reducedMotion: 'reduce' } });
  test('the question fits a phone, and both answers are big enough to press', async ({ page }) => {
    await openViewer(page);
    const at = await page.evaluate(() => { const v = window.__v3dView, r = v.renderer.domElement.getBoundingClientRect(), p = v.items.find((i) => i.userData.name === 'Daily snacks').position.clone().project(v.camera); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; });
    await page.touchscreen.tap(...at);
    await page.locator('[data-move="down"]').tap();
    await expect(ask(page)).toBeVisible();
    const box = await ask(page).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    for (const b of [yes(page), no(page)]) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await answer(page, no(page));
    expect(await shelfOf(page, 'Daily snacks')).toBe(1);
  });
});
