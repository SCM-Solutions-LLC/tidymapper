import { test, expect, devices } from './fixtures.mjs';
import { openViewer, driveWizardToReview } from './helpers.mjs';

/* What went wrong when the whole site was walked on Saawan's iPhone (12-24),
   the parts that only a browser can show. The plan's own advice is held by
   tests/ticked-picks.test.mjs. */
const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['iPhone 13'];
test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, contextOptions: { reducedMotion: 'no-preference' } });

test('no field is small enough for an iPhone to zoom into', async ({ page }) => {
  for (const url of ['/index.html', '/products.html']) {
    await page.goto(url);
    const small = await page.evaluate(() => [...document.querySelectorAll('input,select,textarea')]
      .filter((e) => !['checkbox', 'radio', 'file', 'range', 'hidden'].includes(e.type))
      .filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id || e.className));
    expect(small, url).toEqual([]);
  }
});

test('a real plan after the sample starts with somebody at home', async ({ page }) => {
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'View a sample plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
  await page.evaluate(() => window.go('space'));
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  for (let i = 0; i < 4; i += 1) await page.locator('#flow-next').click();
  await expect(page.locator('#screen-household')).toHaveClass(/active/);
  await expect(page.locator('#screen-household')).toContainText(/Adults\s*[^0-9]*2/);
});

for (const [answer, screen] of [['accept', 'capture'], ['dismiss', 'results']]) {
  test(`a guide's button asks before it replaces an older plan: ${answer}`, async ({ page }) => {
    await driveWizardToReview(page);
    await page.locator('#flow-next').click();
    await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 25_000 });
    // The draft is written a moment after the plan appears.
    await expect.poll(() => page.evaluate(() => Object.values(localStorage).some((v) => v.includes('"planReady":true') || v.includes('"map"')))).toBe(true);
    let asked = '';
    page.on('dialog', (d) => { asked = d.message(); d[answer](); });
    await page.goto('/index.html?plan=closet&ref=guide-closet');
    await expect(page.locator(`#screen-${screen}`)).toHaveClass(/active/, { timeout: 25_000 });
    expect(asked).toContain('Start your closet plan instead?');
    expect(page.url()).not.toContain('plan=closet');
  });
}

test('a clip that loads but may not play leaves the drawing on show', async ({ page }) => {
  await page.addInitScript(() => {
    // An iPhone saving power: the clip arrives, and play() is refused.
    HTMLMediaElement.prototype.play = function () { return Promise.reject(new DOMException('no', 'NotAllowedError')); };
    Object.defineProperty(HTMLMediaElement.prototype, 'autoplay', { set() {}, get() { return false; } });
  });
  await page.goto('/index.html');
  const seen = await page.evaluate(async () => {
    const { hydrateStepMedia } = await import('/js/stepMedia.js');
    const man = await (await fetch('/data/step-media.json')).json();
    const key = Object.keys(man.clips).find((k) => man.clips[k].status === 'ready');
    const box = document.createElement('div');
    box.innerHTML = `<div class="step-art" data-step-media="${key}" style="position:fixed;left:0;top:0;width:120px;height:120px;z-index:99"><svg></svg></div>`;
    document.body.appendChild(box);
    await hydrateStepMedia(box);
    const slot = box.firstElementChild;
    const until = performance.now() + 8000;
    while (!slot.querySelector('video') && performance.now() < until) await new Promise((r) => setTimeout(r, 50));
    const v = slot.querySelector('video');
    v.preload = 'auto'; v.load();
    while (v.readyState < 3 && performance.now() < until) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 200));
    return { loaded: v.readyState >= 3, hasClip: slot.classList.contains('has-clip'), shown: getComputedStyle(v).opacity };
  });
  expect(seen).toEqual({ loaded: true, hasClip: false, shown: '0' });
});

/* The corners of the space on the drawing, in px, against the free part. */
const outside = (view, W, H, D, free) => {
  view.camera.updateMatrixWorld();
  const { clientWidth: w, clientHeight: h } = view.renderer.domElement, far = [];
  for (const x of [-W / 2, W / 2]) for (const y of [0, H]) for (const z of [-D / 2, D / 2]) {
    const q = view.camera.position.clone().set(x, y, z).project(view.camera);
    const px = (q.x + 1) / 2 * w, py = (1 - q.y) / 2 * h;
    if (px < -1 || px > w - free.right + 1 || py < free.top - 1 || py > h + 1) far.push([Math.round(px), Math.round(py)]);
  }
  return far;
};

test('every setup opens whole on a phone, clear of the buttons', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/index.html');
  const out = await page.evaluate(async (outsideSrc) => {
    const outsideOf = new Function(`return ${outsideSrc}`)();
    const [{ SETUP_TYPES, scenarioKeyFor }, { resolveLayout }, { getDemoScenario }, { normalizeAi }, { state }, { buildScene }] = await Promise.all([
      import('/js/wizard-data.js'), import('/js/layout.js'), import('/js/demo-scenarios.js'), import('/js/plan.js'), import('/js/state.js'), import('/js/three/scene.js')]);
    state.dims = null;
    const bad = [], free = { top: 88, right: 52 }; let setups = 0;
    for (const [space, list] of Object.entries(SETUP_TYPES)) for (const setup of list) {
      const ai = normalizeAi(getDemoScenario(scenarioKeyFor(space, setup.id), null, { kids: { present: 'no' }, pets: { present: 'no' }, mobility: [] }, null, setup.id));
      const canvas = document.createElement('canvas');
      canvas.style.cssText = 'position:fixed;left:0;top:0;width:360px;height:460px';
      document.body.appendChild(canvas);
      const layout = resolveLayout({ ai, setup: setup.id, scenarioKey: space, map: ai.map });
      const view = buildScene({ geometry: ai.geometry, map: ai.map, placements: [], canvas, layout, insets: () => free,
        environment: false, organizerPlan: { space, styles: [], prefs: [], productNeeds: ai.productNeeds, existingText: '' } });
      view.renderer.render = () => {};
      const { width: W, height, depth: D } = ai.geometry;
      const H = layout.type === 'under-sink' ? Math.max(28, Math.min(42, height)) : height;
      setups += 1;
      const opening = outsideOf(view, W, H, D, free);
      if (opening.length) bad.push(`${setup.id} opens at ${JSON.stringify(opening)}`);
      view.dispose(); canvas.remove();
    }
    return { bad, setups };
  }, outside.toString());
  expect(out.setups).toBe(37);
  expect(out.bad).toEqual([]);
});

test('Front turns the space to face you', async ({ page }) => {
  await openViewer(page);
  const guide = page.locator('#v3d-guide-ok');
  if (await guide.isVisible()) await guide.tap();
  const side = () => page.evaluate(() => {
    const v = window.__v3dView, d = v.camera.position.clone().sub(v.controls.target);
    return Math.abs(Math.atan2(d.x, d.z));
  });
  expect(await side()).toBeGreaterThan(0.2);
  await page.getByRole('button', { name: /front/i }).tap();
  await expect.poll(side).toBeLessThan(0.02);
});

test('the action panel in 3D does not cover the thing just tapped, high or low', async ({ page }) => {
  await openViewer(page);
  const guide = page.locator('#v3d-guide-ok');
  if (await guide.isVisible()) await guide.tap();
  await page.locator('#v3d-canvas').scrollIntoViewIfNeeded();
  for (const name of ['Bulk overflow', 'Spices', 'Canned goods', 'Paper goods']) {
    const at = await page.evaluate((n) => {
      const v = window.__v3dView, r = v.renderer.domElement.getBoundingClientRect();
      const p = v.items.find((i) => i.userData.name === n).position.clone().project(v.camera);
      return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
    }, name);
    await page.touchscreen.tap(at.x, at.y);
    const bar = page.locator('#v3d-move');
    await expect(bar).toBeVisible();
    await expect(bar).toContainText(name);
    const b = await bar.boundingBox();
    expect(at.y < b.y || at.y > b.y + b.height, `${name} at ${at.y}, bar ${b.y} to ${b.y + b.height}`).toBe(true);
    await bar.locator('[data-move="done"]').tap();
  }
});
