import { test, expect } from './fixtures.mjs';
import { expandChapters } from './helpers.mjs';

/* The report is where the app makes claims. These are the ones it could not
   support: a Cost tile quoting a constant over a shopping list it disagreed
   with, a Skip button recording completed work, and a "Detected" heading over
   answers the user typed in themselves. */

async function openSamplePlan(page) {
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'View a sample plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
}

const kpi = (page, name) => page.locator('.kpi', { hasText: name }).locator('.v');
const money = async (locator) => Number((await locator.textContent()).replace(/[^\d]/g, '') || 0);

test('the Cost tile agrees with the shopping list on the same screen', async ({ page }) => {
  /* It printed the scenario's own constant — "$0 / $45–85" — over six products
     the app had pre-selected and pre-ticked to $153, and adjusting the plan did
     not move it. */
  await openSamplePlan(page);
  await expandChapters(page);
  const total = page.locator('#res-shop-total');
  await expect(total).toBeVisible();

  const listed = await money(total);
  const quoted = await money(kpi(page, 'Cost'));
  expect(quoted, `Cost tile says ${quoted}, the list totals ${listed}`).toBe(listed);

  // and it tracks the list when products are unticked
  await page.evaluate(() => window.uncheckAllUpgrades());
  await expect(kpi(page, 'Cost')).toHaveText('$0');
  expect(await money(page.locator('#res-shop-total'))).toBe(0);
});

test('Skip sets a step aside instead of recording it as done', async ({ page }) => {
  await openSamplePlan(page);
  const first = page.locator('#res-steps .task').first();
  await first.getByRole('button', { name: 'Skip' }).click();

  await expect(first).toHaveClass(/skipped/);
  await expect(first).not.toHaveClass(/\bdone\b/);
  await expect(first.locator('.mark')).toHaveText('Mark complete');
  await expect(page.locator('#prog-text')).toContainText('Step 0 of');
  await expect(page.locator('#prog-text')).toContainText('set aside');
  await expect(page.locator('#prog-pct')).toHaveText('0%');

  // and it is reversible, because setting something aside is not a decision
  await first.getByRole('button', { name: 'Unskip' }).click();
  await expect(first).not.toHaveClass(/skipped/);
  await expect(page.locator('#prog-text')).not.toContainText('set aside');
});

test('a plan built from no photos does not call the answers a detection', async ({ page }) => {
  /* And does not call them the reader's either: the sample's categories come
     from the scenario, so they are neither found in a photo nor told to us.
     "Item categories you told us about" over nine things nobody mentioned was
     the same false attribution pointed the other way. */
  await openSamplePlan(page);
  await expect(page.locator('#res-cat-title')).toHaveText(/usually holds/i);
  await expect(kpi(page, 'Categories')).toContainText('typical');
  await expect(kpi(page, 'Categories')).not.toContainText('found');
  await expect(kpi(page, 'Categories')).not.toContainText('listed');
});

test('the sample plan is written for the furniture it is drawn as', async ({ page }) => {
  /* The sample was built with no setup, so its prose was scrubbed as door-less
     shelves while the 3D view drew the cabinet the setup starts as, door open:
     "Skip the front edge-mounted spice rack ... the front edge may not support
     the weight". */
  await openSamplePlan(page);
  await expandChapters(page);
  const { built, drawn } = await page.evaluate(async () => {
    const [{ state }, { SETUP_ARCHETYPE }] = await Promise.all([import('/js/state.js'), import('/js/layout.js')]);
    return { built: state.ai.layout && state.ai.layout.type, drawn: SETUP_ARCHETYPE[state.setup] };
  });
  expect(built).toBe(drawn);
  // Described as the sample's cabinet, not the reader's.
  await expect(page.locator('#res-summary')).toHaveText(/^The sample pantry cabinet/);
  const text = await page.evaluate(() => document.body.innerText);
  expect(text).not.toMatch(/front edge/i);
  expect(text).toContain('Skip the door-mounted spice rack');
});

test('a number we cannot use is replaced visibly, not silently', async ({ page }) => {
  /* Typing 0 left the field reading 3 — the Cabinet default — with no notice,
     so a 14-inch cabinet was planned, dimensioned and product-fitted as a
     three-foot one, and the report quoted a measurement nobody entered. */
  await page.goto('/index.html');
  await page.locator('#screen-landing .btn-primary').first().click();
  // Continue on the space step waits for a pick; the pantry is a placeholder.
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  for (let i = 0; i < 3; i++) await page.locator('#flow-next').click();   // photos, setup, measure
  await expect(page.locator('#screen-measure')).toHaveClass(/active/);

  await page.fill('#m-num-w', '4');
  await page.locator('#m-num-w').blur();
  await page.fill('#m-num-w', '0');
  await page.locator('#m-num-w').blur();
  await expect(page.locator('#m-note-w')).toBeVisible();
  // the last usable answer stands, rather than the setup's default
  await expect(page.locator('#m-num-w')).toHaveValue('4');

  await page.fill('#m-num-w', '900');
  await page.locator('#m-num-w').blur();
  await expect(page.locator('#m-note-w')).toContainText(/outside what we can plan for/i);
  await expect(page.locator('#m-num-w')).toHaveValue('14');

  // a good number clears the message
  await page.fill('#m-num-w', '5');
  await page.locator('#m-num-w').blur();
  await expect(page.locator('#m-note-w')).toBeHidden();
});

test('a renter can say the walls are off limits, and the plan listens', async ({ page }) => {
  await page.goto('/index.html');
  await page.locator('#screen-landing .btn-primary').first().click();
  await page.locator('#space-cards .room-card', { hasText: 'Workbench' }).first().click();
  for (let i = 0; i < 4; i++) await page.locator('#flow-next').click();
  await expect(page.locator('#screen-household')).toHaveClass(/active/);

  const chip = page.locator('#constraint-chips .chip').first();
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');

  // it is echoed back on the screen headed "here's what we heard"
  await page.evaluate(() => window.go('review'));
  await expect(page.locator('#review-rows')).toContainText(/home limits/i);

  await page.locator('#flow-next').click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
  await expandChapters(page);
  const steps = (await page.locator('#res-steps .tname').allTextContents()).join(' | ');
  expect(steps).not.toMatch(/\bdrill|wall[- ]mounted|hang hooks/i);
  await expect(page.locator('#res-opps')).toContainText(/freestanding/i);
});

test('a style answer is readable on the report without opening a disclosure', async ({ page }) => {
  /* The style step offers 36 cards and most of them funnel into a preference
     the scenario already satisfies, so the handler annotated an existing step's
     `why` and changed nothing else. `why` lives behind the "Why?" button, which
     starts closed — the answer was honoured where nobody could read it. */
  await page.goto('/index.html');
  await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (_) {} });
  await page.goto('/index.html');
  await page.locator('#screen-landing .btn-primary').first().click();
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  // space → capture → setup → measure → household → contents → goals → style
  for (let i = 0; i < 7; i++) await page.locator('#flow-next').click();
  await expect(page.locator('#screen-style')).toHaveClass(/active/);
  const label = await page.locator('#style-cards .wz-style', { hasText: /label/i }).first().innerText();
  await page.locator('#style-cards .wz-style', { hasText: /label/i }).first().click();
  await page.locator('#flow-next').click();                               // → effort
  await page.locator('#flow-next').click();                               // → shopping
  await page.locator('#shopping-cards .wz-shop', { hasText: 'Use what I have' }).first().click();
  await page.locator('#flow-next').click();                               // → review
  await page.locator('#flow-next').click();                               // build
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });

  // the answer is named where the reader already is
  const cites = page.locator('#res-steps .step-cite');
  await expect(cites.first()).toBeVisible();
  await expect(cites.first()).toContainText(/you asked for/i);
  // and the Why panel it used to hide in is still closed
  await expect(page.locator('#res-steps .step-tip').first()).toBeHidden();
  // plus one line naming the card they clicked, in the open Summary chapter
  await expect(page.locator('#res-opps')).toContainText(label.split('\n')[0].trim());
});
