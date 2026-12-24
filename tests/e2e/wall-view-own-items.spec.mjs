import { test, expect } from 'playwright/test';
import { validatePlan } from '../../supabase/functions/_shared/planSchema.js';
import { PLAN_1218, SCAN_1218 } from '../fixtures/fridge-1216.mjs';
import { ifAsked } from './helpers.mjs';

/* Adding a thing by name in the wall view (js/itemLibrary.js, js/wallView.js
   `own`, js/screens/viewer3d.js). Saawan, 12-18: things come from the photo
   scan, "a ready-made library", or the user "typing their own". A name is
   picked or typed, then a shelf is tapped; the thing is moved, binned,
   saved and removed like any other. */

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

/* A tap just over the edge of the top shelf, which has room. */
async function tapShelf(page, key = '0') {
  const tag = await page.locator(`.wv-zone[data-shelf-index="${key}"]`).boundingBox();
  const wall = await page.locator('#v3d-wall .wv-stage').boundingBox();
  await page.mouse.click(wall.x + wall.width / 2, tag.y - 12);
}

test('a thing picked from the list goes on the shelf that is tapped, drawn as what it is', async ({ page }) => {
  await openFridge(page);
  const before = await page.locator('.wv-item').count();
  await page.locator('#v3d-own-btn').click();
  await expect(page.locator('#v3d-own')).toBeVisible();
  // The fridge's own list, not the pantry's.
  await expect(page.locator('#v3d-own-list [data-own-name="Milk"]')).toBeVisible();
  await expect(page.locator('#v3d-own-list [data-own-name="Cereal"]')).toHaveCount(0);
  await page.locator('#v3d-own-list [data-own-name="Milk"]').click();
  await expect(page.locator('#v3d-own')).toBeHidden();
  await expect(page.locator('#v3d-place')).toContainText('Milk');
  await tapShelf(page);
  await expect(page.locator('.wv-item')).toHaveCount(before + 1);
  const milk = await page.evaluate(() => { const i = window.__v3dView.items.find((q) => q.own); return { name: i.name, kind: i.kind, sk: i.sk, id: i.id }; });
  expect(milk).toMatchObject({ name: 'Milk', kind: 'bottle', sk: '0', id: 'own~1' });
  await expect(page.locator('#v3d-save')).toBeEnabled();
});

test('a typed name is added, goes into a bin, survives the 3D view and a save, and can be removed', async ({ page }) => {
  await openFridge(page);
  await page.locator('#v3d-own-btn').click();
  await page.locator('#v3d-own-name').fill('  Kids   yogurt tubes ');
  await page.locator('#v3d-own-form button[type="submit"]').click();
  await tapShelf(page);
  const id = await page.evaluate(() => window.__v3dView.items.find((q) => q.own).id);
  await expect(page.locator(`.wv-item[data-item-id="${id}"]`)).toHaveAttribute('aria-label', /^Kids yogurt tubes,/);
  // Into a bin on the same shelf.
  const put = await page.evaluate((q) => { const v = window.__v3dView; const b = v.bin.add(v.surfaces.find((s) => s.key === '0')); return v.bin.put(q, b.id); }, id);
  expect(put).toBe(true);
  // Through the 3D view and back: still there, still in its bin.
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-canvas[data-layout]').waitFor({ state: 'attached', timeout: 30_000 });
  await page.locator('#v3d-mode-btn').click();
  await page.locator('#v3d-wall[data-layout="fridge"]').waitFor({ state: 'attached', timeout: 20_000 });
  expect(await page.evaluate((q) => window.__v3dView.items.find((i) => i.id === q)?.sk, id)).toBe('in:bin~1');
  await page.evaluate(() => window.__v3dView._select(window.__v3dView.items.find((i) => i.container)));
  await page.locator('#v3d-save').click();
  await expect(page.locator('#toast')).toContainText('Arrangement saved');
  const saved = await page.evaluate(async () => (await import('/js/state.js')).state.arrangement);
  expect(saved.extras).toEqual([{ id, name: 'Kids yogurt tubes', size: 'm' }]);
  expect(saved.placements.find((p) => p.itemId === id).spot).toBe('in:bin~1');
  // Out of the bin, then removed from its move bar.
  await page.locator('#v3d-bin-in .v3d-bin-chip').click();
  await page.locator(`.wv-item[data-item-id="${id}"]`).click();
  await expect(page.locator('#v3d-move [data-move="remove"]')).toBeVisible();
  await page.locator('#v3d-move [data-move="remove"]').click();
  await expect(page.locator(`.wv-item[data-item-id="${id}"]`)).toHaveCount(0);
  expect(await page.evaluate(() => window.__v3dView.extras())).toEqual([]);
});

/* Until 12-24 only an added thing could be taken off; then Saawan asked to
   "add or remove something from the list or rename something". */
test('a thing from the plan is renamed, and removed alone, with a way back', async ({ page }) => {
  await openFridge(page);
  const ids = () => page.evaluate(() => window.__v3dView.items.map((i) => i.itemId || i.id).sort());
  const before = await ids();
  const id = await page.evaluate(() => { const v = window.__v3dView, i = v.items.find((q) => !q.own && !q.container); v._select(i); return i.itemId || i.id; });
  await page.locator('#v3d-move [data-move="rename"]').click();
  await page.locator('#v3d-rename-name').fill('Oat drink');
  await page.keyboard.press('Enter');
  await expect(page.locator('#v3d-move-name')).toContainText('Oat drink');
  await page.locator('#v3d-move [data-move="remove"]').click();
  expect(await ids()).toEqual(before.filter((q) => q !== id));
  await page.locator('#v3d-undo-btn').click();
  expect(await ids()).toEqual(before);
});

/* Saawan, 12-18: rough sizes by type. Every added thing was drawn as the same
   medium box: a can as wide as a drill, a drill as wide as a tote. */
async function addNamed(page, name) {
  await page.locator('#v3d-own-btn').click();
  await page.locator('#v3d-own-name').fill(name);
  await page.locator('#v3d-own-form button[type="submit"]').click();
  await tapShelf(page);
  await ifAsked(page);
  return page.evaluate((n) => { const i = window.__v3dView.items.filter((q) => q.own && q.name === n).pop(); return { id: i.id, w: i.nat, h: i.hIn }; }, name);
}

test('added things are drawn at about the size of what they are, and a tap makes one smaller or bigger', async ({ page }) => {
  await openFridge(page);
  const yogurt = await addNamed(page, 'Yogurt');
  const milk = await addNamed(page, 'Milk');
  const eggs = await addNamed(page, 'Eggs');
  expect(yogurt.w).toBeLessThan(milk.w);
  expect(milk.w).toBeLessThan(eggs.w);
  expect(yogurt.h).toBeLessThan(milk.h);
  // On the drawing too, not just in the numbers.
  const drawnW = (id) => page.locator(`.wv-item[data-item-id="${id}"]`).evaluate((el) => el.getBoundingClientRect().width);
  expect(await drawnW(yogurt.id)).toBeLessThan(await drawnW(eggs.id));

  // The size button is on an added thing's bar, and steps medium, large, small.
  await page.locator(`.wv-item[data-item-id="${milk.id}"]`).click();
  const size = page.locator('#v3d-move [data-move="size"]');
  await expect(size).toHaveText('Size M');
  const before = await drawnW(milk.id);
  await size.click();
  await expect(size).toHaveText('Size L');
  expect(await drawnW(milk.id)).toBeGreaterThan(before);
  await size.click();
  await expect(size).toHaveText('Size S');
  expect(await drawnW(milk.id)).toBeLessThan(before);
  await page.locator('#v3d-save').click();
  await expect(page.locator('#toast')).toContainText('Arrangement saved');
  const saved = await page.evaluate(async () => (await import('/js/state.js')).state.arrangement.extras);
  expect(saved.find((e) => e.id === milk.id).size).toBe('s');

  // A thing from the plan has no size button: its size is the plan's.
  await page.evaluate(() => { const v = window.__v3dView; v._select(v.items.find((i) => !i.own && !i.container)); });
  await expect(size).toBeHidden();
});

test('a thing bigger than a bin stays out of it, and one made too big comes out', async ({ page }) => {
  await openFridge(page);
  const big = await addNamed(page, 'Party platter tote');
  const small = await addNamed(page, 'Jam');
  const r = await page.evaluate(({ big, small }) => {
    const v = window.__v3dView; const b = v.bin.add(v.surfaces.find((s) => s.key === '0'));
    return { big: v.bin.put(big, b.id), small: v.bin.put(small, b.id), bin: b.id };
  }, { big: big.id, small: small.id });
  expect(r).toMatchObject({ big: false, small: true });
  // Jam made large still fits.
  const skOf = (id) => page.evaluate((q) => window.__v3dView.items.find((i) => i.id === q).sk, id);
  await page.evaluate((id) => window.__v3dView.own.resize(id, 'l'), small.id);
  expect(await skOf(small.id)).toBe(`in:${r.bin}`);
  // A bag of chips fits at medium; made large it is wider than the bin and comes out onto its shelf.
  const chips = await addNamed(page, 'Chips');
  expect(await page.evaluate(({ id, bin }) => window.__v3dView.bin.put(id, bin), { id: chips.id, bin: r.bin })).toBe(true);
  await page.evaluate((id) => window.__v3dView.own.resize(id, 'l'), chips.id);
  expect(await skOf(chips.id)).toBe('0');
  // Shrunk to small, the tote is still far wider than a bin.
  await page.evaluate((id) => window.__v3dView.own.resize(id, 's'), big.id);
  expect(await page.evaluate(({ id, bin }) => window.__v3dView.bin.put(id, bin), { id: big.id, bin: r.bin })).toBe(false);
});

test('on a phone, an added thing\'s bar fits: Remove and Size on one row, the arrows and close on the next', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFridge(page);
  const milk = await addNamed(page, 'Milk');
  await page.evaluate((id) => { const v = window.__v3dView; v._select(v.items.find((i) => i.id === id)); }, milk.id);
  const bar = await page.locator('#v3d-move').boundingBox();
  for (const sel of ['[data-move="remove"]', '[data-move="size"]', '[data-move="right"]', '[data-move="done"]']) {
    const b = await page.locator(`#v3d-move ${sel}`).boundingBox();
    expect(b.x, sel).toBeGreaterThanOrEqual(bar.x);
    expect(b.x + b.width, sel).toBeLessThanOrEqual(bar.x + bar.width + 0.5);
  }
  const size = await page.locator('#v3d-move [data-move="size"]').boundingBox();
  const right = await page.locator('#v3d-move [data-move="right"]').boundingBox();
  expect(right.y).toBeGreaterThan(size.y + size.height - 1);
});

/* Heavy things and glass stay at eye level or lower (js/keepLow.js): a tap
   above the eye row puts canned soup on the eye row instead, and says so; a
   light thing goes where it is tapped; dragging a heavy one up warns. */
test('a heavy thing tapped onto a high shelf goes on the eye-level one, and dragging it up warns', async ({ page }) => {
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'View a sample plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
  await page.locator('#res-actions .btn-primary').first().click();
  await page.locator('#v3d-wall[data-layout]').waitFor({ state: 'attached', timeout: 20_000 });
  await page.locator('#v3d-wall').scrollIntoViewIfNeeded();
  const { top, eye } = await page.evaluate(() => {
    const rows = window.__v3dView.surfaces.filter((s) => s.kind === 'shelf' && s.row).map((s) => s.row);
    const e = rows.find((r) => r.eye);
    return { top: rows.filter((r) => r.shelfIndex < e.shelfIndex)[0].shelfIndex, eye: e.shelfIndex };
  });
  const add = async (name) => {
    await page.locator('#v3d-own-btn').click();
    await page.locator('#v3d-own-name').fill(name);
    await page.locator('#v3d-own-form button[type="submit"]').click();
    const at = await page.evaluate((k) => window.__v3dView.pointOn(k, 0.5, 0.5), String(top));
    await page.mouse.click(at.x, at.y);
    await ifAsked(page);
    return page.evaluate((n) => window.__v3dView.items.find((q) => q.own && q.name === n), name);
  };
  const soup = await add('Canned soup');
  expect(soup.shelfIndex).toBe(eye);
  await expect(page.locator('#toast')).toContainText('safer at eye level or lower, so “Canned soup” went on the eye-level shelf');
  const cereal = await add('Cereal');
  expect(cereal.shelfIndex).toBe(top);
  // Moved up by hand, it goes, with a heads-up.
  await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.textContent = ''; });
  await page.locator(`.wv-item[data-item-id="${soup.id}"]`).click();
  await page.locator('#v3d-move [data-move="up"]').click();
  await ifAsked(page);
  await expect(page.locator('#toast')).toContainText('“Canned soup” is above eye level');
});
