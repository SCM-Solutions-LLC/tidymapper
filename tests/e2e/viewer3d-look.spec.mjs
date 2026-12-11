import { test, expect } from 'playwright/test';
import { openViewer } from './helpers.mjs';

/* "The 3d look itself still needs help. It should look a little more
   polished" (Saawan, 12-11). What made it read as a prototype was measurable:
   a near-white case (0xebeee3) rendered grey-green on screen, rgb(130,134,120)
   on the side facing the viewer, lit by a grey-green bounce under a filmic
   tone curve, and
   a square floor ended in a hard grey horizon across the frame. Both are
   asserted on rendered pixels, the way viewer3d-environment does. */

async function pixels(page) {
  return page.evaluate(async () => {
    const THREE = await import('/vendor/three/three.module.min.js');
    const { renderer, scene, camera } = window.__v3dView;
    scene.updateMatrixWorld(true);
    // The case's left side, which faces the viewer and away from the key light.
    let side = null;
    scene.traverse((node) => {
      if (!node.isMesh || !node.geometry || !node.geometry.parameters || node.material.transparent) return;
      const g = node.geometry.parameters;
      if (g.width < 2 && g.height > 60 && g.depth > 8 && (!side || node.position.x < side.position.x)) side = node;
    });
    const at = new THREE.Vector3();
    side.getWorldPosition(at);
    at.x -= side.geometry.parameters.width / 2;
    at.project(camera);
    renderer.render(scene, camera);
    const gl = renderer.getContext();
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const read = (fx, fy) => {
      const buf = new Uint8Array(4);
      gl.readPixels(Math.round(fx * (w - 1)), Math.round(fy * (h - 1)), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      return [buf[0], buf[1], buf[2]];
    };
    return {
      side: read((at.x + 1) / 2, (at.y + 1) / 2),
      // readPixels counts from the bottom: these are the frame's four corners.
      corners: [read(0, 0), read(1, 0), read(0, 1), read(1, 1)],
      bg: scene.background.clone().convertLinearToSRGB().toArray().map((v) => Math.round(v * 255)),
    };
  });
}

test('a white case renders light and warm, not grey-green', async ({ page }) => {
  await openViewer(page);
  await page.waitForTimeout(800);
  const { side } = await pixels(page);
  const lum = (0.2126 * side[0] + 0.7152 * side[1] + 0.0722 * side[2]) / 255;
  expect(lum, `side panel rgb(${side}) should read as a light surface`).toBeGreaterThan(0.72);
  expect(side[0], `side panel rgb(${side}) should not lean green`).toBeGreaterThanOrEqual(side[1]);
});

test('the floor fades into the background before the edge of the frame', async ({ page }) => {
  await openViewer(page);
  await page.waitForTimeout(800);
  const { corners, bg } = await pixels(page);
  // The top corners are open background; a square floor's horizon left the bottom ones grey.
  for (const corner of corners) {
    const off = Math.max(...corner.map((v, i) => Math.abs(v - bg[i])));
    expect(off, `corner rgb(${corner}) against background rgb(${bg})`).toBeLessThan(30);
  }
});

/* Second pass: the items. A carton, a bin, a folded towel and a tool handle
   were each a bare BoxGeometry, and a razor-edged box is what makes a scene
   read as blocks. Their edges are turned now (scene.js roundedBox). */
test('no item on a shelf is a razor-edged box', async ({ page }) => {
  await openViewer(page);
  const { items, boxes } = await page.evaluate(() => {
    const view = window.__v3dView;
    const sharp = view.items.filter((m) => m.geometry && m.geometry.type === 'BoxGeometry');
    return { items: view.items.length, boxes: sharp.map((m) => m.name) };
  });
  expect(items, 'the sample pantry has items to look at').toBeGreaterThan(5);
  expect(boxes).toEqual([]);
});
