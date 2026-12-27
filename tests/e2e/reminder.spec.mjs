import { test, expect } from './fixtures.mjs';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { fakeSession, REF, waitForFiniteAnimations } from './helpers.mjs';

/* The tidy-up reminder: from the finished plan to the reader's calendar. */
async function openSamplePlan(page) {
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'View a sample plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
}
const modal = (page) => page.locator('#reminder-modal');

test('the choices reach both the Google link and the calendar file', async ({ page }) => {
  await openSamplePlan(page);
  await page.getByRole('button', { name: 'Set a reminder' }).click();
  await expect(modal(page)).toBeVisible();
  await modal(page).getByRole('button', { name: 'Every month' }).click();
  await page.selectOption('#rem-day', { label: 'Saturday' });
  await page.fill('#rem-time', '18:30');
  await expect(page.locator('#rem-when')).toContainText(/Saturday, .* at 6:30\sPM\. Then the first Saturday of each month\./);

  const q = new URL(await page.locator('#rem-google').getAttribute('href')).searchParams;
  expect(q.get('recur')).toBe('RRULE:FREQ=MONTHLY;BYDAY=1SA');
  expect(q.get('dates')).toMatch(/T183000\//);

  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Apple, Outlook or other calendar' }).click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/-reminder\.ics$/);
  const ics = await readFile(await file.path(), 'utf8');
  expect(ics).toContain('RRULE:FREQ=MONTHLY;BYDAY=1SA');
  expect(ics).toMatch(/DTSTART:\d{8}T183000/);
  await expect(modal(page)).toBeHidden();
  await expect(page.locator('#toast')).toContainText('Open it to add the reminder');
});

test('the dialog keeps focus inside, passes axe, and Escape and Back close it', async ({ page }) => {
  await openSamplePlan(page);
  await page.evaluate(() => /** @type {any} */ (window).go('save'));
  const opener = page.locator('#save-opts .opt', { hasText: 'Set a tidy-up reminder' });
  await opener.click();
  await expect(page.locator('#rem-title')).toBeFocused();
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement.closest('#reminder-modal'))).toBe(true);
  }
  await waitForFiniteAnimations(page);
  const { violations } = await new AxeBuilder({ page }).include('#reminder-modal').analyze();
  expect(violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(modal(page)).toBeHidden();
  await expect(opener).toBeFocused();

  await opener.click();
  await page.goBack();
  await expect(modal(page)).toBeHidden();
  await expect(page.locator('#screen-save')).toHaveClass(/active/);
});

/* ---------- email ---------- */
const SPACE = '11111111-2222-4333-8444-555555555555';
const TOKEN = '99999999-8888-4777-8666-555555555555';

// Answers every Supabase call here; nothing may reach the real project.
async function stub(page, { signedIn, reminder = null }) {
  const calls = [];
  let saved = reminder;
  if (signedIn) {
    await page.addInitScript(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [`sb-${REF}-auth-token`, fakeSession()]);
  }
  await page.route(`**/${REF}.supabase.co/**`, async (route) => {
    const req = route.request();
    const url = req.url();
    const send = (body, status = 200) => route.fulfill({
      status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body),
    });
    if (/functions\/v1\/space-reminder/.test(url)) {
      const body = JSON.parse(req.postData());
      calls.push(body);
      if (body.action === 'set') saved = body;
      return send({ ok: true });
    }
    if (/rest\/v1\/space_reminders/.test(url)) {
      if (req.method() === 'DELETE') { saved = null; return send([{ space_id: SPACE }]); }
      return send(saved ? [{ every: saved.every, day: saved.day, time: saved.time }] : []);
    }
    if (/auth\/v1\/(token|verify)/.test(url)) return send(fakeSession());
    if (/auth\/v1\/user/.test(url)) return send(fakeSession().user);
    if (/rest\/v1\/spaces/.test(url)) {
      const row = {
        id: SPACE, name: 'Hall pantry', space_type: 'pantry', goal: 'find', prefs: { answers: { spaceTouched: false } }, progress: {},
        // Built without a photo or an answer: still theirs once it is saved.
        plan_meta: { source: 'demo' },
        plan: { spaceType: 'Hall pantry', summary: 'A pantry.', steps: [{ t: 'Clear it', m: '5 min', w: 'Room' }], map: [{ lv: 'Top shelf', zone: 'Snacks' }], problems: [], opportunities: [] },
      };
      return send(/pgrst\.object/.test(req.headers().accept || '') ? row : [row]);
    }
    return send([]);
  });
  return calls;
}

test('a saved plan can be emailed about, changed and turned off', async ({ page }) => {
  const calls = await stub(page, { signedIn: true });
  await page.goto(`/index.html?space=${SPACE}`);
  await expect(page.locator('#screen-results')).toHaveClass(/active/);
  await page.getByRole('button', { name: 'Set a reminder' }).click();
  await modal(page).getByRole('button', { name: 'Every month' }).click();
  await page.getByRole('button', { name: 'Email me instead' }).click();
  await expect(page.locator('#rem-email-msg')).toContainText('We will email tester@example.com, the first Sunday of each month.');
  expect(calls).toEqual([{ action: 'set', spaceId: SPACE, every: 'monthly', day: 0, time: '10:00', tz: expect.any(String) }]);

  // Reopened, it shows the saved schedule rather than the suggestion.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Set a reminder' }).click();
  await expect(page.locator('#rem-email-msg')).toHaveText('Emails are on, the first Sunday of each month.');
  await expect(modal(page).getByRole('button', { name: 'Every month' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Turn off emails' }).click();
  await expect(page.locator('#rem-email-msg')).toHaveText('Emails are off for this plan.');
  await expect(page.getByRole('button', { name: 'Email me instead' })).toBeFocused();
});

test('the sample plan offers no email, and a guest link to a saved plan asks for sign-in', async ({ page }) => {
  await stub(page, { signedIn: false });
  await openSamplePlan(page);
  await page.getByRole('button', { name: 'Set a reminder' }).click();
  await expect(page.locator('#rem-email-btn')).toBeHidden();
  // iOS ignores the width of a natively drawn time box, which ran it off the card.
  await expect(page.locator('#rem-time')).toHaveCSS('appearance', 'none');
  await expect(page.locator('#rem-email-msg')).toContainText('Make your own plan to get reminders by email.');

  await page.goto(`/index.html?ref=tidy-email&space=${SPACE}`);
  await expect(page.locator('#auth-modal')).toBeVisible();
  await page.fill('#auth-email', 'tester@example.com');
  await page.click('#auth-send-btn');
  await page.fill('#auth-code', '123456');
  await page.click('#auth-verify-btn');
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 15_000 });
  await expect(page.locator('#res-title')).toContainText(/pantry/i);
});

test('a guest who asks for emails signs in and gets the schedule they picked', async ({ page }) => {
  const calls = await stub(page, { signedIn: false });
  await openSamplePlan(page);
  // The sample, made this visitor's own the way answering a question does.
  await page.evaluate(async () => { (await import('/js/state.js')).state.planMeta = { source: 'ai' }; });
  await page.getByRole('button', { name: 'Set a reminder' }).click();
  await modal(page).getByRole('button', { name: 'Every week' }).click();
  await page.getByRole('button', { name: 'Email me instead' }).click();
  await expect(modal(page)).toBeHidden();
  await page.fill('#auth-email', 'tester@example.com');
  await page.click('#auth-send-btn');
  await page.fill('#auth-code', '123456');
  await page.click('#auth-verify-btn');
  await expect(page.locator('#rem-email-msg')).toContainText('every Sunday');
  await expect(page.locator('#rem-title')).toBeFocused();
  expect(calls.map((c) => [c.action, c.spaceId, c.every])).toEqual([['set', SPACE, 'weekly']]);
});

test('the link in an email asks before stopping, then stops', async ({ page }) => {
  const calls = await stub(page, { signedIn: false });
  await page.goto(`/index.html?reminder-off=${TOKEN}`);
  const off = page.locator('#remoff-modal');
  await expect(off).toBeVisible();
  expect(page.url()).not.toContain(TOKEN);
  expect(calls).toEqual([]);
  await waitForFiniteAnimations(page);
  const { violations } = await new AxeBuilder({ page }).include('#remoff-modal').analyze();
  expect(violations).toEqual([]);
  await page.getByRole('button', { name: 'Stop the emails' }).click();
  await expect(page.locator('#remoff-title')).toHaveText('The emails are off.');
  expect(calls).toEqual([{ action: 'off', token: TOKEN }]);
  await off.getByRole('button', { name: 'Close' }).click();
  await expect(off).toHaveCount(0);
});
