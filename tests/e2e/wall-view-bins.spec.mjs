import { test, expect, devices } from 'playwright/test';
import { validatePlan } from '../../supabase/functions/_shared/planSchema.js';
import { PLAN_1218, SCAN_1218 } from '../fixtures/fridge-1216.mjs';
import { allInFront, ifAsked, putAnyway } from './helpers.mjs';

/* Bins in the wall view (js/wallView.js, js/screens/viewer3d.js). Saawan,
   12-18: "have the ability for them to be able to enter objects into a
   container and then label the container to some capacity and be able to
   show that". A bin is added to a shelf, things are dragged onto it or
   tapped in and out, it is named by its owner or from what is in it, and it
   carries what it holds when it is moved. Run on the plan from Saawan's own
   French door, whose shelves hold single bottles and cans. */

async function openFridge(page) {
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
  await page.locator('#v3d-wall').scrollIntoViewIfNeeded();
}

/* The shelf with the most loose things on it, and those things. */
const busiest = (page) => page.evaluate(() => {
  const v = window.__v3dView;
  const loose = (key) => v.items.filter((i) => i.sk === key && !i.container && !i.organizer);
  const sf = v.surfaces.filter((s) => s.kind === 'shelf').sort((a, b) => loose(b.key).length - loose(a.key).length)[0];
  return { key: sf.key, ids: loose(sf.key).map((i) => i.id) };
});

async function addBin(page, key) {
  await page.locator('#v3d-bin-btn').click();
  const tag = await page.locator(`.wv-zone[data-shelf-index="${key}"]`).boundingBox();
  // Just over the shelf's edge, at its right end, clear of what stands on it.
  const wall = await page.locator('#v3d-wall .wv-stage').boundingBox();
  await page.mouse.click(wall.x + wall.width / 2, tag.y - 12);
  await expect(page.locator('.wv-item.wv-box')).toHaveCount(1);
  await ifAsked(page);
}

async function dragOnto(page, id, target, at = null, yes = true) {
  const from = await page.locator(`.wv-item[data-item-id="${id}"]`).boundingBox();
  const to = await target.boundingBox();
  const a = [from.x + from.width / 2, from.y + from.height / 2], b = at ? [to.x + at[0], to.y + at[1]] : [to.x + to.width / 2, to.y + to.height / 2];
  await page.mouse.move(...a);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(a[0] + (b[0] - a[0]) * i / 10, a[1] + (b[1] - a[1]) * i / 10);
  await page.mouse.up();
  await page.waitForTimeout(550);
  if (yes) await ifAsked(page);
}

test('a bin is added to a shelf, and a thing dragged onto it goes inside and is drawn inside', async ({ page }) => {
  await openFridge(page);
  const { key, ids } = await busiest(page);
  expect(ids.length).toBeGreaterThan(2);
  await addBin(page, key);
  const bin = page.locator('.wv-item.wv-box');
  // With the bin on it the shelf is full and its things overlap: carry one
  // whose middle is its own to press on.
  const id = await page.evaluate((list) => list.find((q) => {
    const el = document.querySelector(`.wv-item[data-item-id="${q}"]`), r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return hit && hit.closest('.wv-item') === el;
  }), ids);
  expect(id, 'nothing on the shelf can be pressed').toBeTruthy();
  await dragOnto(page, id, bin);
  const state = await page.evaluate((id) => {
    const v = window.__v3dView;
    const b = v.items.find((i) => i.container), it = v.items.find((i) => i.id === id);
    const rb = b.el.getBoundingClientRect(), ri = it.el.getBoundingClientRect();
    return { sk: it.sk, bin: b.id, within: ri.x >= rb.x - 1 && ri.right <= rb.right + 1 && ri.bottom <= rb.bottom + 1,
      spot: v.placements().find((p) => p.itemId === id).spot, saved: v.containers() };
  }, id);
  expect(state.sk).toBe(`in:${state.bin}`);
  expect(state.within, 'the thing is not drawn inside the bin').toBe(true);
  await expect(page.locator('.wv-item.wv-inside')).toHaveCount(1);
  expect(state.spot).toBe(`in:${state.bin}`);
  expect(state.saved).toHaveLength(1);
  await expect(bin).toHaveAttribute('aria-label', /a bin holding 1 thing/);
  // The panel for the bin lists it, and a tap takes it out again.
  await bin.click();
  await expect(page.locator('#v3d-bin')).toBeVisible();
  await expect(page.locator('#v3d-bin-in .v3d-bin-chip')).toHaveCount(1);
  await page.locator('#v3d-bin-in .v3d-bin-chip').click();
  await expect(page.locator('#v3d-bin-in .v3d-bin-chip')).toHaveCount(0);
  expect(await page.evaluate((q) => window.__v3dView.items.find((i) => i.id === q).sk, id)).toBe(key);
});

test('the first Enter on a shelf opens it after confirming a crowded bin', async ({ page }) => {
  await openFridge(page);
  const { key } = await busiest(page);
  await page.locator('#v3d-bin-btn').click();
  const point = await page.evaluate((k) => window.__v3dView.pointOn(k, 0.5, 0.5), key);
  await page.mouse.click(point.x, point.y);
  // Opening the dialog on pointerdown means the release misses the shelf.
  await putAnyway(page);
  await page.locator('#v3d-bin-name').fill('Lunch box things');
  await page.locator(`.wv-zone[data-key="${key}"]`).press('Enter');
  await expect(page.locator('.wv-top')).toBeVisible();
  await expect(page.locator('.wv-topi-bin')).toHaveCount(1);
});

test('a bin is named from what is in it until its owner names it', async ({ page }) => {
  await openFridge(page);
  const { key } = await busiest(page);
  await addBin(page, key);
  const bin = page.locator('.wv-item.wv-box');
  await expect(bin).toHaveAttribute('aria-label', /^Bin,/);
  // Tap two things in from the panel.
  await page.locator('#v3d-bin-near .v3d-bin-chip:not([disabled])').first().click();
  await page.locator('#v3d-bin-near .v3d-bin-chip:not([disabled])').first().click();
  await expect(page.locator('#v3d-bin-in .v3d-bin-chip')).toHaveCount(2);
  const offered = await page.evaluate(() => { const v = window.__v3dView; return v.bin.info(v.containers()[0].id).suggestions; });
  expect(offered.length).toBeGreaterThan(0);
  await expect(bin).toHaveAttribute('aria-label', new RegExp('^' + offered[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ','));
  await page.locator('#v3d-bin-name').fill('Lunch box things');
  await expect(bin).toHaveAttribute('aria-label', /^Lunch box things,/);
  await expect(bin.locator('text').first()).toContainText('Lunch');
  expect(await page.evaluate(() => window.__v3dView.containers()[0].label)).toBe('Lunch box things');
});

test('a bin carries what is in it to another shelf, and is still there after the 3D view and a save', async ({ page }) => {
  await openFridge(page);
  const { key, ids } = await busiest(page);
  await addBin(page, key);
  await page.evaluate(([a, b]) => { const v = window.__v3dView; const id = v.containers()[0].id; v.bin.put(a, id); v.bin.put(b, id); }, ids);
  const other = await page.evaluate((k) => window.__v3dView.surfaces.find((s) => s.kind === 'shelf' && s.key !== k).key, key);
  await dragOnto(page, await page.evaluate(() => window.__v3dView.containers()[0].id), page.locator(`.wv-zone[data-shelf-index="${other}"]`), [60, -30]);
  const moved = await page.evaluate((list) => {
    const v = window.__v3dView;
    return { bin: v.containers()[0].shelfIndex, held: list.map((id) => v.placements().find((p) => p.itemId === id)) };
  }, ids.slice(0, 2));
  expect(String(moved.bin)).toBe(other);
  for (const p of moved.held) { expect(String(p.shelfIndex)).toBe(other); expect(p.spot).toMatch(/^in:bin~/); }
  // Through the 3D view and back.
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-canvas[data-layout]').waitFor({ state: 'attached', timeout: 30_000 });
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-wall[data-layout="fridge"]').waitFor({ state: 'attached', timeout: 20_000 });
  await expect(page.locator('.wv-item.wv-box')).toHaveCount(1);
  await expect(page.locator('.wv-item.wv-inside')).toHaveCount(2);
  // Saved with the arrangement.
  await page.locator('#v3d-save').click();
  await expect(page.locator('#toast')).toContainText('Arrangement saved');
  const saved = await page.evaluate(async () => (await import('/js/state.js')).state.arrangement);
  expect(saved.containers).toHaveLength(1);
  expect(saved.placements.filter((p) => /^in:bin~/.test(p.spot || ''))).toHaveLength(2);
});

test('the 3D view draws the bin with its own things in it, moves it whole, and looks inside', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openFridge(page);
  const { key, ids } = await busiest(page);
  await addBin(page, key);
  const put = await page.evaluate(([a, b]) => {
    const v = window.__v3dView, id = v.containers()[0].id;
    v.bin.put(a, id); v.bin.put(b, id); v.bin.label(id, 'Lunch things');
    return { id, names: v.bin.info(id).inside.map((i) => i.name).sort(), all: v.placements().map((p) => p.itemId).sort() };
  }, ids);
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-canvas[data-layout]').waitFor({ state: 'attached', timeout: 30_000 });
  const drawn = await page.evaluate((id) => {
    const m = window.__v3dView.items.find((i) => i.userData.itemId === id);
    return m && { name: m.userData.name, box: m.userData.organizer.visible, things: [m, ...m.userData.displayCopies].filter((c) => c.visible).length };
  }, put.id);
  expect(drawn).toEqual({ name: 'Lunch things', box: true, things: 2 });
  await page.locator('#v3d-apart-btn').click();
  await page.locator('#v3d-apart-strip').getByRole('button', { name: 'Lunch things', exact: true }).click();
  const card = page.locator('#v3d-apart-card');
  await expect(card).toContainText('A bin you packed');
  for (const n of put.names) await expect(card).toContainText(n);
  await expect(card).not.toContainText('Typical things');
  await page.locator('#v3d-apart-btn').click();
  // Moved a shelf in 3D, it takes what it holds with it, and nothing is lost or doubled on the way back.
  await page.evaluate((id) => { const v = window.__v3dView, m = v.items.find((i) => i.userData.itemId === id); v.controls.enabled = false; v.renderer.domElement.scrollIntoView({ block: 'center' }); window.binAt = () => { const r = v.renderer.domElement.getBoundingClientRect(), p = m.userData.organizer.position.clone().project(v.camera); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; }; }, put.id);
  await page.mouse.click(...await page.evaluate(() => window.binAt()));
  await expect(page.locator('#v3d-move-name')).toContainText('Lunch things');
  const from = await page.evaluate(() => window.__v3dView.containers()[0].shelfIndex);
  await page.locator('#v3d-move [data-move="down"]').click();
  const to = await page.evaluate(() => window.__v3dView.containers()[0].shelfIndex);
  expect(to).not.toBe(from);
  await page.locator('#v3d-save').click();
  await expect(page.locator('#toast')).toContainText('Arrangement saved');
  const saved = await page.evaluate(async () => (await import('/js/state.js')).state.arrangement);
  expect(saved.containers.map((c) => c.shelfIndex)).toEqual([to]);
  expect(saved.placements.map((p) => p.itemId).sort(), 'saved from 3D, something was lost or written twice').toEqual(put.all);
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-wall[data-layout="fridge"]').waitFor({ state: 'attached', timeout: 20_000 });
  const back = await page.evaluate((id) => {
    const v = window.__v3dView, list = v.placements();
    return { shelf: v.containers()[0].shelfIndex, inside: v.bin.info(id).inside.map((i) => i.name).sort(), all: list.map((p) => p.itemId).sort(), on: list.filter((p) => p.spot === `in:${id}`).map((p) => p.shelfIndex) };
  }, put.id);
  expect(back).toEqual({ shelf: to, inside: put.names, all: put.all, on: [to, to] });
});

test('a full bin takes no more, and removing a bin leaves its things on the shelf', async ({ page }) => {
  await openFridge(page);
  const { key } = await busiest(page);
  await addBin(page, key);
  const out = await page.evaluate(() => {
    const v = window.__v3dView, id = v.containers()[0].id;
    const all = v.items.filter((i) => !i.container && !i.organizer);
    const took = all.map((i) => v.bin.put(i.id, id));
    const held = v.bin.info(id).inside.map((i) => i.id);
    v.bin.remove(id);
    return { all: all.length, in: took.filter(Boolean).length, bins: v.containers().length, boxes: v.host.querySelectorAll('.wv-box').length,
      left: held.every((h) => /^\d+$/.test(v.items.find((i) => i.id === h).sk)), spots: v.placements().filter((p) => /^in:/.test(p.spot || '')).length };
  });
  expect(out.in).toBeGreaterThan(1);
  expect(out.in, 'a bin took everything in the fridge').toBeLessThan(out.all);
  expect(out).toMatchObject({ bins: 0, boxes: 0, left: true, spots: 0 });
});

test.describe('by touch', () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['iPhone 13'];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });
  test('on a phone the bin panel sits under the drawing, not over it', async ({ page }) => {
    await openFridge(page);
    const { key } = await busiest(page);
    await page.evaluate((k) => { const v = window.__v3dView; v._select(v.bin.add(v.surfaces.find((s) => s.key === k))); }, key);
    await expect(page.locator('#v3d-bin')).toBeVisible();
    const wall = await page.locator('#v3d-wall').boundingBox(), panel = await page.locator('#v3d-bin').boundingBox();
    expect(panel.y).toBeGreaterThanOrEqual(wall.y + wall.height - 1);
  });
});

/* "If the user wants to override and add more than what should be allowed,
   then they should let it happen but ask them" (Saawan, 12-24). */
test('a full bin asks before one more goes in, and everything in it keeps its size', async ({ page }) => {
  await openFridge(page);
  const { key } = await busiest(page);
  await addBin(page, key);
  const ask = page.locator('#v3d-ask');
  const answer = async (id) => { await page.waitForTimeout(400); await page.locator(id).click(); await expect(ask).toBeHidden(); };
  const width = (id) => page.evaluate((q) => window.__v3dView.items.find((i) => i.id === q).wIn, id);
  const next = page.locator('#v3d-bin-near .v3d-bin-chip').first(), held = page.locator('#v3d-bin-in .v3d-bin-chip');
  // Things small enough for the bin, until there is no room left.
  const small = await page.evaluate((k) => {
    const v = window.__v3dView, sf = v.surfaces.find((s) => s.key === k);
    return Array.from({ length: 14 }, () => v.own.add({ name: 'Yogurt', size: 'm' }, sf).id);
  }, key);
  await page.locator('.wv-item.wv-box').focus();
  await page.evaluate(() => { const v = window.__v3dView; v._select(v.items.find((i) => i.container)); });
  const first = small[0], was = await width(first);
  let asked = null;
  for (const id of small) {
    const n = await held.count();
    await page.locator(`[data-bin-put="${id}"]`).click();
    if (await ask.isVisible()) { asked = { id, n }; break; }
    await expect(held).toHaveCount(n + 1);
  }
  expect(asked, 'the bin never filled').toBeTruthy();
  await expect(next).toBeVisible();
  await expect(ask).toContainText('This bin is full');
  await answer('#v3d-ask-no');
  await expect(held).toHaveCount(asked.n);
  await page.locator(`[data-bin-put="${asked.id}"]`).click();
  await answer('#v3d-ask-yes');
  await expect(held).toHaveCount(asked.n + 1);
  expect(await width(first)).toBe(was);
});

test('a thing dragged onto a full shelf asks, and put back it is where it was', async ({ page }) => {
  await openFridge(page);
  await allInFront(page);
  const pick = await page.evaluate(() => {
    const v = window.__v3dView, free = v.items.filter((i) => !i.container && !i.organizer && i.sk !== 'x');
    const from = JSON.stringify(v.placements());
    // The widest loose thing, and the fullest other shelf it is too much for.
    for (const it of free.sort((a, b) => b.nat - a.nat)) for (const s of v.surfaces.filter((q) => q.kind === 'shelf' && q.key !== it.sk)) {
      const used = v.items.filter((i) => i.sk === s.key).reduce((n, i) => n + i.nat, 0);
      if (used + it.nat > s.length + 1) return { id: it.id, key: s.key, from };
    }
    return null;
  });
  expect(pick, 'no shelf is full').toBeTruthy();
  await dragOnto(page, pick.id, page.locator(`.wv-zone[data-shelf-index="${pick.key}"]`), [60, -30], false);
  await expect(page.locator('#v3d-ask')).toBeVisible();
  await page.locator('#v3d-ask-no').click();
  await expect(page.locator('#v3d-ask')).toBeHidden();
  expect(await page.evaluate(() => JSON.stringify(window.__v3dView.placements()))).toBe(pick.from);
  // It glides back; taken hold of only once it is there.
  await page.locator(`.wv-item[data-item-id="${pick.id}"]`).evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
  await dragOnto(page, pick.id, page.locator(`.wv-zone[data-shelf-index="${pick.key}"]`), [60, -30], false);
  await putAnyway(page);
  expect(String(await page.evaluate((id) => window.__v3dView.placements().find((p) => p.itemId === id).shelfIndex, pick.id))).toBe(pick.key);
});
