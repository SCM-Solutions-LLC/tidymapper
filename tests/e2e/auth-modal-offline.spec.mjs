import { test, expect } from './fixtures.mjs';

/* The sign-in modal prints what sendCode/verifyCode throw. supabase-js reports
   a request that got no answer with the browser's own fetch text, and the
   modal used to print it verbatim: "Failed to fetch". These run the real
   modal against the real vendored library with the auth routes cut at the
   browser, so what is asserted is the sentence a person actually sees.

   Nothing here reaches the project: every auth route is intercepted. */

const CONNECTION = /could not reach the sign-in service/i;

async function openSignIn(page) {
  await page.goto('/index.html');
  await page.evaluate(() => window.openAuth());
  await expect(page.locator('#auth-modal')).not.toHaveClass(/hide/);
  await page.fill('#auth-email', 'someone@example.com');
}

test('sending the code with no connection is explained, not dumped', async ({ page }) => {
  await page.route('**/auth/v1/**', (route) => route.abort('failed'));
  await openSignIn(page);
  await page.click('#auth-send-btn');
  const msg = page.locator('#auth-msg');
  await expect(msg).toHaveText(CONNECTION);
  await expect(msg).not.toContainText(/failed to fetch|typeerror/i);
  // Still on the email step, with the button back, so the person can retry.
  await expect(page.locator('#auth-step-email')).not.toHaveClass(/hide/);
  await expect(page.locator('#auth-step-code')).toHaveClass(/hide/);
  await expect(page.locator('#auth-send-btn')).toBeEnabled();
});

test('the library failing to load reads the same, and the modal still works', async ({ page }) => {
  // A first visit with no connection: the vendored bundle is a dynamic import
  // that has not been fetched yet, so the failure comes from import() itself.
  await page.route('**/vendor/supabase/**', (route) => route.abort('failed'));
  await openSignIn(page);
  await page.click('#auth-send-btn');
  const msg = page.locator('#auth-msg');
  await expect(msg).toHaveText(CONNECTION);
  await expect(msg).not.toContainText(/dynamically imported|failed to fetch/i);
  await expect(page.locator('#auth-send-btn')).toBeEnabled();
});

test('the service being down is named as the service, not the connection', async ({ page }) => {
  await page.route('**/auth/v1/otp**', (route) => route.fulfill({ status: 503, contentType: 'text/html', body: '<html>Service Unavailable</html>' }));
  await openSignIn(page);
  await page.click('#auth-send-btn');
  const msg = page.locator('#auth-msg');
  await expect(msg).toHaveText(/sign-in is temporarily unavailable/i);
  await expect(msg).not.toContainText(/html|unavailable</i);
});

test('losing the connection between the two steps is explained on the code step', async ({ page }) => {
  await page.route('**/auth/v1/otp**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/auth/v1/verify**', (route) => route.abort('failed'));
  await openSignIn(page);
  await page.click('#auth-send-btn');
  await expect(page.locator('#auth-step-code')).not.toHaveClass(/hide/);
  await page.fill('#auth-code', '12345678');
  await page.click('#auth-verify-btn');
  const msg = page.locator('#auth-msg');
  await expect(msg).toHaveText(CONNECTION);
  await expect(msg).not.toContainText(/failed to fetch/i);
  // The modal stays open on the code step; the code has not been used.
  await expect(page.locator('#auth-modal')).not.toHaveClass(/hide/);
  await expect(page.locator('#auth-verify-btn')).toBeEnabled();
});

test('resend and verification use the submitted address until Change email', async ({ page }) => {
  const sent = [], checked = [];
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  await page.route('**/auth/v1/otp**', async (route) => {
    sent.push(route.request().postDataJSON().email);
    await pending;
    await route.fulfill({ json: {} });
  });
  await page.route('**/auth/v1/verify**', (route) => {
    checked.push(route.request().postDataJSON().email);
    return route.fulfill({ status: 400, json: { message: 'Invalid code' } });
  });
  await openSignIn(page);
  const email = page.locator('#auth-email');
  const code = page.locator('#auth-code');
  await page.click('#auth-send-btn');
  await expect.poll(() => sent).toEqual(['someone@example.com']);
  await expect(email).not.toBeEditable();
  // Also exercise a programmatic change, independent of user editing.
  await email.evaluate((field) => { field.value = 'other@example.com'; });
  release();
  await expect(code).toBeFocused();
  await expect(code).toHaveAccessibleDescription(/someone@example\.com/);
  await code.fill('12345678');
  await page.getByRole('button', { name: 'Resend code' }).click();
  await expect(code).toHaveValue('');
  await code.fill('23456789');
  await code.press('Enter');
  await expect(page.locator('#auth-msg')).toContainText('didn’t match');
  expect(sent).toEqual(['someone@example.com', 'someone@example.com']);
  expect(checked).toEqual(['someone@example.com']);

  await page.getByRole('button', { name: 'Change email' }).click();
  await expect(email).toBeFocused();
  await expect(email).toBeEditable();
  await expect(email).toHaveAccessibleDescription(/Enter your email/);
  await email.fill('new@example.com');
  await email.press('Enter');
  await expect(code).toBeFocused();
  await expect(code).toHaveValue('');
  await expect(code).toHaveAccessibleDescription(/new@example\.com/);
  await code.fill('34567890');
  await code.press('Enter');
  await expect.poll(() => checked).toEqual(['someone@example.com', 'new@example.com']);
});

test('a send that finishes after closing cannot advance a reopened sign-in', async ({ page }) => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  await page.route('**/auth/v1/otp**', async (route) => {
    await pending;
    await route.fulfill({ json: {} });
  });
  await openSignIn(page);
  // Wait for the caller's actual promise, including the UI updates after the response.
  await page.evaluate(() => { window.firstSend = window.sendAuthCode(); });
  await expect(page.locator('#auth-send-btn')).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.click('#acct-signin');
  await expect(page.locator('#auth-email')).toBeEditable();
  await page.fill('#auth-email', 'other@example.com');
  release();
  await page.evaluate(() => window.firstSend);
  await expect(page.locator('#auth-email')).toBeFocused();
  await expect(page.locator('#auth-send-btn')).toBeEnabled();
  await expect(page.locator('#auth-msg')).toBeEmpty();
  await expect(page.locator('#auth-code')).toBeHidden();
});
