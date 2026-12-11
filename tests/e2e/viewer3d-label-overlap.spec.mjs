import { test, expect } from 'playwright/test';

/* Zone labels are held at a readable 25px on screen and slid sideways to stay
   inside a phone's frame. Both rules move a label toward its neighbours and
   neither looked at them: on a phone two closet labels, "Upper shelf: right
   side" and "Upper rod: jackets and knits", were drawn 17px apart, one pill
   over the other (QA retest, 2026-12-10).

   Each setup's own plan is drawn at the 390 viewer's canvas size, at rest
   and swung either way, and no two zone labels the renderer shows may share
   pixels. Two guards keep a lazy fix out: a label facing the camera stays
   shown, and a label that had room where its builder put it stays there. */

const PHONE = { w: 352, h: 560 };

test('no two zone labels overlap in a phone-width frame, at rest and orbited', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/index.html');
  const results = await page.evaluate(async ({ w, h }) => {
    const [{ SETUP_TYPES, scenarioKeyFor }, { resolveLayout }, { getDemoScenario }, { normalizeAi }, { state }, { buildScene }] = await Promise.all([
      import('/js/wizard-data.js'), import('/js/layout.js'), import('/js/demo-scenarios.js'),
      import('/js/plan.js'), import('/js/state.js'), import('/js/three/scene.js'),
    ]);
    state.dims = null;
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const read = (view) => {
      const cam = view.camera;
      cam.updateMatrixWorld();
      const right = cam.position.clone().setFromMatrixColumn(cam.matrixWorld, 0);
      const up = cam.position.clone().setFromMatrixColumn(cam.matrixWorld, 1);
      const dir = cam.getWorldDirection(cam.position.clone());
      const px = (v) => { const p = v.project(cam); return { x: (p.x + 1) / 2 * w, y: (1 - p.y) / 2 * h }; };
      const labels = [];
      view.scene.traverse((n) => {
        if (!n.userData || !n.userData.isZoneLabel) return;
        const facing = !n.userData.faceNormal || n.userData.faceNormal.dot(dir) < -0.12;
        const corner = (sx, sy) => px(n.position.clone()
          .addScaledVector(right, sx * n.scale.x / 2)
          .addScaledVector(up, n.scale.y * (sy > 0 ? 1 - n.center.y : -n.center.y)));
        const tl = corner(-1, 1), br = corner(1, -1);
        // Where the label would sit had nothing moved it up or down.
        const anchorY = px(n.userData.basePosition.clone()).y;
        const centreY = px(n.position.clone()).y;
        labels.push({
          text: n.userData.labelText, visible: n.visible, facing,
          x0: tl.x, x1: br.x, y0: tl.y, y1: br.y, moved: centreY - anchorY,
        });
      });
      return labels;
    };
    const out = [];
    for (const [space, setups] of Object.entries(SETUP_TYPES)) {
      for (const setup of setups) {
        const raw = getDemoScenario(scenarioKeyFor(space, setup.id), null,
          { kids: { present: 'no' }, pets: { present: 'no' }, mobility: [] }, {}, setup.id);
        const ai = normalizeAi(raw);
        const layout = resolveLayout({ ai, setup: setup.id, scenarioKey: space, map: ai.map });
        const canvas = document.createElement('canvas');
        canvas.style.cssText = `position:fixed;left:-2000px;top:0;width:${w}px;height:${h}px`;
        document.body.appendChild(canvas);
        const view = buildScene({
          geometry: ai.geometry, map: ai.map, placements: [], canvas, layout, representativeItems: false, environment: false,
          organizerPlan: { space, styles: [], prefs: [], productNeeds: ai.productNeeds, existingText: '' },
        });
        const target = view.controls.target;
        const start = view.camera.position.clone().sub(target);
        for (const swing of [0, 0.7, -0.7]) {
          view.camera.position.copy(start).applyAxisAngle(view.camera.up, swing).add(target);
          view.controls.update();
          view.requestRender();
          await frame();
          out.push({ key: `${space}/${setup.id}`, swing, labels: read(view) });
        }
        view.dispose();
        view.renderer.forceContextLoss();
        canvas.remove();
      }
    }
    return out;
  }, PHONE);

  expect(new Set(results.map((r) => r.key)).size).toBe(37);
  const overlapping = [], hidden = [], wandered = [], offFrame = [];
  const apart = (a, b) => a.x1 <= b.x0 + 0.5 || b.x1 <= a.x0 + 0.5 || a.y1 <= b.y0 + 0.5 || b.y1 <= a.y0 + 0.5;
  for (const { key, swing, labels } of results) {
    const at = `${key} swung ${swing}`;
    const shown = labels.filter((l) => l.visible);
    for (const l of labels) if (l.facing && !l.visible) hidden.push(`${at}: "${l.text}"`);
    for (const l of shown) if (l.y1 > PHONE.h + 0.5) offFrame.push(`${at}: "${l.text}" ends at ${l.y1.toFixed(0)}px of ${PHONE.h}`);
    for (let i = 0; i < shown.length; i++) {
      for (let j = i + 1; j < shown.length; j++) {
        if (!apart(shown[i], shown[j])) overlapping.push(`${at}: "${shown[i].text}" over "${shown[j].text}"`);
      }
    }
    /* A label moved off its shelf must have had a reason: a neighbour to
       make room for (another label within a few pills of it), or a bottom
       edge that hung past the frame where its builder put it. */
    for (const l of shown.filter((x) => Math.abs(x.moved) > 1)) {
      const mid = (l.y0 + l.y1) / 2;
      const crowded = shown.some((o) => o !== l && Math.abs((o.y0 + o.y1) / 2 - mid) < 80);
      const hungOff = l.moved < 0 && l.y1 - l.moved > PHONE.h * 0.98;
      if (!crowded && !hungOff) wandered.push(`${at}: "${l.text}" moved ${l.moved.toFixed(1)}px with nothing near it`);
    }
  }
  expect(overlapping, `zone labels drawn over each other:\n${overlapping.join('\n')}`).toEqual([]);
  expect(offFrame, `labels pushed off the bottom of the frame:\n${offFrame.join('\n')}`).toEqual([]);
  expect(hidden, `labels facing the camera but hidden:\n${hidden.join('\n')}`).toEqual([]);
  expect(wandered, `labels moved off their shelf for no reason:\n${wandered.join('\n')}`).toEqual([]);
});
