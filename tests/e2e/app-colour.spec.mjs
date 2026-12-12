import { test, expect } from './fixtures.mjs';
import { fakeSession, REF } from './helpers.mjs';

/* Saawan, 2026-12-08: the app behind the landing's buttons was plain beige,
   saved spaces showed blank covers, and on step 1 Fridge & freezer sat alone
   in the middle of a row. css/app.css and js/screens/dashboard.js. */

test('step 1 lays every space on one grid, grouped and coloured by room', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // The cards rise in on arrival; measure where they come to rest.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/index.html');
  await page.locator('#screen-landing .btn-primary').first().click();
  await expect(page.locator('#screen-space')).toHaveClass(/active/);
  const rooms = await page.locator('#space-cards .wiz-space-group').evaluateAll((gs) => gs.map((g) => g.dataset.room));
  expect(rooms).toEqual(['kitchen', 'bedroom', 'bath', 'garage']);
  // Every card the same width, and the kitchen's four in one row.
  const boxes = await page.locator('#space-cards .room-card').evaluateAll((cs) => cs.map((c) => c.getBoundingClientRect()).map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) })));
  expect(Math.max(...boxes.map((b) => b.w)) - Math.min(...boxes.map((b) => b.w))).toBeLessThanOrEqual(1);
  expect(new Set(boxes.slice(0, 4).map((b) => b.y)).size).toBe(1);
  // Fridge & freezer starts where the fourth column does, not in the middle.
  const left = boxes[0].x;
  expect(boxes[3].x).toBeGreaterThan(left + 3 * boxes[0].w);
  // Bedroom's two and Bathroom & hall's two share the second row.
  expect(new Set(boxes.slice(4, 8).map((b) => b.y)).size).toBe(1);
  // Garage's first card sits under the first column, flush left.
  expect(boxes[8].x).toBe(left);
  // Each card wears its room's colour; the heading band is the hero's yellow.
  const bg = (sel) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await bg('#space-cards .room-card[data-room="kitchen"]')).not.toBe(await bg('#space-cards .room-card[data-room="bedroom"]'));
  expect(await bg('#screen-space .app-band')).toBe(await page.evaluate(() => {
    const d = document.createElement('div'); d.style.background = 'var(--sun)'; document.body.append(d);
    const c = getComputedStyle(d).backgroundColor; d.remove(); return c;
  }));
});

test('the planner wears the colour of the room being planned', async ({ page }) => {
  await page.goto('/index.html');
  await page.locator('#screen-landing .btn-primary').first().click();
  await page.locator('#space-cards .room-card', { hasText: 'Closet' }).first().click();
  await page.locator('#flow-next').click();   // → photos
  await page.locator('#flow-next').click();   // → setup
  await expect(page.locator('#screen-setup')).toHaveClass(/active/);
  await expect(page.locator('body')).toHaveAttribute('data-room', 'bedroom');
  const [band, bedroom] = await page.evaluate(() => {
    const d = document.createElement('div'); d.style.background = 'var(--room-bedroom)'; document.body.append(d);
    const c = getComputedStyle(d).backgroundColor; d.remove();
    return [getComputedStyle(document.querySelector('#screen-setup .app-band')).backgroundColor, c];
  });
  expect(band).toBe(bedroom);
});

test('a saved space with no photo shows its drawing on its room colour', async ({ page }) => {
  await page.addInitScript(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [`sb-${REF}-auth-token`, fakeSession()]);
  const listed = [{ id: '00000000-0000-4000-8000-000000000101', name: 'Garage shelves', space_type: 'garage', plan_meta: {}, progress: { stepsDone: [true, false] }, updated_at: '2026-10-10T10:00:00Z' }];
  await page.route(`**/${REF}.supabase.co/**`, (r) => {
    const u = r.request().url();
    if (/auth\/v1\/user/.test(u)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fakeSession().user) });
    if (/spaces\?select=id%2Cname/.test(u)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(listed) });
    if (/rest\/v1/.test(u)) return r.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.goto('/index.html');
  await page.locator('#acct-btn').click();
  const card = page.locator('#dash-grid .dash-card', { hasText: 'Garage shelves' });
  await expect(card).toHaveAttribute('data-room', 'garage');
  await expect(card.locator('.dash-cover svg.card-art-svg')).toBeVisible();
});
