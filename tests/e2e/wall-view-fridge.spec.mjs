import { test, expect, devices } from 'playwright/test';
import { validatePlan } from '../../supabase/functions/_shared/planSchema.js';
import { PLAN_1218, SCAN_1218, PLAN_1224, SCAN_1224, PLAN_RERUN4, SCAN_RERUN4, PLAN_RERUN5, SCAN_RERUN5 } from '../fixtures/fridge-1216.mjs';

/* The fridge in the wall view, and the item rules both wall views share
   (js/wallView.js). Saawan, 12-18, on the 3D view of a fridge: picking
   things up is hard, "Beer bottles" moves as one lump, things are spaced
   out when a shelf is being filled, and a box changes size with the shelf
   it is put on. So the fridge opens front-on, every unit is its own thing
   at one size, and things on a shelf touch. */

async function openFridge(page, setup = 'frenchdoor') {
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof window.openPlanView === 'function');
  await page.evaluate(async (id) => {
    const [{ scenarioKeyFor }, { getDemoScenario }, { normalizeAi }, { state }] = await Promise.all([
      import('/js/wizard-data.js'), import('/js/demo-scenarios.js'), import('/js/plan.js'), import('/js/state.js'),
    ]);
    state.space = 'fridge'; state.setup = id; state.dims = null;
    state.ai = normalizeAi(getDemoScenario(scenarioKeyFor('fridge', id), null, { kids: { present: 'no' }, pets: { present: 'no' }, mobility: [] }, null));
    await window.openPlanView();
  }, setup);
  await page.locator('#v3d-wall[data-layout="fridge"]').waitFor({ state: 'attached', timeout: 20_000 });
  await page.locator('#v3d-wall').scrollIntoViewIfNeeded();
}

/* Every thing on screen, with the surface it stands on and its box. */
const things = (page) => page.evaluate(() => window.__v3dView.items.map((i) => {
  const r = i.el.getBoundingClientRect();
  return { id: i.id, name: i.name, sk: i.sk, slot: i.slot, unitOf: i.unitOf || '', x: r.x, y: r.y, w: r.width, h: r.height };
}));

async function dragOnto(page, id, key) {
  const from = await page.locator(`.wv-item[data-item-id="${id}"]`).boundingBox();
  // The middle of the target surface, found from its zone tag's place on screen.
  const tag = await page.locator(`.wv-zone[data-shelf-index="${key}"]`).boundingBox();
  const tx = tag.x + 60, ty = tag.y - 30;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(from.x + from.width / 2 + (tx - from.x - from.width / 2) * i / 10, from.y + from.height / 2 + (ty - from.y - from.height / 2) * i / 10);
  }
  await page.mouse.up();
  await page.waitForTimeout(550);   // it settles with a small bounce; measure it at rest
}

for (const setup of ['frenchdoor', 'topfreezer', 'sidebyside', 'bottomfreezer']) {
  test(`a ${setup} fridge opens front-on, without three.js, with a tag for every zone`, async ({ page }) => {
    const three = [];
    page.on('request', (r) => { if (/three(\.module)?(\.min)?\.js|\/three\/scene\.js/.test(r.url())) three.push(r.url()); });
    await openFridge(page, setup);
    await expect(page.locator('#v3d-wall')).toBeVisible();
    await expect(page.locator('#v3d-canvas')).toBeHidden();
    const rows = await page.locator('#v3d-zone-list .v3d-zone-item').count();
    expect(rows).toBeGreaterThan(2);
    await expect(page.locator('.wv-zone')).toHaveCount(rows);
    // Every thing stands inside the drawing.
    const stage = await page.locator('.wv-stage').boundingBox();
    for (const t of await things(page)) {
      expect(t.x, `${t.name} is left of the drawing`).toBeGreaterThanOrEqual(stage.x - 1);
      expect(t.x + t.w, `${t.name} is right of the drawing`).toBeLessThanOrEqual(stage.x + stage.width + 1);
    }
    expect(three).toEqual([]);
  });
}

test('a line that names several is that many things, and one moves without the other', async ({ page }) => {
  await openFridge(page);
  const all = await things(page);
  const extra = all.find((t) => t.unitOf);
  expect(extra, 'no line of the sample fridge was drawn as separate units').toBeTruthy();
  const first = all.find((t) => t.id === extra.unitOf);
  expect(first.sk).toBe(extra.sk);
  // Two buttons, side by side, not one wide one.
  expect(Math.abs(first.x - extra.x)).toBeGreaterThan(first.w * 0.8);

  const other = await page.evaluate((from) => window.__v3dView.surfaces.find((s) => s.key !== from && s.kind === 'shelf').key, extra.sk);
  await dragOnto(page, extra.id, other);
  const after = await things(page);
  expect(after.find((t) => t.id === extra.id).sk, 'the dragged one did not move').toBe(other);
  expect(after.find((t) => t.id === first.id).sk, 'its twin moved with it').toBe(first.sk);
  // Saved as its own placement, beside the line's own.
  const saved = await page.evaluate(() => window.__v3dView.placements().map((p) => `${p.itemId}@${p.shelfIndex}`));
  expect(saved).toContain(`${extra.id}@${other}`);
  expect(saved).toContain(`${first.id}@${first.sk}`);
});

test('a thing keeps its size on whatever shelf it is put', async ({ page }) => {
  await openFridge(page);
  const all = await things(page);
  const mover = all.find((t) => !t.unitOf && all.filter((o) => o.sk === t.sk).length > 1);
  const shelves = await page.evaluate(() => window.__v3dView.surfaces.filter((s) => s.kind !== 'door').map((s) => s.key));
  for (const key of shelves.filter((k) => k !== mover.sk)) {
    await dragOnto(page, mover.id, key);
    const now = (await things(page)).find((t) => t.id === mover.id);
    if (now.sk !== key) continue;   // refused by a safety rule: not this test's business
    expect(Math.abs(now.w - mover.w), `${mover.name} changed width on surface ${key}`).toBeLessThan(1.5);
    expect(Math.abs(now.h - mover.h), `${mover.name} changed height on surface ${key}`).toBeLessThan(1.5);
  }
});

for (const device of [null, 'iPhone 13']) {
  test.describe(device ? `on ${device}` : 'with a mouse', () => {
    if (device) {
      const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices[device];
      test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });
    }
    test('things on a shelf stand side by side from its left edge, touching', async ({ page }) => {
      await openFridge(page);
      const all = await things(page);
      const scale = await page.evaluate(() => {
        const v = window.__v3dView, a = v.items[0];
        return a.el.getBoundingClientRect().width / a.wIn;   // px per inch
      });
      const bySurface = new Map();
      for (const t of all) bySurface.set(t.sk, [...(bySurface.get(t.sk) || []), t]);
      let pairs = 0;
      for (const [key, list] of bySurface) {
        list.sort((a, b) => a.x - b.x);
        for (let i = 1; i < list.length; i++) {
          const gap = list[i].x - (list[i - 1].x + list[i - 1].w);
          // 0.3in apart at most (a pixel of rounding each side); overlapping when full.
          expect(gap, `air between ${list[i - 1].name} and ${list[i].name} on surface ${key}`).toBeLessThanOrEqual(0.3 * scale + 2.5);
          pairs++;
        }
      }
      expect(pairs).toBeGreaterThan(2);
    });
  });
}

/* The sample fridges plan nothing on a door, so the doors are held by the
   plan from Saawan's own French door (tests/fixtures/fridge-1216.mjs): six
   door bins over two doors. */
test('door bins are drawn on an open door each side of a French door, with their things in them', async ({ page }) => {
  const served = validatePlan(structuredClone(PLAN_1218), { scan: SCAN_1218 });
  expect(served.ok, served.errors.join('; ')).toBe(true);
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof window.openPlanView === 'function');
  await page.evaluate(async (plan) => {
    const [{ normalizeAi }, { state }] = await Promise.all([import('/js/plan.js'), import('/js/state.js')]);
    state.space = 'fridge'; state.setup = 'frenchdoor'; state.dims = null;
    state.ai = normalizeAi(plan);
    await window.openPlanView();
  }, served.value);
  await page.locator('#v3d-wall[data-layout="fridge"]').waitFor({ state: 'attached', timeout: 20_000 });
  const doors = await page.evaluate(() => {
    const v = window.__v3dView;
    const box = v.surfaces.filter((s) => s.kind !== 'door');
    const lo = Math.min(...box.map((s) => s.x0)), hi = Math.max(...box.map((s) => s.x1));
    return v.surfaces.filter((s) => s.kind === 'door').map((s) => ({
      key: s.key, side: s.x1 < lo ? 'left' : s.x0 > hi ? 'right' : 'inside',
      held: v.items.filter((i) => i.sk === s.key).map((i) => {
        const r = i.el.getBoundingClientRect(), st = v.host.querySelector('.wv-stage').getBoundingClientRect();
        return { name: i.name, in: r.x >= st.x && r.right <= st.right };
      }),
    }));
  });
  expect(doors).toHaveLength(6);
  expect(doors.filter((d) => d.side === 'left').length).toBeGreaterThan(0);
  expect(doors.filter((d) => d.side === 'right').length).toBeGreaterThan(0);
  expect(doors.some((d) => d.side === 'inside'), 'a door bin was drawn inside the box').toBe(false);
  for (const d of doors) {
    expect(d.held.length, `door bin ${d.key} is empty`).toBeGreaterThan(0);
    for (const h of d.held) expect(h.in, `${h.name} is off the drawing`).toBe(true);
  }
  // Each bottle of "Beer bottles" is its own thing here too.
  const beers = await page.locator('.wv-item[data-item-id*="beer-bottles"]').count();
  expect(beers).toBe(2);
});

/* Saawan, 12-18, on the first fridge wall view: the things in the crisper
   and meat drawers stuck out over the drawer's front. They stood set back
   like things on a shelf, which lifts them on screen, and one crisper row
   was packed across the wall between two drawn drawers. */
test('what is in a drawer is drawn inside that drawer', async ({ page }) => {
  const served = validatePlan(structuredClone(PLAN_1218), { scan: SCAN_1218 });
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof window.openPlanView === 'function');
  await page.evaluate(async (plan) => {
    const [{ normalizeAi }, { state }] = await Promise.all([import('/js/plan.js'), import('/js/state.js')]);
    state.space = 'fridge'; state.setup = 'frenchdoor'; state.dims = null;
    state.ai = normalizeAi(plan);
    await window.openPlanView();
  }, served.value);
  await page.locator('#v3d-wall[data-layout="fridge"]').waitFor({ state: 'attached', timeout: 20_000 });
  await page.waitForTimeout(550);
  const held = await page.evaluate(() => {
    const v = window.__v3dView;
    const boxes = [...v.host.querySelectorAll('.wv-drawer')].map((d) => d.getBoundingClientRect());
    const drawerKeys = new Set(v.surfaces.filter((s) => s.kind === 'drawer').map((s) => s.key));
    return v.items.filter((i) => drawerKeys.has(i.sk)).map((i) => {
      // The whole of the thing, its top and side faces too.
      const r = i.el.getBoundingClientRect();
      const g = i.el.querySelector('svg') ? i.el.querySelector('svg').getBBox() : null;
      const top = g ? Math.min(r.y, r.y + g.y) : r.y;
      return { name: i.name, inside: boxes.some((b) => top >= b.y - 1.5 && r.bottom <= b.bottom + 1.5 && r.x >= b.x - 1.5 && r.right <= b.right + 1.5) };
    });
  });
  expect(held.length).toBeGreaterThan(3);
  for (const h of held) expect(h.inside, `${h.name} sticks out of its drawer`).toBe(true);
});

/* The 12-24 live run: the built-in bottle rack was one more glass shelf with
   three bottles standing on it. */
test('bottles lie on the bottle rack, end on, in the front view', async ({ page }) => {
  const served = validatePlan(structuredClone(PLAN_1224), { scan: SCAN_1224 });
  expect(served.ok, served.errors.join('; ')).toBe(true);
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof window.openPlanView === 'function');
  await page.evaluate(async (plan) => {
    const [{ normalizeAi }, { state }] = await Promise.all([import('/js/plan.js'), import('/js/state.js')]);
    state.space = 'fridge'; state.setup = 'frenchdoor'; state.dims = null;
    state.ai = normalizeAi(plan);
    await window.openPlanView();
  }, served.value);
  await page.locator('#v3d-wall[data-layout="fridge"]').waitFor({ state: 'attached', timeout: 20_000 });
  await page.waitForTimeout(550);
  await expect(page.locator('.wv-rack-wire')).toHaveCount(1);
  const seen = await page.evaluate(() => {
    const v = window.__v3dView;
    const lying = v.items.filter((i) => i.el.querySelector('.wv-end'));
    const wire = v.host.querySelector('.wv-rack-wire').getBoundingClientRect();
    return { names: [...new Set(lying.map((i) => i.name))],
      boxes: lying.map((i) => i.el.querySelector('.wv-end').getBoundingClientRect()).map((r) => ({ w: r.width, h: r.height, gap: wire.top - r.bottom })) };
  });
  expect(seen.names.join()).toMatch(/beer bottle/i);
  expect(seen.names).toHaveLength(1);
  for (const b of seen.boxes) {
    expect(Math.abs(b.w - b.h), 'a bottle seen from its end is round').toBeLessThan(1.5);
    expect(Math.abs(b.gap), 'it rests on the wire').toBeLessThan(8);
  }
});

/* Re-run 4 (12-23, live): eggs lay on the bottle rack's wires, a door bin
   stood empty, the leftovers tray was not drawn, the La Croix was a bottle
   and the potatoes were apples. */
test('the fourth live run draws its rack, bins, tray, cans and potatoes right', async ({ page }) => {
  const served = validatePlan(structuredClone(PLAN_RERUN4), { scan: SCAN_RERUN4 });
  expect(served.ok, served.errors.join('; ')).toBe(true);
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof window.openPlanView === 'function');
  await page.evaluate(async (plan) => {
    const [{ normalizeAi }, { state }] = await Promise.all([import('/js/plan.js'), import('/js/state.js')]);
    state.space = 'fridge'; state.setup = 'frenchdoor'; state.dims = null;
    state.ai = normalizeAi(plan);
    await window.openPlanView();
  }, served.value);
  await page.locator('#v3d-wall[data-layout="fridge"]').waitFor({ state: 'attached', timeout: 20_000 });
  await page.waitForTimeout(550);
  const seen = await page.evaluate(() => {
    const v = window.__v3dView;
    const has = (sel) => [...new Set(v.items.filter((i) => i.el.querySelector(sel)).map((i) => i.name))].sort();
    return {
      lying: has('.wv-end'), tray: has('.wv-tray'), potato: has('.wv-potato'),
      kinds: Object.fromEntries(v.items.map((i) => [i.name, i.kind])),
      empty: v.surfaces.filter((s) => s.kind === 'door' && !v.items.some((i) => i.sk === s.key)).map((s) => s.key),
      bins: v.surfaces.filter((s) => s.kind === 'door').length,
      names: [...new Set(v.items.map((i) => i.name))],
    };
  });
  expect(seen.lying).toEqual(['LaCroix sparkling water', 'Modelo Especial cans']);
  expect(seen.kinds['LaCroix sparkling water']).toBe('can');
  expect(seen.bins).toBe(6);
  expect(seen.empty, 'a door bin drawn empty').toEqual([]);
  expect(seen.tray).toEqual(['Takeout leftovers containers']);
  expect(seen.potato).toEqual(['Potatoes']);
  expect(seen.names).not.toContain('Dairy');
  expect(seen.names).not.toContain('Bread spread jar');
});

test('the fifth live run draws its butter and leaves no door bin empty', async ({ page }) => {
  const served = validatePlan(structuredClone(PLAN_RERUN5), { scan: SCAN_RERUN5 });
  expect(served.ok, served.errors.join('; ')).toBe(true);
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof window.openPlanView === 'function');
  await page.evaluate(async (plan) => {
    const [{ normalizeAi }, { state }] = await Promise.all([import('/js/plan.js'), import('/js/state.js')]);
    state.space = 'fridge'; state.setup = 'frenchdoor'; state.dims = null;
    state.ai = normalizeAi(plan);
    await window.openPlanView();
  }, served.value);
  await page.locator('#v3d-wall[data-layout="fridge"]').waitFor({ state: 'attached', timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => window.__v3dView.items.map((i) => i.name))).toContain('Butter');
  const doors = await page.evaluate(() => {
    const v = window.__v3dView;
    return v.surfaces.filter((s) => s.kind === 'door').map((s) => v.items.filter((i) => i.sk === s.key).length);
  });
  expect(doors).toHaveLength(6);
  expect(doors.every((n) => n > 0), 'a door bin drawn empty').toBe(true);
});

/* The sixth live run (12-24) planned no freezer though both frozen chips were
   ticked, and the page then drew the frozen food on the eye-level shelf. */
for (const setup of ['frenchdoor', 'topfreezer', 'bottomfreezer', 'sidebyside']) {
  test(`ticked frozen food is drawn in the freezer of a ${setup} fridge`, async ({ page }) => {
    const cats = ['Leftovers', 'Raw meat & fish', 'Frozen meals', 'Frozen vegetables & fruit'];
    const raw = structuredClone(PLAN_RERUN5);
    raw.map.pop();
    raw.steps.pop();
    raw.geometry = { ...raw.geometry, shelfCount: 11, shelfYFracs: raw.geometry.shelfYFracs.slice(0, 11) };
    raw.layout.sections[1].rows = [4, 5];
    const served = validatePlan(raw, { scan: SCAN_RERUN5, categories: cats, categoriesTouched: true, setup: { id: setup } });
    expect(served.ok, served.errors.join('; ')).toBe(true);
    await page.goto('/index.html');
    await page.waitForFunction(() => typeof window.openPlanView === 'function');
    await page.evaluate(async ({ plan, setup, cats }) => {
      const [{ normalizeAi }, { state }, { applyCategoryEdits }] = await Promise.all([import('/js/plan.js'), import('/js/state.js'), import('/js/personalize.js')]);
      state.space = 'fridge'; state.setup = setup; state.dims = null;
      state.ai = normalizeAi(plan);
      applyCategoryEdits(state.ai, cats, { archetype: 'fridge' });
      await window.openPlanView();
    }, { plan: served.value, setup, cats });
    await page.locator('#v3d-wall[data-layout="fridge"]').waitFor({ state: 'attached', timeout: 20_000 });
    const { frozen, others } = await page.evaluate(() => {
      const items = window.__v3dView.items;
      const on = (re) => [...new Set(items.filter((i) => re.test(i.name)).map((i) => i.sk))];
      return { frozen: on(/^Frozen/), others: on(/^(?!Frozen)/) };
    });
    expect(frozen).toHaveLength(1);
    expect(others).not.toContain(frozen[0]);
  });
}
