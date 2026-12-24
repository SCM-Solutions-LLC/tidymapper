import { test, expect, devices } from './fixtures.mjs';
import { openViewer } from './helpers.mjs';

/* "Can I look into the boxes to see what was placed in there? ... can show a
   whole breakdown" (Saawan, 12-24). Take it apart lays every box and loose
   thing out; one chosen comes forward with what is in it, named. */

const places = (page) => page.evaluate(() => JSON.stringify(window.__v3dView.placements()));
const settled = (page) => page.evaluate(() => new Promise((done) => {
  // Several frames with no new one asked for.
  const v = window.__v3dView, r = v.renderer.info.render; let last = -1, still = 0;
  const look = () => { still = r.frame === last ? still + 1 : 0; last = r.frame; if (still > 6) done(); else requestAnimationFrame(look); };
  look();
}));
const chip = (page, name) => page.locator('#v3d-apart-strip').getByRole('button', { name, exact: true });
const card = (page) => page.locator('#v3d-apart-card');

test.describe('taken apart', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('every thing in the space is laid out and listed, and goes back exactly as it was', async ({ page }) => {
    await openViewer(page);
    const before = await places(page);
    const camera = await page.evaluate(() => window.__v3dView.camera.position.toArray());
    const names = await page.evaluate(() => window.__v3dView.items.map((i) => i.userData.name).sort());
    await page.locator('#v3d-apart-btn').click();
    await expect(page.locator('#v3d-apart-btn')).toHaveText('Put it back together');
    expect((await page.locator('#v3d-apart-strip [data-part]').allTextContents()).sort()).toEqual(names);
    await expect(card(page)).toBeHidden();
    expect(await places(page), 'taking it apart moved something').toBe(before);
    await page.locator('#v3d-apart-btn').click();
    await expect(page.locator('#v3d-apart-strip')).toBeHidden();
    await settled(page);
    expect(await places(page)).toBe(before);
    const back = await page.evaluate(() => window.__v3dView.camera.position.toArray());
    back.forEach((n, i) => expect(n).toBeCloseTo(camera[i], 1));
    // And it can be arranged again.
    await page.evaluate(() => { const v = window.__v3dView; v.controls.enabled = false; });
    const at = await page.evaluate(() => {
      const v = window.__v3dView, r = v.renderer.domElement.getBoundingClientRect();
      const p = v.items.find((i) => i.userData.name === 'Large containers').position.clone().project(v.camera);
      return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height];
    });
    await page.mouse.click(...at);
    await expect(page.locator('#v3d-move-name')).toContainText('Large containers');
  });

  test('a box opens on what is in it, and a guess is said to be one', async ({ page }) => {
    await openViewer(page);
    await page.locator('#v3d-apart-btn').click();
    await chip(page, 'Daily snacks').click();
    await expect(card(page)).toContainText('Daily snacks');
    await expect(card(page)).toContainText('Clear bin');
    await expect(card(page)).toContainText('Crackers');
    await expect(card(page)).toContainText('Your plan names the group, not each thing in it.');
    await settled(page);
    const drawn = await page.evaluate(() => {
      const v = window.__v3dView, d = v.apart.drawn(), c = v.renderer.domElement.getBoundingClientRect();
      const item = v.items.find((i) => i.userData.name === 'Daily snacks');
      const mine = [item, ...item.userData.displayCopies];
      const box = document.getElementById('v3d-apart-card').getBoundingClientRect();
      return { things: item.userData.things.length,
        out: d.poses.filter((p) => mine.includes(p.o)).map((p) => { const q = p.p.clone().project(v.camera); return c.left + (q.x + 1) / 2 * c.width; }),
        clear: box.right };
    });
    expect(drawn.out, 'one of each thing').toHaveLength(drawn.things);
    for (const x of drawn.out) expect(x, 'a thing is behind the card').toBeGreaterThan(drawn.clear);
    // One thing the plan does name is itself, with no such note.
    await chip(page, 'Large containers').click();
    await expect(card(page)).toContainText('It stands on its own');
    await expect(card(page)).not.toContainText('Your plan names the group');
  });

  test('a press on a piece brings it forward, a press beside it lets go, and Escape steps back out', async ({ page }) => {
    await openViewer(page);
    await page.locator('#v3d-apart-btn').click();
    await settled(page);
    await page.locator('#v3d-canvas').scrollIntoViewIfNeeded();
    const at = await page.evaluate(() => {
      const v = window.__v3dView, r = v.renderer.domElement.getBoundingClientRect();
      const item = v.items.find((i) => i.userData.name === 'Large containers');
      const p = v.apart.drawn().poses.find((q) => q.o === item).p.clone().project(v.camera);
      return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height];
    });
    await page.mouse.click(...at);
    await expect(card(page)).toContainText('Large containers');
    await settled(page);
    const r = await page.locator('#v3d-canvas').boundingBox();
    await page.mouse.click(r.x + r.width - 14, r.y + r.height - 14);
    await expect(card(page)).toBeHidden();
    await page.locator('#v3d-canvas').focus();
    await page.keyboard.press('ArrowRight');
    await expect(card(page)).toContainText('1 of ');
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#v3d-apart-count')).toHaveText(/^(\d+) of \1$/);
    await page.keyboard.press('Escape');
    await expect(card(page)).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.locator('#v3d-apart-btn')).toHaveText('Take it apart');
    await expect(page.locator('#v3d-apart-btn')).toBeFocused();
  });

  test('Look inside on a chosen box goes straight to it', async ({ page }) => {
    await openViewer(page);
    const at = await page.evaluate(() => {
      const v = window.__v3dView, r = v.renderer.domElement.getBoundingClientRect();
      v.renderer.domElement.scrollIntoView({ block: 'center' });
      const s = v.renderer.domElement.getBoundingClientRect();
      const p = v.items.find((i) => i.userData.name === 'Bulk overflow').position.clone().project(v.camera);
      return [s.left + (p.x + 1) / 2 * r.width, s.top + (1 - p.y) / 2 * r.height];
    });
    await page.mouse.click(...at);
    await page.getByRole('button', { name: 'Look inside' }).click();
    await expect(card(page)).toContainText('Bulk overflow');
    await expect(page.locator('#v3d-move')).toBeHidden();
  });

  test('a change to the shelves while it is apart puts it back together first', async ({ page }) => {
    await openViewer(page);
    await page.locator('#v3d-apart-btn').click();
    await chip(page, 'Daily snacks').click();
    await page.locator('#v3d-tab-adjust').click();
    const slider = page.locator('#v3d-shelf-count');
    await slider.evaluate((el) => { el.value = String(Number(el.value) + 1); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
    await expect(page.locator('#v3d-apart-btn')).toHaveText('Take it apart');
    await expect(card(page)).toBeHidden();
    await expect(page.locator('#v3d-apart-strip')).toBeHidden();
    await page.locator('#v3d-apart-btn').click();
    await expect(page.locator('#v3d-apart-strip [data-part]').first()).toBeVisible();
  });

  test('in every setup, whatever is brought forward is in the frame with its names clear of each other', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/index.html');
    const out = await page.evaluate(async () => {
      const [{ SETUP_TYPES, scenarioKeyFor }, { resolveLayout }, { getDemoScenario }, { normalizeAi }, { state }, { buildScene }] = await Promise.all([
        import('/js/wizard-data.js'), import('/js/layout.js'), import('/js/demo-scenarios.js'), import('/js/plan.js'), import('/js/state.js'), import('/js/three/scene.js')]);
      state.dims = null;
      const bad = []; let setups = 0, seen = 0;
      for (const [space, list] of Object.entries(SETUP_TYPES)) for (const setup of list) {
        const ai = normalizeAi(getDemoScenario(scenarioKeyFor(space, setup.id), null, { kids: { present: 'no' }, pets: { present: 'no' }, mobility: [] }, null, setup.id));
        const canvas = document.createElement('canvas');
        canvas.style.cssText = 'position:fixed;left:0;top:0;width:352px;height:560px';
        document.body.appendChild(canvas);
        const view = buildScene({ geometry: ai.geometry, map: ai.map, placements: [], canvas, layout: resolveLayout({ ai, setup: setup.id, scenarioKey: space, map: ai.map }),
          environment: false, organizerPlan: { space, styles: [], prefs: [], productNeeds: ai.productNeeds, existingText: '' } });
        view.renderer.render = () => {};
        setups += 1;
        const inset = { left: 12, right: 12, top: 62, bottom: 12 };
        view.apart.enter(inset);
        for (const id of [null, ...view.apart.parts().map((p) => p.id)]) {
          view.apart.focus(id, inset);
          view.apart.fly(); view.controls.update(); view.apart.begin(); view.camera.updateMatrixWorld();
          const px = (v3) => { const q = v3.clone().project(view.camera); return [(q.x + 1) / 2 * 352, (1 - q.y) / 2 * 560]; };
          const { poses, labels } = view.apart.drawn();
          const part = id && view.apart.parts().find((p) => p.id === id);
          const mine = part && new Set([part.item, ...part.item.userData.displayCopies]);
          const where = `${space}/${setup.id} ${part ? part.item.userData.name : 'overview'}`;
          for (const p of poses) {
            if (mine && !mine.has(p.o)) continue;
            seen += 1;
            for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) {
              const c = p.p.clone(); c.x += sx * p.s.x; c.y += sy * p.s.y;
              const [x, y] = px(c);
              if (x < -2 || x > 354 || y < 40 || y > 562) bad.push(`${where}: ${p.o.name || 'item'} at ${Math.round(x)},${Math.round(y)}`);
            }
          }
          const boxes = labels.map((s) => { const [x, y] = px(s.position); const h = 24, w = h * s.scale.x / s.scale.y; return { l: x - w * s.center.x, r: x + w * (1 - s.center.x), t: y - h * (1 - s.center.y), b: y + h * s.center.y }; });
          boxes.forEach((a, i) => {
            if (a.l < -3 || a.r > 355) bad.push(`${where}: a name runs off the side (${Math.round(a.l)} to ${Math.round(a.r)})`);
            boxes.slice(i + 1).forEach((b) => { if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 6 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 5) bad.push(`${where}: two names overlap`); });
          });
          view.apart.end();
        }
        view.dispose(); canvas.remove();
      }
      return { bad, setups, seen };
    });
    expect(out.setups).toBe(37);
    expect(out.seen).toBeGreaterThan(500);
    expect(out.bad).toEqual([]);
  });
});

test('the pieces come apart over several frames and the real places never change', async ({ page }) => {
  await openViewer(page);
  const out = await page.evaluate(async () => {
    const v = window.__v3dView, item = v.items.find((i) => i.userData.name === 'Bulk overflow');
    const home = item.position.toArray(), seen = [], render = v.renderer.render;
    v.renderer.render = (s, c) => { seen.push(item.position.toArray().map((x) => x.toFixed(1)).join()); render.call(v.renderer, s, c); };
    document.getElementById('v3d-apart-btn').click();
    // By steps drawn, not by the clock: a busy machine draws few frames a second.
    const steps = () => new Set(seen).size;
    for (const end = performance.now() + 10_000; steps() < 5 && performance.now() < end;) await new Promise((r) => setTimeout(r, 50));
    return { home, now: item.position.toArray(), steps: steps() };
  });
  expect(out.steps, 'it jumped apart').toBeGreaterThan(3);
  expect(out.now).toEqual(out.home);
});

test('a drawing squeezed to nothing for a moment does not throw the pieces away', async ({ page }) => {
  await openViewer(page);
  await page.locator('#v3d-apart-btn').click();
  const [before, squeezed] = await page.evaluate(() => {
    const v = window.__v3dView, c = v.renderer.domElement;
    const far = () => Math.round(Math.max(...v.apart.drawn().poses.map(({ p }) => p.length())));
    const was = far();
    c.style.width = '1px'; v.setSize();
    const now = far();
    c.style.width = ''; v.setSize();
    return [was, now];
  });
  expect(before).toBeGreaterThan(1);
  expect(squeezed).toBe(before);
});

test('a mixed box lights up whole when it is chosen, not just one packet of it', async ({ page }) => {
  await openViewer(page);
  await page.locator('#v3d-canvas').scrollIntoViewIfNeeded();
  const at = await page.evaluate(() => {
    const v = window.__v3dView, r = v.renderer.domElement.getBoundingClientRect();
    const p = v.items.find((i) => i.userData.name === 'Daily snacks').position.clone().project(v.camera);
    return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height];
  });
  await page.mouse.click(...at);
  const lit = await page.evaluate(() => {
    const m = window.__v3dView.items.find((i) => i.userData.name === 'Daily snacks');
    return [m, ...m.userData.displayCopies.filter((c) => c.visible)].map((o) => o.material.emissive.getHex() > 0);
  });
  expect(lit.length).toBeGreaterThan(2);
  expect(lit).toEqual(lit.map(() => true));
});

test.describe('on a phone', () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['iPhone 13'];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, contextOptions: { reducedMotion: 'reduce' } });

  test('the card is under the drawing, not over it, and every control is a finger wide', async ({ page }) => {
    await openViewer(page);
    await page.locator('#v3d-apart-btn').tap();
    await chip(page, 'Daily snacks').tap();
    const canvas = await page.locator('#v3d-canvas').boundingBox(), box = await card(page).boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(canvas.y + canvas.height);
    for (const b of await page.locator('#v3d-apart-strip button:visible, #v3d-apart-card button:visible').all()) {
      expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'the page scrolls sideways').toBeLessThanOrEqual(0);
  });
});

test('someone looking at a shared plan can take it apart too', async ({ page }) => {
  await openViewer(page);
  await page.evaluate(async () => { (await import('/js/state.js')).state.shareView = { shared: true }; });
  await page.locator('#v3d-apart-btn').click();
  await chip(page, 'Daily snacks').click();
  await expect(card(page)).toContainText('Crackers');
  await expect(page.locator('#v3d-move')).toBeHidden();
});
