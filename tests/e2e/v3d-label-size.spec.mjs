import { test, expect } from 'playwright/test';

/* QA (12-08): the 3D zone labels were too small to read on a phone. Sized in
   the world alone, their text drew about 6px tall at 390px wide and 7px on a
   laptop at the opening camera. Each visible label's pill now holds at least
   25 CSS px on screen, which is 12px type. */
for (const [w, h] of [[390, 844], [1280, 800]]) {
  test(`zone labels are readable at ${w}px wide`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/index.html');
    await page.locator('#sample-3d').scrollIntoViewIfNeeded();
    await page.getByRole('button', { name: 'Try it in 3D' }).click();
    await page.waitForFunction(() => window.__v3dView && window.__v3dView.scene, null, { timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => {
      const v = window.__v3dView, cam = v.camera, H = v.renderer.domElement.clientHeight;
      const px = [];
      v.scene.traverse(n => {
        if (!n.userData || !n.userData.isZoneLabel || !n.visible) return;
        const p = n.getWorldPosition(n.position.clone()).applyMatrix4(cam.matrixWorldInverse);
        px.push(n.scale.y / (2 * -p.z * Math.tan(cam.fov * Math.PI / 360)) * H);
      });
      return px.length ? Math.min(...px) : 0;
    }), { timeout: 10_000 }).toBeGreaterThanOrEqual(24.5);
  });
}
