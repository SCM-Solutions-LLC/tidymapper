import { test, expect, devices } from './fixtures.mjs';
import { openViewer } from './helpers.mjs';

/* "i can still be hard to look at other shelves and stuff when you're zoomed
   in. you should also have some type of direction on how to use the 3d zoom
   when you first start using it depending on if you're using mobile or
   desktop. i also still can't see what is in the containers" (Saawan, 12-24). */

const press = (page, what) => page.locator(`#v3d-pad [data-around="${what}"]`).click();
const look = (page) => page.evaluate(() => {
  const v = window.__v3dView;
  return { ...v.around.state(), target: v.controls.target.toArray(), dir: v.camera.position.clone().sub(v.controls.target).normalize().toArray(),
    dist: v.camera.position.distanceTo(v.controls.target) };
});
const places = (page) => page.evaluate(() => JSON.stringify(window.__v3dView.placements()));
const settled = (page) => page.evaluate(() => new Promise((done) => {
  const v = window.__v3dView, r = v.renderer.info.render; let last = -1, still = 0;
  const step = () => { still = r.frame === last ? still + 1 : 0; last = r.frame; if (still > 6) done(); else requestAnimationFrame(step); };
  step();
}));
/* A thing on the drawing, clear of the buttons round it. */
const inReach = (page) => page.evaluate(() => {
  const v = window.__v3dView, c = v.renderer.domElement, r = c.getBoundingClientRect();
  for (const item of v.items) {
    if (!item.userData.organizer || !item.visible) continue;
    const q = item.position.clone().project(v.camera);
    const x = r.left + (q.x + 1) / 2 * r.width, y = r.top + (1 - q.y) / 2 * r.height;
    const clear = [[0, 0], [90, 0], [-90, 0]].every(([dx]) => document.elementFromPoint(x + dx, y) === c);
    if (clear) return { x, y, id: item.userData.itemId, name: item.userData.name };
  }
  return null;
});
/* Few moves, and no waiting for the view to coast to rest: close up, without a
   graphics card, both took CI long enough to time the test out. */
const drag = async (page, from, dx, dy, button = 'left') => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button });
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2);
  await page.mouse.move(from.x + dx, from.y + dy);
  await page.mouse.up({ button });
};
const moved = (a, b) => Math.hypot(...a.map((n, i) => n - b[i]));

test.describe('zoomed in', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('the buttons go shelf by shelf, name each one, and come back to the whole', async ({ page }) => {
    await openViewer(page);
    const whole = await look(page);
    await expect(page.locator('#v3d-pad [data-around="whole"]')).toBeHidden();
    const stops = await page.evaluate(() => window.__v3dView.around.stops());
    expect(stops.length).toBeGreaterThan(2);
    const heights = [];
    for (const name of stops) {
      await press(page, 'down');
      await expect(page.locator('#v3d-pad-name')).toHaveText(name);
      await expect.poll(async () => (await look(page)).dist, `${name} is not close up`).toBeLessThan(whole.dist / 1.4);
      const at = await look(page);
      heights.push(at.target[1]);
    }
    expect(heights[0] - heights[2], 'the view did not go down the shelves').toBeGreaterThan(10);
    await expect(page.locator('#v3d-pad [data-around="down"]')).toHaveAttribute('aria-disabled', 'true');
    await press(page, 'whole');
    await settled(page);
    const back = await look(page);
    expect(moved(back.target, whole.target)).toBeLessThan(0.1);
    expect(back.dist).toBeCloseTo(whole.dist, 0);
    await expect(page.locator('#v3d-pad-name')).toBeHidden();
  });

  test('a drag slides to the next shelf and moves nothing, even off a box; the right button turns', async ({ page }) => {
    await openViewer(page);
    await press(page, 'down'); await press(page, 'down');
    await settled(page);
    const was = await places(page), before = await look(page), on = await inReach(page);
    expect(on, 'no box in reach to press').toBeTruthy();
    await drag(page, on, 0, -90);
    await expect.poll(async () => before.target[1] - (await look(page)).target[1], 'dragging up did not bring up what is below').toBeGreaterThan(3);
    const slid = await look(page);
    expect(moved(slid.dir, before.dir), 'the drag turned the view').toBeLessThan(0.02);
    expect(await places(page), 'the drag carried a box off').toBe(was);
    await expect(page.locator('#v3d-move')).toBeHidden();
    await drag(page, on, 80, 0, 'right');
    await expect.poll(async () => moved((await look(page)).dir, slid.dir), 'the right button did not turn it').toBeGreaterThan(0.1);
  });

  test('the view cannot be slid off the space, and zooming out brings it back', async ({ page }) => {
    // A small drawing: this is many frames, and CI draws each without a graphics card.
    await page.setViewportSize({ width: 700, height: 900 });
    await openViewer(page);
    const whole = await look(page);
    await press(page, 'down'); await press(page, 'down');
    await settled(page);
    const box = await page.locator('#v3d-canvas').boundingBox();
    const from = { x: box.x + 200, y: box.y + box.height - 60 };
    for (let i = 0; i < 5; i++) await drag(page, from, 0, -400);
    const low = await look(page);
    expect(low.target[1], 'the view left the space').toBeGreaterThan(-1);
    await page.locator('#v3d-pad [data-around="out"]').evaluate((b) => { for (let i = 0; i < 6; i++) b.click(); });
    await expect.poll(async () => moved((await look(page)).target, whole.target)).toBeLessThan(0.1);
  });

  test('scrolling goes in on the spot under the pointer', async ({ page }) => {
    await openViewer(page);
    const box = await page.locator('#v3d-canvas').boundingBox();
    const at = { x: box.x + box.width / 2, y: box.y + box.height * 0.78 };
    const before = await look(page);
    await page.mouse.move(at.x, at.y);
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -120);
    await settled(page);
    const after = await look(page);
    expect(after.zoomed).toBe(true);
    expect(before.target[1] - after.target[1], 'it went in on the middle').toBeGreaterThan(6);
  });

  test('the shelf being looked at survives a rebuild of the drawing', async ({ page }) => {
    await openViewer(page);
    await press(page, 'down'); await press(page, 'down');      // well above the middle
    await settled(page);
    const before = await look(page);
    await page.evaluate(() => { window.__old = window.__v3dView; });
    await page.locator('#v3d-tab-adjust').click();
    await page.locator('#v3d-h').evaluate((el) => { el.value = String(Number(el.value) + 1); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForFunction(() => window.__v3dView && window.__v3dView !== window.__old);
    await settled(page);
    const after = await look(page);
    expect(after.zoomed).toBe(true);
    expect(moved(after.target, before.target)).toBeLessThan(4);
  });
});

test.describe('what is in the containers', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('close up, the boxes say what is in them, clear of each other', async ({ page }) => {
    await openViewer(page);
    await expect(page.locator('.v3d-tag:visible')).toHaveCount(0);
    await press(page, 'down'); await press(page, 'down');
    await settled(page);
    const tag = page.locator('.v3d-tag:visible', { hasText: 'Daily snacks' });
    await expect(tag).toContainText(/Things like: .*crackers/i);
    // Where there is least room for them, on every shelf.
    await page.setViewportSize({ width: 390, height: 844 });
    await press(page, 'whole');
    let most = 0;
    for (let i = await page.evaluate(() => window.__v3dView.around.stops().length); i > 0; i--) {
      await press(page, 'down');
      await settled(page);
      const rects = await page.locator('.v3d-tag:visible').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
      most = Math.max(most, rects.length);
      rects.forEach((x, k) => rects.slice(k + 1).forEach((y) => {
        expect(x[0] < y[2] && x[2] > y[0] && x[1] < y[3] && x[3] > y[1], 'two tags overlap').toBe(false);
      }));
    }
    expect(most).toBeGreaterThan(1);
    await page.locator('#v3d-labels-btn').click();
    await expect(page.locator('.v3d-tag:visible')).toHaveCount(0);
  });

  test('choosing a box says what is in it, and a double-click opens it', async ({ page }) => {
    await openViewer(page);
    const on = await inReach(page);
    await page.mouse.click(on.x, on.y);
    await expect(page.locator('#v3d-move-detail')).toContainText(/Things like: |Inside: /);
    await page.locator('#v3d-move [data-move="done"]').click();
    await page.waitForTimeout(450);
    const now = await inReach(page);     // pressing Done may have scrolled the page
    await page.mouse.dblclick(now.x, now.y);
    await expect(page.locator('#v3d-apart-card')).toContainText(on.name);
  });
});

test.describe('the first-time guide', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test('a mouse gets words for a mouse, once, and the ? button brings them back', async ({ page }) => {
    await openViewer(page);
    const guide = page.locator('#v3d-guide');
    await expect(guide).toBeVisible();
    await expect(guide).toContainText('Scroll');
    await expect(guide).not.toContainText(/pinch|tap/i);
    await page.locator('#v3d-guide-ok').click();
    await expect(guide).toBeHidden();
    await expect(page.locator('#v3d-keys-btn')).toHaveAttribute('aria-expanded', 'false');
    await page.reload();
    await openViewer(page, { sample: false });
    await expect(page.locator('#v3d-pad')).toBeVisible();
    await expect(guide).toBeHidden();
    await page.locator('#v3d-keys-btn').click();
    await expect(guide).toBeVisible();
    await page.keyboard.press('Tab');
    await page.locator('#v3d-keys-btn').click();
    await expect(guide).toBeHidden();
  });

  test.describe('on a phone', () => {
    const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['iPhone 13'];
    test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, contextOptions: { reducedMotion: 'reduce' } });

    test('a finger gets words for a finger, and the guide leaves its button in reach', async ({ page }) => {
      await openViewer(page);
      const guide = page.locator('#v3d-guide');
      await expect(guide).toContainText('Pinch');
      await expect(guide).not.toContainText(/scroll|click/i);
      const inside = await guide.evaluate((g) => {
        const b = document.getElementById('v3d-guide-ok').getBoundingClientRect(), r = g.getBoundingClientRect();
        return b.bottom <= r.bottom && b.top >= r.top && b.height >= 44;
      });
      expect(inside).toBe(true);
      await page.locator('#v3d-guide-ok').tap();
      await expect(guide).toBeHidden();
    });

    test('two quick taps on a box look inside it, and one tap does not', async ({ page }) => {
      await openViewer(page);
      await page.locator('#v3d-guide-ok').tap();
      const on = await inReach(page);
      await page.touchscreen.tap(on.x, on.y);
      await expect(page.locator('#v3d-move-name')).toContainText(on.name);
      await page.waitForTimeout(500);
      await expect(page.locator('#v3d-apart-card')).toBeHidden();
      await page.locator('#v3d-move [data-move="done"]').tap();
      /* Sent together, as a finger makes them. One after the other, each waits
         for a frame, and on CI they were further apart than two quick taps. */
      const cdp = await page.context().newCDPSession(page), t = Date.now() / 1000;
      const finger = (type, after) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: t + after, touchPoints: type === 'touchEnd' ? [] : [{ x: on.x, y: on.y }] });
      await Promise.all([finger('touchStart', 0), finger('touchEnd', 0.05), finger('touchStart', 0.18), finger('touchEnd', 0.23)]);
      await expect(page.locator('#v3d-apart-card')).toContainText(on.name);
    });
  });
});
