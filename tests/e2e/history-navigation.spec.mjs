import { test, expect } from './fixtures.mjs';

/* The Back button used to leave the site from step 6 of 11. Nothing was lost —
   the guest draft survives — but a marketing page appearing mid-wizard reads as
   having lost it, and on a phone Back is also the edge-swipe, so it is not a
   button people press by accident. */

const screen = (page) => page.evaluate(() => document.body.dataset.screen);

/* Continue on the space step waits for a card: the pantry is a placeholder, not
   an answer. Picking it here keeps every walk below on the kitchen defaults. */
const pickPantry = (page) => page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();

async function enterWizard(page) {
  await page.goto('/index.html');
  await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (_) {} });
  await page.goto('/index.html');
  await page.locator('#screen-landing .btn-primary').first().click();
  await expect(page.locator('#screen-space')).toHaveClass(/active/);
  await pickPantry(page);
}

test('Back walks the wizard in reverse instead of leaving the site', async ({ page }) => {
  await enterWizard(page);
  for (let i = 0; i < 3; i++) await page.locator('#flow-next').click();
  await expect(page.locator('#screen-measure')).toHaveClass(/active/);

  const trail = [];
  for (let i = 0; i < 4; i++) {
    await page.goBack();
    trail.push(await screen(page));
  }
  expect(trail).toEqual(['setup', 'capture', 'space', 'landing']);
  expect(page.url()).not.toContain('#');
});

/* Walking back to the landing page is only half of Back working. The session's
   FIRST history entry was written without a generation stamp, so the router's
   `gen !== generation` test read it as an entry from before a Start over —
   `undefined !== 0` — and answered by PUSHING a fresh landing entry over it.
   The next Back popped onto the same unstamped entry and pushed again. The
   stack grew by one per press and Back could never reach whatever the visitor
   was looking at before the site, which on a phone is also the edge swipe.

   So the test enters from a real previous page and insists on getting back to
   it, rather than stopping at the landing page and calling that success. */
test('Back keeps going past the landing page and leaves the app', async ({ page }) => {
  await page.goto('/privacy.html');
  await page.goto('/index.html');
  await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (_) {} });
  await page.locator('#screen-landing .btn-primary').first().click();
  await pickPantry(page);
  for (let i = 0; i < 2; i++) await page.locator('#flow-next').click();
  await expect(page.locator('#screen-setup')).toHaveClass(/active/);

  for (let i = 0; i < 3; i++) await page.goBack();
  expect(await screen(page)).toBe('landing');

  await page.goBack();
  await expect(page).toHaveURL(/privacy\.html/);
});

test('Back still leaves the app after Start over', async ({ page }) => {
  // Start over bumps the generation, so every entry already on the stack is
  // obsolete. Each must be CLAIMED in place; pushing over them was the trap.
  await page.goto('/privacy.html');
  await page.goto('/index.html');
  await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (_) {} });
  await page.locator('#screen-landing .btn-primary').first().click();
  await pickPantry(page);
  for (let i = 0; i < 3; i++) await page.locator('#flow-next').click();

  // Same entry point the test above uses: the appbar button is hidden while a
  // step counter is showing, which is every wizard screen.
  page.once('dialog', (d) => d.accept());
  await page.evaluate(() => window.restart());
  await expect(page.locator('#screen-landing')).toHaveClass(/active/);

  // At most one press per entry that was on the stack; the bug made this
  // unbounded, so a finite budget that reaches privacy.html is the assertion.
  /* Most of these presses are same-document popstates, which never fire a load
     event, so the default goBack() wait does not apply to them. */
  for (let i = 0; i < 8; i++) {
    if (page.url().includes('privacy.html')) break;
    await page.goBack({ waitUntil: 'commit' });
    await page.waitForTimeout(60);
  }
  await expect(page).toHaveURL(/privacy\.html/);
});

test('Forward returns along the same path', async ({ page }) => {
  await enterWizard(page);
  await page.locator('#flow-next').click();
  await page.locator('#flow-next').click();
  await expect(page.locator('#screen-setup')).toHaveClass(/active/);

  await page.goBack();
  await page.goBack();
  expect(await screen(page)).toBe('space');
  await page.goForward();
  expect(await screen(page)).toBe('capture');
  await page.goForward();
  expect(await screen(page)).toBe('setup');
});

test('the answers survive the round trip', async ({ page }) => {
  await enterWizard(page);
  await page.locator('#space-cards .room-card', { hasText: 'Workbench' }).first().click();
  await page.locator('#flow-next').click();
  await expect(page.locator('#screen-capture')).toHaveClass(/active/);

  await page.goBack();
  await expect(page.locator('#screen-space')).toHaveClass(/active/);
  await expect(page.locator('#space-cards .room-card.sel')).toContainText(/workbench/i);
  await page.goForward();
  await expect(page.locator('#screen-capture')).toHaveClass(/active/);
  await page.locator('#flow-next').click();
  await expect(page.locator('#screen-setup')).toHaveClass(/active/);
  // The setup cards are the workbench's, not the kitchen defaults they would
  // fall back to if the area answer had been dropped on the way through.
  await expect(page.locator('#setup-cards .wz-setup.sel')).toHaveCount(1);
  await expect(page.locator('#setup-cards')).toContainText(/bench|tool chest/i);
});

test('the URL names the screen, and the landing page keeps a clean one', async ({ page }) => {
  await enterWizard(page);
  expect(new URL(page.url()).hash).toBe('#space');
  await page.locator('#flow-next').click();
  expect(new URL(page.url()).hash).toBe('#capture');
  await page.goBack();
  await page.goBack();
  expect(new URL(page.url()).hash).toBe('');
});

test('the loading screen is never somewhere Back can land', async ({ page }) => {
  /* It exists for as long as an analysis takes and cannot be returned to.
     Pushed onto the stack it would sit behind the report as a spinner that is
     not spinning, so it is replaced by whatever follows it instead. */
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'View a sample plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });

  const seen = [];
  for (let i = 0; i < 3; i++) {
    await page.goBack();
    seen.push(await screen(page));
    if (seen[seen.length - 1] === 'landing') break;
  }
  expect(seen).not.toContain('loading');
});

test('Back closes the sign-in modal rather than the screen behind it', async ({ page }) => {
  await enterWizard(page);
  const before = await screen(page);
  await page.evaluate(() => window.openAuth());
  await expect(page.getByRole('dialog')).toBeVisible();

  await page.goBack();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await screen(page)).toBe(before);

  // and the button still works for navigation once the modal is gone
  await page.goBack();
  expect(await screen(page)).toBe('landing');
});

test('Start over puts every cleared step out of Back\'s reach', async ({ page }) => {
  /* History entries cannot be deleted, so the ones below Start over survive.
     Returning to one drops the user into a step whose answers were wiped —
     a Garage run reappearing as the Pantry default, under "Step 6 of 11". */
  await enterWizard(page);
  for (let i = 0; i < 5; i++) await page.locator('#flow-next').click();
  page.once('dialog', (d) => d.accept());
  await page.evaluate(() => window.restart());
  await expect(page.locator('#screen-landing')).toHaveClass(/active/);

  for (let i = 0; i < 4; i++) {
    await page.goBack();
    expect(await screen(page), `Back press ${i + 1} after Start over`).toBe('landing');
  }
});

test('a table-of-contents link scrolls the report instead of leaving it', async ({ page }) => {
  /* The report's contents list is six ordinary fragment links. Following one is
     a same-document navigation that fires popstate with null state — which a
     handler that treats "no screen" as "go home" answers by throwing the
     finished plan away. */
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'View a sample plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });

  const links = page.locator('.report-toc a[href^="#"]:visible');
  const count = await links.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    await links.nth(i).click();
    expect(await screen(page), `contents link ${i + 1}`).toBe('results');
  }
  // and Back still works afterwards, rather than walking out through the jumps
  await page.goBack();
  expect(await screen(page)).toBe('results');
});

/* The room and area steps became one space step on 2026-09-03. A tab that was
   open across that deploy still holds history entries naming `area`, and
   `go()` maps that id to `space`. But the popstate handler screened out any
   id without a section BEFORE calling go(), so Back onto such an entry did
   nothing except put #area in the address bar; the next press worked. Found
   by the 09-04 browser check. The entry is forged here the way an old tab
   would carry it: stamped with the live generation, under the current step. */
test('Back onto a pre-merge "area" entry lands on the space step', async ({ page }) => {
  await enterWizard(page);
  await page.locator('#space-cards .room-card', { hasText: 'Closet' }).first().click();
  await page.locator('#flow-next').click();
  await expect(page.locator('#screen-capture')).toHaveClass(/active/);

  await page.evaluate(() => {
    const gen = history.state.gen;
    history.pushState({ screen: 'area', gen }, '', '#area');
    history.pushState({ screen: 'capture', gen }, '', '#capture');
  });
  await page.goBack();
  await expect(page.locator('#screen-space')).toHaveClass(/active/);
  expect(await screen(page)).toBe('space');
  // The entry is claimed under its new name, so the address bar and a later
  // Forward both say what is on screen.
  expect(page.url()).toContain('#space');
});

/* The 3D scene is disposed when its screen is left, and openViewer3d was the
   only way to build it. Browser Back (or Forward) onto the 3D screen showed
   the last frame frozen with nothing behind it: no drag, no zoom, no labels. */
test('Back onto the 3D screen builds the scene again', async ({ page }) => {
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'View a sample plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
  await page.evaluate(() => window.openViewer3d());
  await page.waitForFunction(() => !!window.__v3dView, null, { timeout: 20_000 });

  await page.locator('#screen-viewer3d').getByRole('button', { name: /Back to plan/ }).first().click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/);
  await page.evaluate(() => { window.__v3dView = null; });

  await page.goBack();
  await expect(page.locator('#screen-viewer3d')).toHaveClass(/active/);
  await page.waitForFunction(() => !!window.__v3dView, null, { timeout: 20_000 });
});

/* The landing page's gallery called setArea straight away, and setArea clears
   the plan: one tap on the homepage threw away a finished guest plan. The
   wizard's own space step and Start over both asked first. */
test('a homepage space card asks before it clears a finished plan', async ({ page }) => {
  await page.goto('/index.html');
  await page.evaluate(() => { try { localStorage.clear(); } catch (_) {} });
  await page.goto('/index.html');
  await page.locator('#screen-landing .btn-primary').first().click();
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  for (let i = 0; i < 11; i++) await page.locator('#flow-next').click();   // space → … → review → build
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 30_000 });

  await page.goto('/index.html');   // a reload restores the guest draft onto the report
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 30_000 });
  await page.goBack();
  await expect(page.locator('#screen-landing')).toHaveClass(/active/);

  const asked = [];
  page.once('dialog', (d) => { asked.push(d.message()); d.dismiss(); });
  await page.locator('#screen-landing .room-card', { hasText: 'Closet' }).first().click();
  expect(asked, 'the plan was cleared without asking').toHaveLength(1);
  expect(asked[0]).toContain('your current plan');
  await expect(page.locator('#screen-landing')).toHaveClass(/active/);
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('tidymap_draft_v2') || 'null'));
  expect(draft && draft.planReady).toBe(true);
});
