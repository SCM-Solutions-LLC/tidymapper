import { test, expect } from './fixtures.mjs';

/* Look pass 3 (Saawan, 12-11): the names on the drawing covered what they
   named. Two things were measurable. A drawer bank's labels drew about twice
   the height of a pantry's on a desktop, because a label was sized in the
   world and only floored on screen; and every label sat a few inches above
   its shelf, which is across the middle of the things standing on it. */

async function openSetup(page, space, id) {
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof window.openViewer3d === 'function');
  await page.evaluate(async ([sp, setup]) => {
    const [{ scenarioKeyFor }, { getDemoScenario }, { normalizeAi }, { state }] = await Promise.all([
      import('/js/wizard-data.js'), import('/js/demo-scenarios.js'), import('/js/plan.js'), import('/js/state.js'),
    ]);
    state.space = sp; state.setup = setup; state.dims = null;
    state.ai = normalizeAi(getDemoScenario(scenarioKeyFor(sp, setup), null, { kids: { present: 'no' }, pets: { present: 'no' }, mobility: [] }, null));
    await window.openViewer3d();
  }, [space, id]);
  await page.locator('#v3d-canvas[data-layout]').waitFor({ state: 'attached', timeout: 20_000 });
  await page.waitForFunction(() => window.__v3dView && window.__v3dView.scene);
  await page.waitForTimeout(400);
}

/** Each shown zone label: its height on screen and where its top edge falls, in CSS px. */
const labels = (page) => page.evaluate(() => {
  const v = window.__v3dView, cam = v.camera, H = v.renderer.domElement.clientHeight;
  const tan = Math.tan(cam.fov * Math.PI / 360);
  const out = [];
  v.scene.traverse((n) => {
    if (!n.userData || !n.userData.isZoneLabel || !n.visible) return;
    const p = n.position.clone().applyMatrix4(cam.matrixWorldInverse);
    const perPx = H / (2 * -p.z * tan);
    const mid = H / 2 - p.y * perPx;
    out.push({
      text: n.userData.labelText, shelf: n.userData.zoneShelfIndex,
      px: n.scale.y * perPx, top: mid - n.scale.y * (1 - n.center.y) * perPx,
    });
  });
  return out;
});

for (const [space, id] of [['pantry', 'cabinet'], ['drawers', 'tower'], ['garage', 'utility']]) {
  test(`${space}/${id}: every zone label is the same height on screen`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await openSetup(page, space, id);
    const found = await labels(page);
    expect(found.length).toBeGreaterThan(1);
    for (const l of found) {
      expect(l.px, l.text).toBeGreaterThan(24);
      expect(l.px, l.text).toBeLessThan(26);
    }
  });
}

for (const [space, id] of [['pantry', 'cabinet'], ['garage', 'utility']]) {
  test(`${space}/${id}: a shelf's label hangs below the things standing on it`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await openSetup(page, space, id);
    const found = await labels(page);
    /* The middle of each item on screen, by the shelf it stands on. */
    const items = await page.evaluate(async () => {
      const THREE = await import('/vendor/three/three.module.min.js');
      const v = window.__v3dView, H = v.renderer.domElement.clientHeight;
      const out = [];
      v.scene.traverse((n) => {
        if (!n.userData || n.userData.shelfIndex === undefined || n.userData.organizer || !n.userData.label) return;
        const c = new THREE.Box3().setFromObject(n).getCenter(new THREE.Vector3()).project(v.camera);
        out.push({ shelf: n.userData.shelfIndex, mid: (1 - c.y) / 2 * H });
      });
      return out;
    });
    expect(items.length).toBeGreaterThan(2);
    let checked = 0;
    for (const l of found) {
      for (const item of items.filter((i) => i.shelf === l.shelf)) {
        expect(l.top, `${l.text} sits over an item on its own shelf`).toBeGreaterThan(item.mid);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(2);
  });
}

test('a safety flag joins its label with one separator, not a gap', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await openSetup(page, 'pantry', 'cabinet');
  const flagged = (await labels(page)).filter((l) => /keep high/.test(l.text));
  expect(flagged.length).toBeGreaterThan(0);
  for (const l of flagged) expect(l.text).not.toMatch(/\s{2,}/);
});
