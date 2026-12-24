import { test, expect } from './fixtures.mjs';
import { openViewer } from './helpers.mjs';

/* "I think it would help a lot with the clunkiness of the viewer" (Saawan,
   12-24: both how it looks and how it moves). A dragged jar left its bin
   behind, nothing made room for it, and every drop jumped into place. */

const at = (page, name) => page.evaluate((n) => {
  const v = window.__v3dView;
  const r = v.renderer.domElement.getBoundingClientRect();
  const m = v.items.find((i) => i.userData.name === n);
  const p = m.position.clone().project(v.camera);
  const org = m.userData.organizer;
  return { shelf: m.userData.shelfIndex, slot: m.userData.slot, y: m.position.y, orgY: org ? org.position.y : null,
    sx: r.left + (p.x + 1) / 2 * r.width, sy: r.top + (1 - p.y) / 2 * r.height };
}, name);
const places = (page) => page.evaluate(() => window.__v3dView.placements());

test('an organizer travels with what it holds, and the shelf makes room before the drop', async ({ page }) => {
  await openViewer(page);
  await page.locator('#v3d-canvas').scrollIntoViewIfNeeded();
  const from = await at(page, 'Bulk overflow');
  const to = await at(page, 'Pasta & grains');
  expect(from.orgY, 'the sample keeps bulk in a basket').not.toBeNull();
  await page.mouse.move(from.sx, from.sy);
  await page.mouse.down();
  await page.mouse.move(to.sx, to.sy, { steps: 12 });
  const mid = await at(page, 'Bulk overflow');
  expect(mid.shelf, 'its place is open while it is still in the hand').toBe(to.shelf);
  expect(mid.orgY - from.orgY, 'the basket stayed behind').toBeGreaterThan(10);
  await page.mouse.up();
  const put = await at(page, 'Bulk overflow');
  expect(put.shelf).toBe(to.shelf);
  expect(mid.orgY - put.orgY, 'the basket was not in the hand with it').toBeCloseTo(1.2, 1);
});

test('a second finger puts everything back where it was', async ({ page }) => {
  await openViewer(page);
  const { before, during, after } = await page.evaluate(() => {
    const v = window.__v3dView, c = v.renderer.domElement, r = c.getBoundingClientRect();
    const spot = (n) => { const m = v.items.find((i) => i.userData.name === n); const p = m.position.clone().project(v.camera); return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height }; };
    const fire = (type, p, id) => c.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: p.x, clientY: p.y, bubbles: true }));
    v.controls.enabled = false;
    const a = spot('Daily snacks'), b = spot('Bulk overflow');
    const before = JSON.stringify(v.placements());
    fire('pointerdown', a, 5); fire('pointerup', a, 5);
    fire('pointerdown', a, 6); fire('pointermove', b, 6);
    const during = JSON.stringify(v.placements());
    fire('pointerdown', a, 7);
    const after = JSON.stringify(v.placements());
    fire('pointerup', a, 7); fire('pointerup', b, 6);
    return { before, during, after };
  });
  expect(during).not.toBe(before);
  expect(after).toBe(before);
});

/* What is drawn, against where things are: read inside the renderer's own
   render call, which is the only time the two differ. */
async function drawnTravel(page) {
  return page.evaluate(async () => {
    const v = window.__v3dView;
    const m = v.items.find((i) => i.userData.name === 'Large containers');
    const seen = [];
    const render = v.renderer.render.bind(v.renderer);
    await new Promise((r) => setTimeout(r, 300));
    v.renderer.render = (...a) => { seen.push(m.position.y); return render(...a); };
    const start = m.position.y;
    m.userData.shelfIndex -= 1;
    v.reflow();
    const end = m.position.y;
    // Until half a second passes with nothing drawn; a view that never rests runs out the clock.
    let idle = false;
    for (let i = 0; i < 20 && !idle; i += 1) {
      const n = seen.length;
      await new Promise((r) => setTimeout(r, 500));
      idle = seen.length === n;
    }
    return { start, end, now: m.position.y, seen, idle };
  });
}

test('a move is drawn on the way, reads as done at once, and stops drawing when it arrives', async ({ page }) => {
  await openViewer(page);
  await page.waitForTimeout(1200);
  const t = await drawnTravel(page);
  const between = t.seen.filter((y) => y > t.start + 0.5 && y < t.end - 0.5);
  expect(between.length, `drawn at ${t.seen.map((y) => y.toFixed(1))}`).toBeGreaterThan(1);
  expect(t.now).toBe(t.end);
  expect(t.seen.at(-1)).toBeCloseTo(t.end, 1);
  expect(t.idle, 'still drawing after it arrived').toBe(true);
});

test('a reader who asked for less motion gets the move with no glide', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openViewer(page);
  await page.waitForTimeout(1200);
  const t = await drawnTravel(page);
  expect(t.seen.length).toBeGreaterThan(0);
  for (const y of t.seen) expect(y).toBeCloseTo(t.end, 3);
});

test('adding a shelf keeps the view where the reader turned it', async ({ page }) => {
  await openViewer(page);
  const box = await page.locator('#v3d-canvas').boundingBox();
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 160, box.y + 10, { steps: 8 });
  await page.mouse.up();
  // The view coasts to a stop over a number of frames, and a slow machine takes
  // longer over them: wait for the last one, not for a length of time.
  await page.evaluate(() => new Promise((done) => {
    const r = window.__v3dView.renderer.info.render; let last = -1, still = 0;
    const look = () => { still = r.frame === last ? still + 1 : 0; last = r.frame; if (still > 10) done(); else requestAnimationFrame(look); };
    look();
  }));
  const dir = () => page.evaluate(() => { const v = window.__v3dView; return v.camera.position.clone().sub(v.controls.target).normalize().toArray(); });
  const before = await dir();
  await page.evaluate(() => {
    window.__old = window.__v3dView;
    document.getElementById('v3d-tab-adjust').click();
    const s = document.getElementById('v3d-shelf-count') || document.querySelector('#v3d-panel-adjust input[type=range]');
    s.value = String(Number(s.value) + 1);
    s.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForFunction(() => window.__v3dView !== window.__old);
  const after = await dir();
  before.forEach((n, i) => expect(after[i]).toBeCloseTo(n, 1));
});

test('choosing a thing in an organizer says what the organizer is and why', async ({ page }) => {
  await openViewer(page);
  await page.locator('#v3d-canvas').scrollIntoViewIfNeeded();
  const p = await at(page, 'Canned goods');
  await page.mouse.click(p.sx, p.sy);
  const line = page.locator('#v3d-move-detail');
  await expect(line).toBeVisible();
  await expect(line).toContainText(/in wide/);
  await expect(line).toContainText('See every can without digging');
  await page.mouse.click(...Object.values(await at(page, 'Large containers')).slice(-2));
  await expect(page.locator('#v3d-move-name')).toContainText('Large containers');
  await expect(line).toBeHidden();
  expect(await places(page)).toBeTruthy();
});
