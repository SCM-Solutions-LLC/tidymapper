import { test, expect } from 'playwright/test';
import { openViewer, putAnyway } from './helpers.mjs';

/* "There are also spice racks and stuff that can't be moved" (Saawan, 12-11).
   A riser, a turntable or a bin is drawn under the item it holds and travels
   with it, but only the item was a pick target: a press on the rack itself
   found nothing. A press on the organizer now picks up the item it holds,
   and the organizer goes with it. */

/** A point on screen that lands on an organizer and on no item. */
async function bareOrganizerPoint(page) {
  await page.locator('#v3d-canvas').scrollIntoViewIfNeeded();
  return page.evaluate(async () => {
    const THREE = await import('three');
    const v = window.__v3dView;
    const r = v.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    const hosts = v.items.filter((m) => m.userData.organizer && m.userData.organizer.userData.type === 'riser');
    for (const host of hosts) {
      const org = host.userData.organizer;
      const box = new THREE.Box3().setFromObject(org);
      for (let fy = 0.1; fy < 1; fy += 0.2) for (let fx = 0.1; fx < 1; fx += 0.1) {
        const p = new THREE.Vector3(
          box.min.x + (box.max.x - box.min.x) * fx,
          box.min.y + (box.max.y - box.min.y) * fy,
          box.max.z,
        ).project(v.camera);
        ray.setFromCamera(new THREE.Vector2(p.x, p.y), v.camera);
        if (ray.intersectObjects(v.items, false).length) continue;
        // The nearest organizer along the ray has to be this riser, not a bin in front of it.
        const all = v.items.filter((m) => m.userData.organizer).flatMap((m) => [
          m.userData.organizer, ...(m.userData.organizer.userData.displayCopies || []).filter((c) => c.visible)]);
        const first = ray.intersectObjects(all, true)[0];
        let o = first && first.object;
        while (o && o !== org) o = o.parent;
        if (!o) continue;
        return { name: host.userData.name, shelf: host.userData.shelfIndex,
          x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
      }
    }
    return null;
  });
}

test('dragging a riser moves it and what sits on it to another shelf', async ({ page }) => {
  await openViewer(page);
  const at = await bareOrganizerPoint(page);
  expect(at, 'no riser in the sample with a bare spot to press').not.toBeNull();
  const target = await page.evaluate((shelf) => {
    const v = window.__v3dView;
    const r = v.renderer.domElement.getBoundingClientRect();
    // The lower shelf takes anything; the top one is kept for light, rarely used things.
    const other = v.items.find((m) => m.userData.shelfIndex === (shelf === 3 ? 2 : 3));
    const p = other.position.clone().project(v.camera);
    return { shelf: other.userData.shelfIndex, x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  }, at.shelf);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const after = await page.evaluate((n) => {
    const m = window.__v3dView.items.find((i) => i.userData.name === n);
    return { item: m.userData.shelfIndex, organizer: m.userData.organizer.userData.shelfIndex };
  }, at.name);
  expect(after.item).toBe(target.shelf);
  expect(after.organizer, 'the riser stayed behind').toBe(target.shelf);
});

/* The mouse keeps its one-step drag, and gains the choice: a click that does
   not move chooses the item, so the move bar and its arrows work with a
   mouse, and a click on nothing lets go. Laptop and wide desktop. */
for (const viewport of [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
  test.describe(`with a mouse at ${viewport.width}px`, () => {
    test.use({ viewport });

    const centreOf = (page, name) => page.evaluate((n) => {
      const v = window.__v3dView;
      const r = v.renderer.domElement.getBoundingClientRect();
      const m = v.items.find((i) => i.userData.name === n);
      const p = m.position.clone().project(v.camera);
      return { shelf: m.userData.shelfIndex, slot: m.userData.slot,
        x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
    }, name);

    test('a click chooses an item, the arrows move it, a click on nothing lets go', async ({ page }) => {
      await openViewer(page);
      await page.locator('#v3d-canvas').scrollIntoViewIfNeeded();
      const item = await centreOf(page, 'Large containers');
      await page.mouse.click(item.x, item.y);
      await expect(page.locator('#v3d-move-name')).toContainText('Large containers');
      expect((await centreOf(page, 'Large containers')).shelf, 'a click moved it').toBe(item.shelf);

      await page.getByRole('button', { name: 'Up a shelf' }).click();
      expect((await centreOf(page, 'Large containers')).shelf).toBe(item.shelf - 1);
      await putAnyway(page);

      const box = await page.locator('#v3d-canvas').boundingBox();
      await page.mouse.click(box.x + 12, box.y + box.height / 2);
      await expect(page.locator('#v3d-move')).toBeHidden();
    });

    test('a plain drag still moves an item in one go', async ({ page }) => {
      await openViewer(page);
      await page.locator('#v3d-canvas').scrollIntoViewIfNeeded();
      const from = await centreOf(page, 'Coffee & tea');
      const to = await centreOf(page, 'Large containers');
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(300);
      expect((await centreOf(page, 'Coffee & tea')).shelf).toBe(to.shelf);
    });
  });
}
