import { test, expect } from './fixtures.mjs';

/* Saawan, 12-24, on a fridge plan: "why is Mayonnaise/mustard jar a different
   look than eggs and bread?" It was flagged fragile and shaded, with the
   reason in a hover tooltip. And "we have to make it more visual rather than
   so text heavy": each card said its contents twice, as a title and as chips. */
async function openFridge(page) {
  await page.goto('/index.html');
  await page.evaluate(async () => {
    const [{ state }, { normalizeAi }, { buildResults }, { go }] = await Promise.all([
      import('/js/state.js'), import('/js/plan.js'), import('/js/screens/results.js'), import('/js/router.js'),
    ]);
    const row = (level, zone, surface, items, shelfIndex) => ({ level, zone, surface, items, shelfIndex, icon: 'alignCenter', why: 'Because.' });
    const it = (name, ...flags) => ({ name, size: 'm', flags });
    state.space = 'fridge'; state.setup = 'frenchdoor'; state.setupTouched = true;
    state.dims = { w_in: 36, h_in: 69, d_in: 20 };
    state.ai = normalizeAi({
      spaceType: 'Fridge', summary: 'x', categories: [],
      map: [
        row('Middle shelf', 'Eggs · Bread', 'shelf', [it('Eggs'), it('Mustard jar', 'fragile'), it('Drain cleaner', 'chemical')], 0),
        row('Left door: top bin', 'Creamer', 'door', [it('Coffee creamer')], 1),
        row('Right door: top bin', 'Beer', 'door', [it('Beer bottles', 'fragile')], 2),
      ],
      layout: { type: 'fridge', sections: [
        { id: 'main', label: 'Main shelves', rows: [0] },
        { id: 'left-door', label: 'Left door', rows: [1] }, { id: 'right-door', label: 'Right door', rows: [2] }] },
      geometry: { unit: 'in', width: 36, height: 69, depth: 20, shelfCount: 3, estimated: false },
      steps: [{ task: 'Move the beer bottles to the door', time: '5 min', why: 'x', rows: [2] }, { task: 'Wipe it down', time: '5 min', why: 'x', rows: [0] }],
    });
    state.planMeta = { model: 'claude', source: 'ai', analyzedAt: 1 };
    buildResults();
    go('results');
  });
  await expect(page.locator('#screen-results')).toHaveClass(/active/);
}

test('things look alike unless a word says why, and a shelf says its contents once', async ({ page }) => {
  await openFridge(page);
  const thing = (name) => page.locator('#res-map .mi', { hasText: name });
  const look = (loc) => loc.locator('.mi-name').evaluate((el) => { const c = getComputedStyle(el); return [c.backgroundColor, c.color, c.fontWeight].join(); });
  expect(await look(thing('Mustard jar'))).toBe(await look(thing('Eggs')));
  await expect(thing('Mustard jar').locator('.mi-flag')).toHaveCount(0);
  await expect(thing('Drain cleaner').locator('.mi-flag')).toHaveText('chemical');

  const shelf = page.locator('#res-map .shelf[data-row="0"]');
  expect((await shelf.innerText()).match(/Eggs/g)).toHaveLength(1);
  // The things open the reasons too, and so does the head a keyboard reaches.
  await thing('Eggs').click();
  await expect(shelf.locator('.shelf-head')).toHaveAttribute('aria-expanded', 'true');
  await expect(shelf.locator('.shelf-why')).toBeVisible();

  // A step shows the things its own words name, and nothing for one that names none.
  await expect(page.locator('#task-0 .step-things svg')).toHaveCount(1);
  await expect(page.locator('#task-1 .step-things')).toHaveCount(0);
});

test('a fridge stands open: its doors either side, under it on a phone', async ({ page }) => {
  const box = (sel) => page.locator(sel).boundingBox();
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFridge(page);
  let [l, b, r] = [await box('.unit-left'), await box('.unit-body'), await box('.unit-right')];
  expect(l.x + l.width).toBeLessThanOrEqual(b.x);
  expect(b.x + b.width).toBeLessThanOrEqual(r.x);
  await expect(page.locator('.unit-left .lv')).toHaveText('Top bin');
  await page.setViewportSize({ width: 390, height: 844 });
  [l, b, r] = [await box('.unit-left'), await box('.unit-body'), await box('.unit-right')];
  expect(l.y).toBeGreaterThanOrEqual(b.y + b.height);
  expect(l.x + l.width).toBeLessThanOrEqual(r.x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('the findings are folded behind a button and open from it', async ({ page }) => {
  await openFridge(page);
  const more = page.getByRole('button', { name: 'What this plan fixes' });
  await expect(page.locator('#summary-details')).toBeHidden();
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#summary-details')).toBeVisible();
});

test('on paper a step uses the room its pictures leave', async ({ page }) => {
  // The gap kept for the pictures stayed when print hid them, and a step's
  // name ran down the sheet one word to a line.
  await page.setViewportSize({ width: 1000, height: 1200 });
  await openFridge(page);
  await expect(page.locator('#task-0 .step-top')).toHaveCSS('padding-right', '236px');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#task-0 .step-things')).toBeHidden();
  await expect(page.locator('#task-0 .step-top')).toHaveCSS('padding-right', '0px');
});

/* Saawan, 12-25: "why are there two different visuals of the fridge?" The one
   at the top repeated the list below it with names cut short. It is a map of
   the unit now: a spot names its shelf, and a press goes there. */
test('the drawing at the top is the fridge, and a spot leads to its shelf', async ({ page }) => {
  for (const [width, height] of [[1440, 900], [390, 844], [320, 640]]) {
    await page.setViewportSize({ width, height });
    await openFridge(page);
    const spots = page.locator('#plan-overview .ov-spot');
    await expect(spots).toHaveCount(3);
    const [l, b, r] = await Promise.all(['.ov-left', '.ov-case', '.ov-right'].map((sel) => page.locator(`#plan-overview ${sel}`).boundingBox()));
    expect(l.x + l.width).toBeLessThanOrEqual(b.x);
    expect(b.x + b.width).toBeLessThanOrEqual(r.x);
    // Whole names, big enough to press, and nothing past the edge.
    for (const el of await spots.evaluateAll((els) => els.map((e) => ({ h: e.getBoundingClientRect().height, cut: e.scrollWidth - e.clientWidth, text: e.textContent })))) {
      expect(el.h).toBeGreaterThanOrEqual(44);
      expect(el.cut, `${el.text} at ${width}`).toBeLessThanOrEqual(0);
      expect(el.text).not.toContain('…');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    await page.evaluate(() => document.getElementById('ch-map').classList.add('collapsed'));
    await page.locator('.ov-right .ov-spot').press('Enter');
    const shelf = page.locator('#res-map .shelf[data-row="2"]');
    await expect(shelf.locator('.shelf-head')).toBeFocused();
    // In sight, under the bars that stick to the top.
    await expect(async () => {
      const box = await shelf.boundingBox();
      const bars = await page.evaluate(() => Math.max(...['.appbar', '.report-toc'].map((q) => document.querySelector(q)).filter((e) => e.offsetWidth > innerWidth / 2).map((e) => e.getBoundingClientRect().bottom)));
      expect(box.y).toBeGreaterThanOrEqual(bars - 1);
      expect(box.y).toBeLessThan(height * 0.8);
    }).toPass();
  }
});
