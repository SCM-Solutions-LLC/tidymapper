import { test, expect } from './fixtures.mjs';
import { openViewer } from './helpers.mjs';

/* The shelf controls were gated on layout.type === 'shelves'.

   Every archetype under js/three/layouts builds from the same `rows`, so every
   one of them has levels whose count and height a user can reasonably want to
   change. The gate meant a CABINET — a box whose entire content is shelves —
   offered no shelf count, no heights, and a "Space evenly" button that did
   nothing, because the listener bindings sat below an early return. Four of
   the five layouts a pantry can take were in that state, and the sliders left
   over from a previous layout stayed in the DOM, so the panel looked present
   and inert rather than absent.

   It also read wrong: "Shelves" sat in the layout-type row as a peer of
   "Walk-in", when a shelf is something a walk-in HAS. */

/* The exact sizes now sit behind a disclosure, and every control sits under
   the Adjust tab: ten sliders on arrival read as a CAD panel rather than a
   preview. Everything below still asserts they work; it just has to open the
   panel (openViewer with adjust) and then the drawer, the way a user does. */
async function openAdvanced(page) {
  await page.evaluate(() => { document.getElementById('v3d-advanced').open = true; });
}

test('every layout type offers its level count and heights', async ({ page }) => {
  await openViewer(page, { adjust: true });
  await openAdvanced(page);
  const layouts = await page.$$eval('#v3d-layouts .v3d-chip', els => els.map(e => e.dataset.layout));
  expect(layouts.length, 'no layout chips rendered').toBeGreaterThan(1);

  const missing = [];
  for (const layout of layouts) {
    await page.locator(`#v3d-layouts [data-layout="${layout}"]`).click();
    await page.waitForTimeout(700);
    const state = await page.evaluate(() => ({
      count: !!document.getElementById('v3d-shelf-count')?.offsetParent,
      evenBtn: !!document.getElementById('v3d-even-shelves')?.offsetParent,
      handler: !!document.getElementById('v3d-even-shelves')?.onclick,
      sliders: document.querySelectorAll('#v3d-shelf-heights [data-shelf-height]').length,
    }));
    if (!state.count || !state.evenBtn || !state.handler || !state.sliders) {
      missing.push(`${layout}: ${JSON.stringify(state)}`);
    }
  }
  expect(missing, `layouts without working level controls:\n${missing.join('\n')}`).toEqual([]);
});

test('the controls are named for the levels of the chosen layout', async ({ page }) => {
  /* "Number of shelves" on a drawer bank is the wrong noun, and the generic
     word is what made the layout row confusing in the first place. */
  await openViewer(page, { adjust: true });
  const seen = {};
  for (const layout of await page.$$eval('#v3d-layouts .v3d-chip', els => els.map(e => e.dataset.layout))) {
    await page.locator(`#v3d-layouts [data-layout="${layout}"]`).click();
    await page.waitForTimeout(500);
    seen[layout] = (await page.locator('#v3d-shelf-count-label').textContent()).trim();
  }
  // a shelved layout says shelves; a room counts its boards per wall
  expect(seen.shelves || '').toMatch(/shelves/i);

  /* And the singular has to be a word. Stripping the trailing s off "Shelves"
     gave "Shelve heights", and every per-level slider read "Shelve 3". */
  await openAdvanced(page);
  const headingAndRows = [
    (await page.locator('#v3d-heights-label').textContent()),
    ...(await page.locator('#v3d-shelf-heights .v3d-shelf-height span').allTextContents()),
  ].join(' ');
  expect(headingAndRows).not.toMatch(/shelve\b/i);
  /* A room's levels are not its rows. Every wall carries the same boards at
     the same heights, so what the slider counts is shelves per wall, whatever
     the plan calls the zones on them; "Number of zones" over a 12-row pantry
     promised twelve shelves on every wall. */
  expect(seen['walkin-u'], 'the sample offers no walk-in chip, so the room label goes untested').toBeTruthy();
  for (const room of ['walkin-u', 'l-run']) {
    if (seen[room]) expect(seen[room], room).toMatch(/per wall/i);
  }
  if (seen['drawer-bank']) expect(seen['drawer-bank']).toMatch(/drawers/i);
});

test('"Space evenly" actually changes the shelf positions', async ({ page }) => {
  /* The button existed on the one layout that bound it, so "does it exist" is
     not the question — whether pressing it moves anything is. */
  await openViewer(page, { adjust: true });
  await page.locator('#v3d-layouts [data-layout="shelves"]').click();
  await page.waitForTimeout(600);
  await openAdvanced(page);

  const sliders = page.locator('#v3d-shelf-heights [data-shelf-height]');
  await expect(sliders.first()).toBeVisible();

  // drag one shelf well away from even spacing
  const before = await sliders.nth(1).inputValue();
  await sliders.nth(1).fill(String(Math.max(3, Number(before) + 12)));
  await sliders.nth(1).dispatchEvent('input');
  await page.waitForTimeout(400);
  const moved = await sliders.nth(1).inputValue();
  expect(moved, 'the height slider did not take a new value').not.toBe(before);

  await page.locator('#v3d-even-shelves').click();
  await page.waitForTimeout(600);
  const after = await sliders.nth(1).inputValue();
  expect(after, '"Space evenly" left the moved shelf where it was').not.toBe(moved);
});
