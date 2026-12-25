import { test, expect } from './fixtures.mjs';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

/* The wizard matrix drives every space with NO photos on purpose, so the whole
   reason the backend exists — send the user's photos, get a real plan — had no
   coverage at all. A signed-in analysis with photos attached reached the
   loading screen and quietly produced the deterministic plan instead, with no
   request ever leaving the browser, and nothing in the suite would have said
   so. This pins the client half of that path: photos attached means a request
   to analyze-space, and the plan that comes back is the one that renders. */

const PHOTO = fileURLToPath(new URL('../../assets/photos/ex-cab-before.webp', import.meta.url));

// The smallest plan the schema and the UI will both accept.
const PLAN = {
  spaceType: 'Pantry',
  summary: 'A test plan from the mocked backend.',
  categories: ['Canned goods'],
  map: [{
    level: 'Top shelf', icon: 'up', zone: 'Backstock', why: 'Rarely reached.',
    eye: false, shelfIndex: 0, safety: { flag: null, why: null },
    items: [{ name: 'Canned goods', size: 'm', flags: [] }], surface: 'shelf',
  }],
  geometry: { unit: 'in', width: 36, height: 72, depth: 16, shelfCount: 1, shelfYFracs: [0.1], estimated: false },
  layout: null,
  safetyNotes: [],
  productNeeds: [],
  steps: [
    { task: 'Empty the shelf', time: '10 min', why: 'A clear shelf is easier to plan.' },
    { task: 'Group like with like', time: '10 min', why: 'You stop buying duplicates.' },
    { task: 'Put backstock up top', time: '5 min', why: 'Daily items stay in reach.' },
    { task: 'Label the fronts', time: '10 min', why: 'Everyone can put things back.' },
    { task: 'Wipe the shelf down', time: '5 min', why: 'Crumbs attract pests.' },
    { task: 'Set a restock spot', time: '5 min', why: 'You see gaps before you shop.' },
    { task: 'Check reachability', time: '5 min', why: 'The plan has to survive a hurry.' },
  ],
  time: '45-60 min',
  cost: '$0',
};

async function driveToPhotos(page) {
  await page.goto('/index.html');
  await page.locator('#screen-landing .btn-primary').first().click();
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  await page.locator('#flow-next').click();          // space → photos
}

async function finishWizard(page) {
  await page.locator('#flow-next').click();          // photos → setup
  await page.locator('#flow-next').click();          // setup → measure
  await page.fill('#m-num-w', '3');
  await page.fill('#m-num-h', '6');
  await page.fill('#m-num-d', '1.33');
  await page.locator('#flow-next').click();          // measure → household
  await page.locator('#flow-next').click();          // household
  await page.locator('#flow-next').click();          // contents
  await page.locator('#goal-list .wz-goal').first().click();
  await page.locator('#flow-next').click();          // goals
  await page.locator('#flow-next').click();          // style
  await page.locator('#flow-next').click();          // effort
  await page.locator('#flow-next').click();          // shopping
  await page.locator('#flow-next').click();          // review → build
}

test('attaching photos actually sends them to the analysis backend', async ({ page }) => {
  const calls = [];
  await page.route('**/functions/v1/analyze-space', async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push(body);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ plan: PLAN, model: 'test-model', requestId: 'test' }),
    });
  });

  await driveToPhotos(page);
  await page.setInputFiles('#photo-input', PHOTO);
  // The tile confirms the file reached handleFiles, which is what sets
  // state.capture — without it the analysis is silently skipped downstream.
  await expect(page.locator('#photo-tiles .wz-photo')).toHaveCount(1);

  await finishWizard(page);
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });

  expect(calls, 'a photo was attached, so the backend must have been called').toHaveLength(1);
  expect(calls[0].images).toHaveLength(1);
  expect(calls[0].images[0].media_type).toBe('image/jpeg');
  expect(calls[0].images[0].data.length).toBeGreaterThan(100);
  expect(calls[0].context.dims).toMatchObject({ w_in: 36, h_in: 72, d_in: 16 });

  // The plan on screen is the backend's, not the deterministic fallback.
  await expect(page.locator('#res-steps .task')).toHaveCount(PLAN.steps.length);
  await expect(page.locator('#res-steps .task').first()).toContainText('Empty the shelf');
});

test('every photo the photos step accepts is sent for analysis', async ({ page }) => {
  /* The photos step took six photos and the loading screen sent five, so the
     sixth was silently ignored. Offer seven: the step keeps six, and all six
     reach the backend. */
  const calls = [];
  await page.route('**/functions/v1/analyze-space', async (route) => {
    calls.push(JSON.parse(route.request().postData() || '{}'));
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ plan: PLAN, model: 'test-model', requestId: 'test' }),
    });
  });

  await driveToPhotos(page);
  const buffer = readFileSync(PHOTO);
  await page.setInputFiles('#photo-input', Array.from({ length: 7 }, (_, i) => (
    { name: `shelf-${i + 1}.webp`, mimeType: 'image/webp', buffer }
  )));
  await expect(page.locator('#photo-tiles .wz-photo')).toHaveCount(6);

  await finishWizard(page);
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });

  expect(calls).toHaveLength(1);
  expect(calls[0].images, 'each photo shown on the photos step is analyzed').toHaveLength(6);
});

test('the report credits the analysis once, and says what the plan is based on', async ({ page }) => {
  /* The masthead printed "Analyzed by Claude · Sonnet 4.6" in the byline and
     "Analyzed by Claude" again in the badge beside it: the same credit twice
     on one line, and no line saying the one thing a photo plan's reader is
     owed, that it was built from their photos. The badge is the credit and
     the byline is the basis. */
  await page.route('**/functions/v1/analyze-space', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ plan: PLAN, model: 'claude-sonnet-4-6', requestId: 'test' }),
  }));
  await driveToPhotos(page);
  await page.setInputFiles('#photo-input', PHOTO);
  await expect(page.locator('#photo-tiles .wz-photo')).toHaveCount(1);
  await finishWizard(page);
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });

  const badge = page.locator('#res-ai-badge');
  await expect(badge).toBeVisible();
  await expect(badge).toHaveText('Analyzed by Claude · Sonnet 4.6');
  await expect(page.locator('#res-byline')).toContainText('based on your photos');
  const masthead = await page.locator('#screen-results .report-byline').textContent();
  expect(masthead.match(/analyzed by claude/gi) || [], `the masthead reads: ${masthead}`).toHaveLength(1);
});

test('one unreadable photo does not sink the photos that are fine', async ({ page }) => {
  // This is the failure that hid the whole backend: a file the browser cannot
  // decode (HEIC off a phone is the common one) rejected the encode step, and
  // Promise.all turned that into "no analysis at all" — no request sent, a
  // deterministic plan on screen, and "Analysis failed" as the only clue.
  const calls = [];
  await page.route('**/functions/v1/analyze-space', async (route) => {
    calls.push(JSON.parse(route.request().postData() || '{}'));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ plan: PLAN, model: 'test-model', requestId: 'test' }),
    });
  });

  await driveToPhotos(page);
  await page.setInputFiles('#photo-input', [
    { name: 'shelf.png', mimeType: 'image/png', buffer: readFileSync(PHOTO) },
    // Declared as an image, decodes as nothing — stands in for HEIC.
    { name: 'from-phone.heic', mimeType: 'image/heic', buffer: Buffer.from('not really an image') },
  ]);
  await expect(page.locator('#photo-tiles .wz-photo')).toHaveCount(2);
  // The bad one is called out while the user can still do something about it.
  await expect(page.locator('#photo-tiles .wp-flag', { hasText: "Can't read this file" })).toHaveCount(1);

  await finishWizard(page);
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });

  expect(calls, 'the readable photo must still reach the backend').toHaveLength(1);
  expect(calls[0].images, 'only the decodable photo is sent').toHaveLength(1);
  await expect(page.locator('#res-steps .task').first()).toContainText('Empty the shelf');
});

test('with no photos the wizard stays offline and never calls the backend', async ({ page }) => {
  const calls = [];
  await page.route('**/functions/v1/analyze-space', async (route) => {
    calls.push(1);
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await driveToPhotos(page);
  await finishWizard(page);
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });

  expect(calls, 'no photos means nothing to analyze').toHaveLength(0);
  expect(await page.locator('#res-steps .task').count()).toBeGreaterThan(0);
});

/* What the backend returns is not always a plan. A proxy can answer 200 with an
   HTML error page, a truncated body parses to null, and a model can return an
   object with none of its fields filled in. Each of those used to surface as
   something worse than a failure. */

async function analysisReturns(page, body) {
  await page.route('**/functions/v1/analyze-space', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body }));
  await driveToPhotos(page);
  await page.setInputFiles('#photo-input', [PHOTO]);
  await finishWizard(page);
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
}

test('a null body fails in plain English, not in JavaScript', async ({ page }) => {
  /* "Cannot destructure property 'plan' of '(intermediate value)' as it is
     null" went straight into the banner the user reads, which reads as the app
     breaking rather than one analysis not working out. */
  const messages = [];
  page.on('console', (m) => messages.push(m.text()));
  await analysisReturns(page, 'null');
  const banner = await page.locator('#res-fallback-note').textContent();
  expect(banner).toBeTruthy();
  expect(banner).not.toMatch(/cannot (read|destructure)|undefined|null|TypeError/i);
  // and the user still gets a usable plan
  expect(await page.locator('#res-steps .task').count()).toBeGreaterThan(0);
});

test('an empty plan object is a failed analysis, not a successful one', async ({ page }) => {
  /* `{plan:{}}` used to render as a finished report: byline "Analyzed by
     Claude", no fallback banner, and nothing underneath it. A plan is a map and
     a list of steps; anything else failed, whatever status code carried it. */
  await analysisReturns(page, JSON.stringify({ plan: {} }));
  await expect(page.locator('#res-fallback-note')).toBeVisible();
  // The credit moved to the badge, so the byline check alone would pass forever.
  await expect(page.locator('#res-ai-badge')).toBeHidden();
  await expect(page.locator('#res-byline')).not.toContainText(/analyzed by|photos/i);
  expect(await page.locator('#res-steps .task').count()).toBeGreaterThan(0);
});

/* The limiter answers a 429 with retryAfterSeconds, and the report used to
   put the same "We couldn't analyze your photos this time" over a rate limit
   as over an outage, with a Retry link that would fail the same way. */
async function analysisFails(page, status, body) {
  await page.route('**/functions/v1/analyze-space', (route) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }));
  await driveToPhotos(page);
  await page.setInputFiles('#photo-input', [PHOTO]);
  await finishWizard(page);
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
  return page.locator('#res-fallback-note');
}

test('a rate limit says how long to wait, and is not called a failure', async ({ page }) => {
  const banner = await analysisFails(page, 429, { error: 'rate_limited', retryAfterSeconds: 1800 });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(/in about 30 minutes/);
  await expect(banner).not.toContainText(/couldn.t analyze|failed|a little later/i);
  await expect(banner).toContainText(/Retry analysis/);
  expect(await page.locator('#res-steps .task').count()).toBeGreaterThan(0);
});

test('a used-up AI budget still gives a plan, says why, and offers no pointless retry', async ({ page }) => {
  const spent = { status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'ai_budget', scope: 'day', retryAfterSeconds: 7200 }) };
  await page.route('**/functions/v1/scan-space', (route) => route.fulfill(spent));
  const banner = await analysisFails(page, 429, JSON.parse(spent.body));
  await expect(banner).toContainText('Photo plans are paused for now.');
  await expect(banner).toContainText(/Try again in about 2 hours/);
  await expect(banner).toContainText('based on your selections, not your photos');
  await expect(banner).not.toContainText(/Retry analysis/);
  await expect(banner).toContainText(/Start over/);
  expect(await page.locator('#res-steps .task').count()).toBeGreaterThan(0);
  await banner.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('budget.png') });
});

test('an outage still reads as one', async ({ page }) => {
  const banner = await analysisFails(page, 500, { error: 'internal' });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(/couldn.t analyze your photos this time/i);
  await expect(banner).not.toContainText(/minutes|limit/i);
});

test('leaving the loading screen cancels the build instead of being yanked back', async ({ page }) => {
  /* Analyses run long enough to press Back, and the request cannot be recalled,
     so the finished plan used to arrive later and throw the user onto the
     report from wherever they had navigated to. */
  await page.route('**/functions/v1/analyze-space', async (route) => {
    await new Promise((r) => setTimeout(r, 3500));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ plan: PLAN }) });
  });
  await driveToPhotos(page);
  await page.setInputFiles('#photo-input', [PHOTO]);
  await finishWizard(page);
  await expect(page.locator('#screen-loading')).toHaveClass(/active/);

  await page.goBack();
  await expect(page.locator('#screen-review')).toHaveClass(/active/);
  await page.waitForTimeout(5000);
  await expect(page.locator('#screen-review'), 'the plan must not arrive and navigate for them').toHaveClass(/active/);
});
