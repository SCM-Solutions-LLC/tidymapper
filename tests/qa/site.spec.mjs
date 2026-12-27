import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '../e2e/fixtures.mjs';
import { openPlan3d } from '../e2e/helpers.mjs';

/* The QA plan's site-wide cases (the 'Test cases' tab) that a browser can
   judge on its own, at phone, iPad and desktop sizes. Cases that need a real
   inbox, a real phone camera, Safari, a screen reader or the live analysis
   are listed as not automated in the results doc instead.

   Like spaces.spec.mjs, nothing reaches Supabase. */

const LOG = fileURLToPath(new URL('../../qa-results/qa-log.jsonl', import.meta.url));
const PHOTO = fileURLToPath(new URL('../../assets/photos/ex-cab-before.webp', import.meta.url));

async function offline(page) {
  await page.route('**/*.supabase.co/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
}
function watch(page) {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 300)));
  return errors;
}
const sideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const next = (page) => page.locator('#flow-next').click();
const phone = (info) => info.project.name === 'phone';

function qa(id, title, fn) {
  test(`${id} ${title}`, async ({ page }, info) => {
    const f = [];
    await offline(page);
    const errors = watch(page);
    page.on('dialog', (d) => d.accept());
    try {
      await fn({ page, info, f });
    } catch (e) {
      f.push('BLOCKED: ' + String(e.message || e).split('\n')[0].slice(0, 200));
      throw e;
    } finally {
      f.push(...errors.map((e) => 'console: ' + e));
      fs.mkdirSync(fileURLToPath(new URL('../../qa-results/', import.meta.url)), { recursive: true });
      fs.appendFileSync(LOG, JSON.stringify({ id, project: info.project.name, findings: f }) + '\n');
      expect.soft(f, id).toEqual([]);
    }
  });
}

async function startPlanner(page) {
  await page.goto('/index.html?ref=qa');
  await page.locator('#screen-landing .btn-primary').first().click();
  await expect(page.locator('#screen-space')).toHaveClass(/active/);
}
async function toReview(page, space = 'Pantry') {
  await startPlanner(page);
  await page.locator('#space-cards .room-card', { hasText: space }).first().click();
  for (let i = 0; i < 10; i++) await next(page);
  await expect(page.locator('#screen-review')).toHaveClass(/active/);
}
async function buildPlan(page, space) {
  await toReview(page, space);
  await next(page);
  await page.locator('#screen-results.active').waitFor({ timeout: 40_000 });
}

qa('HP-01', 'home page loads', async ({ page, f }) => {
  await page.goto('/index.html?ref=qa');
  const h1 = (await page.locator('#screen-landing h1').first().textContent()).replace(/\s+/g, ' ').trim();
  if (h1 !== 'Photograph the mess. Get a plan for every shelf.') f.push(`Heading reads "${h1}"`);
  const over = await sideScroll(page);
  if (over > 1) f.push(`home scrolls sideways ${over}px`);
});

qa('HP-02', 'top menu', async ({ page, info, f }) => {
  await page.goto('/index.html?ref=qa');
  const open = async () => { if (await page.locator('#nav-toggle').isVisible()) await page.locator('#nav-toggle').click(); };
  await open();
  await page.locator('#site-nav a', { hasText: 'Spaces' }).click();
  await page.waitForTimeout(600);
  const spacesTop = await page.locator('#spaces').evaluate((el) => el.getBoundingClientRect().top);
  if (Math.abs(spacesTop) > 160) f.push(`Spaces link left #spaces ${Math.round(spacesTop)}px from the top`);
  await open();
  await page.locator('#site-nav button', { hasText: 'Products' }).click();
  await expect(page.locator('#prod-search')).toBeVisible();
  await page.goto('/index.html?ref=qa');
  await open();
  const signin = page.locator('#acct-signin');
  await signin.click();
  await expect(page.locator('#auth-modal')).toBeVisible();
  const title = await page.locator('#auth-title').textContent();
  if (!/Save your spaces/.test(title)) f.push(`Sign-in title "${title}"`);
  if (phone(info) && (await sideScroll(page)) > 1) f.push('menu open: page scrolls sideways');
});

qa('HP-03', 'Plan my space opens Step 1 grouped by room', async ({ page, f }) => {
  await startPlanner(page);
  const step = await page.locator('#screen-space .step-num').textContent();
  if (step !== 'Step 1 of 11') f.push(`Step label "${step}"`);
  const cards = await page.locator('#space-cards .room-card').count();
  if (cards !== 10) f.push(`${cards} space cards, expected 10`);
  if (!(await page.locator('#flow-next').isDisabled())) f.push('Continue is enabled before a space is picked (PL-01)');
});

qa('HP-04', 'sample plan', async ({ page, f }) => {
  await page.goto('/index.html?ref=qa');
  await page.getByRole('button', { name: 'View a sample plan' }).first().click();
  await page.locator('#screen-results.active').waitFor({ timeout: 40_000 });
  const by = (await page.locator('#res-byline').textContent()).replace(/\s+/g, ' ');
  if (!/Sample plan · not based on your space/.test(by)) f.push(`Sample byline "${by}"`);
  const t = await page.locator('#toast').textContent();
  if (!/Loaded the sample pantry plan/.test(t)) f.push(`toast "${t}"`);
});

qa('HP-05', 'sample 3D opens and rotates', async ({ page, f }) => {
  await page.goto('/index.html?ref=qa');
  await page.getByRole('button', { name: 'View a sample plan' }).first().click();
  await page.locator('#screen-results.active').waitFor({ timeout: 40_000 });
  await openPlan3d(page);
  const h = await page.locator('#screen-viewer3d h1, #screen-viewer3d h2').first().textContent();
  if (!/standing up/.test(h)) f.push(`3D heading "${h}"`);
  if ((await sideScroll(page)) > 1) f.push('3D page scrolls sideways');
});

qa('HP-06', 'ten space tiles open Step 2 for that space', async ({ page, f }) => {
  await page.goto('/index.html?ref=qa');
  const tiles = page.locator('#spaces a, #spaces button').filter({ hasText: /\S/ });
  const n = await tiles.count();
  const names = await tiles.allTextContents();
  let checked = 0;
  for (let i = 0; i < n; i++) {
    await page.goto('/index.html?ref=qa');
    const t = page.locator('#spaces a, #spaces button').filter({ hasText: /\S/ }).nth(i);
    if (!(await t.isVisible())) continue;
    await t.click();
    const active = await page.locator('.screen.active').getAttribute('id');
    if (active !== 'screen-capture') { f.push(`tile "${names[i].trim()}" opened ${active}`); continue; }
    checked++;
  }
  if (checked < 10) f.push(`only ${checked} tiles opened Step 2 (of ${n} buttons)`);
});

qa('HP-09', 'footer pages', async ({ page, f }) => {
  const pages = { 'privacy.html': 'Privacy policy', 'terms.html': 'Terms of use', 'security.html': 'Security', 'cookies.html': 'Cookies and local storage', 'accessibility.html': 'Accessibility', 'affiliate-disclosure.html': 'Affiliate links' };
  for (const [url, h] of Object.entries(pages)) {
    await page.goto('/' + url);
    const got = (await page.locator('h1').first().textContent()).trim();
    if (got !== h) f.push(`${url} heading "${got}"`);
    if ((await sideScroll(page)) > 1) f.push(`${url} scrolls sideways`);
  }
});

qa('HP-10', '404 page', async ({ page, f }) => {
  await page.goto('/404.html');
  const h = (await page.locator('h1').first().textContent()).trim();
  if (h !== 'That page is not here') f.push(`404 heading "${h}"`);
  const body = await page.locator('body').textContent();
  if (!/Nothing you have saved is affected/i.test(body)) f.push('404 does not say saved plans are safe');
  if (/TidyMap\b(?!per)/.test(body)) f.push('404 still says "TidyMap" (old brand)');
});

qa('PR-01', 'products page, search and filters', async ({ page, f }) => {
  await page.goto('/index.html?ref=qa');
  await page.evaluate(() => window.openProducts());
  await expect(page.locator('#prod-search')).toBeVisible();
  await expect(page.locator('#prod-count')).toHaveText(/\d+ products?/);
  const total = (await page.locator('#prod-count').textContent()).trim();
  await page.fill('#prod-search', 'mop');
  await page.waitForTimeout(300);
  const mop = (await page.locator('#prod-count').textContent()).trim();
  if (!/1 product matching “mop”/.test(mop)) f.push(`search mop count "${mop}"`);
  await page.fill('#prod-search', 'zzzz');
  await page.waitForTimeout(300);
  const none = await page.locator('#prod-groups').textContent();
  if (!/Nothing matches/.test(none)) f.push('nonsense search does not say Nothing matches');
  const show = page.getByRole('button', { name: 'Show everything' });
  if (await show.count()) {
    await show.first().click();
    const back = (await page.locator('#prod-count').textContent()).trim();
    if (back !== total) f.push(`Show everything count "${back}" vs "${total}"`);
  } else f.push('no Show everything button');
  if ((await sideScroll(page)) > 1) f.push('products page scrolls sideways');
});

qa('PL-04', 'out-of-range width', async ({ page, f }) => {
  await startPlanner(page);
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  await next(page); await next(page); await next(page);
  for (const v of ['0', '-3']) {
    await page.fill('#m-num-w', v);
    await page.locator('#m-num-h').focus();
    await page.waitForTimeout(150);
  }
  await page.locator('#m-num-w').evaluate((el) => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
  if ((await sideScroll(page)) > 1) f.push('measure step scrolls sideways after bad input');
  await page.fill('#m-num-w', '40');
  await page.locator('#m-num-h').focus();
  const toast = await page.locator('#toast, #measure-fields').allTextContents();
  if (!toast.join(' ').includes('40 ft is outside what we can plan for, so we used 14′.')) f.push(`no out-of-range message (saw "${toast.join(' ').slice(0, 160)}")`);
});

qa('PL-06', 'photo count limit and wrong file type', async ({ page, f }) => {
  await startPlanner(page);
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  await next(page);
  await page.setInputFiles('#photo-input', Array.from({ length: 8 }, (_, i) => ({ name: `p${i}.webp`, mimeType: 'image/webp', buffer: fs.readFileSync(PHOTO) })));
  await expect(page.locator('#photo-tiles .wz-photo')).toHaveCount(6);
  const t = await page.locator('#toast').textContent();
  if (!/Using the first 6/i.test(t)) f.push(`8-at-once message "${t}"`);
  await page.setInputFiles('#photo-input', [{ name: 'x.webp', mimeType: 'image/webp', buffer: fs.readFileSync(PHOTO) }]);
  const t2 = await page.locator('#toast').textContent();
  if (!/6 photos is plenty\. Remove one to add another\./.test(t2)) f.push(`7th photo message "${t2}"`);
  await page.setInputFiles('#photo-input', [{ name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }]);
  const t3 = await page.locator('#toast').textContent();
  if (!/only accept image files/.test(t3) && !/6 photos is plenty/.test(t3)) f.push(`PDF message "${t3}"`);
});

qa('PL-10', 'household counters and follow-ups', async ({ page, f }) => {
  await startPlanner(page);
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  for (let i = 0; i < 4; i++) await next(page);
  await page.locator('button.wc-btn[data-k="kidCount"][data-d="-1"]').click({ force: true, timeout: 3000 }).catch(() => {});
  if ((await page.locator('#count-kidCount').textContent()) !== '0') f.push('kids went below 0');
  await page.locator('button.wc-btn[data-k="kidCount"][data-d="1"]').click();
  if (!(await page.locator('#kid-ages-block').isVisible())) f.push('kid ages question did not appear');
  await page.locator('button.wc-btn[data-k="petCount"][data-d="1"]').click();
  if (!(await page.locator('#pet-types-block').isVisible())) f.push('pet types question did not appear');
  await page.fill('#household-notes', 'x'.repeat(450));
  const count = await page.locator('#household-notes-count').textContent();
  if (!/^(0 characters left|Character limit reached)/.test(count)) f.push(`notes counter "${count}"`);
});

qa('PL-14', 'review lists answers and defaults, Edit returns to Review', async ({ page, f }) => {
  await toReview(page);
  const rows = await page.locator('#review-rows').textContent();
  if (!/our default, tap Edit to change/.test(rows)) f.push('no "(our default…)" marker on Review');
  if (!/Nothing selected yet/.test(rows)) f.push('no "Nothing selected yet" on Review');
  const edit = page.locator('#review-rows button', { hasText: 'Edit' }).nth(1);
  await edit.click();
  const step = await page.locator('.screen.active .step-num').textContent();
  await next(page);
  if (!(await page.locator('#screen-review').evaluate((el) => el.classList.contains('active')))) f.push(`Continue from ${step} did not return to Review`);
});

qa('PL-16', 'browser back goes one step back', async ({ page, f }) => {
  await startPlanner(page);
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  for (let i = 0; i < 4; i++) await next(page);
  await page.goBack();
  await page.waitForTimeout(300);
  const step = await page.locator('.screen.active .step-num').textContent().catch(() => 'none');
  if (step !== 'Step 4 of 11') f.push(`browser Back from Step 5 landed on "${step}"`);
});

qa('PL-17', 'Start over on the top bar', async ({ page, f }) => {
  await startPlanner(page);
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  await next(page); await next(page);
  const restart = page.locator('.restart:visible, button:visible', { hasText: /^Start over$/ });
  if (!(await restart.count())) { f.push('Start over not visible on Step 3'); return; }
  await restart.first().click();
  await page.waitForTimeout(300);
  const active = await page.locator('.screen.active').getAttribute('id');
  if (!/space|landing/.test(active)) f.push(`Start over landed on ${active}`);
});

qa('PL-18', 'refresh mid-planner keeps the step and answers', async ({ page, f }) => {
  await startPlanner(page);
  await page.locator('#space-cards .room-card', { hasText: 'Closet' }).first().click();
  for (let i = 0; i < 5; i++) await next(page);
  await page.locator('#contents-chips button').first().click();
  await next(page);
  await page.reload();
  await page.waitForTimeout(800);
  const step = await page.locator('.screen.active .step-num').textContent().catch(() => 'none');
  if (step !== 'Step 7 of 11') f.push(`after refresh on Step 7 landed on "${step}"`);
  await page.locator('#flow-back').click().catch(() => {});
  const pressed = await page.locator('#contents-chips button[aria-pressed="true"]').count();
  if (!pressed) f.push('Step 6 answer lost after refresh');
});

qa('PL-19', 'switching space asks first', async ({ page, f }) => {
  let msg = '';
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => { msg = d.message(); d.dismiss(); });
  await startPlanner(page);
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  await next(page); await next(page); await next(page);
  await page.fill('#m-num-w', '5');
  await page.locator('#flow-back').click(); await page.locator('#flow-back').click(); await page.locator('#flow-back').click();
  await page.locator('#space-cards .room-card', { hasText: 'Closet' }).first().click();
  if (!/^Switching to/.test(msg)) f.push(`switch confirm "${msg}"`);
});

qa('RP-02', 'plan page sections, steps, Save & share, checklist', async ({ page, f, info }) => {
  await buildPlan(page, 'Pantry');
  const toc = await page.locator('.report-toc a:visible').allTextContents();
  if (!info.project.name.startsWith('phone') && toc.length < 5) f.push(`TOC links: ${toc.join(', ')}`);
  const steps = page.locator('#res-steps');
  await expect(steps).toBeVisible();
  if ((await sideScroll(page)) > 1) f.push('plan page scrolls sideways');
  const dl = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
  const save = page.getByRole('button', { name: /Save & share|Save and share/ }).first();
  if (await save.count()) {
    await save.click();
    const btn = page.getByRole('button', { name: 'Download checklist' }).first();
    await btn.click();
    const d = await dl;
    if (!d) f.push('Download checklist gave no file');
    else {
      const p = await d.path();
      const txt = fs.readFileSync(p, 'utf8');
      if (/undefined|\[object/.test(txt)) f.push('checklist contains undefined');
    }
  } else f.push('no Save & share button');
});

qa('RP-12', 'Adjust this plan options', async ({ page, f }) => {
  await buildPlan(page, 'Pantry');
  await page.getByRole('button', { name: /Adjust this plan/ }).first().click();
  await page.locator('#screen-customize.active').waitFor();
  // The screen becomes active before its lazy module builds the buttons.
  const options = page.locator('#customize-opts > *');
  await options.first().waitFor({ state: 'visible' });
  const opts = await options.allTextContents();
  if (opts.length !== 8) f.push(`Adjust shows ${opts.length} options without kids, plan says 8: ${opts.map((s) => s.trim()).join(' | ')}`);
});

qa('RP-19', 'Start another space goes to Step 1', async ({ page, f }) => {
  await buildPlan(page, 'Pantry');
  await page.getByRole('button', { name: /Save & share|Save and share/ }).first().click();
  await page.getByRole('button', { name: 'Start another space' }).first().click();
  await page.waitForTimeout(500);
  const active = await page.locator('.screen.active').getAttribute('id');
  if (active !== 'screen-space') f.push(`Start another space went to ${active}`);
});

qa('SH-03', 'shopping list $0 plan', async ({ page, f }) => {
  await buildPlan(page, 'Pantry');
  if (!(await page.locator('#res-upgrades-wrap').isVisible())) { f.push('Optional purchases hidden on a default plan'); return; }
  const btn = page.getByRole('button', { name: /Remove all upgrades|Use \$0 plan instead/ }).first();
  await btn.click();
  const t = await page.locator('#toast').textContent();
  if (!/All upgrades removed\. You’re on the \$0 plan\./.test(t)) f.push(`toast "${t}"`);
});

qa('AU-03', 'sign-in box Escape closes and focus stays inside', async ({ page, f }) => {
  await page.goto('/index.html?ref=qa');
  await page.evaluate(() => window.openAuth());
  await expect(page.locator('#auth-modal')).toBeVisible();
  await page.waitForFunction(() => document.getElementById('auth-modal').contains(document.activeElement));
  for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
  const inside = await page.evaluate(() => document.getElementById('auth-modal').contains(document.activeElement));
  if (!inside) f.push('focus left the sign-in box');
  await page.keyboard.press('Escape');
  if (await page.locator('#auth-modal').isVisible()) f.push('Escape did not close the sign-in box');
});

qa('AU-02', 'bad email message', async ({ page, f }) => {
  await page.goto('/index.html?ref=qa');
  await page.evaluate(() => window.openAuth());
  await page.fill('#auth-email', 'not-an-email');
  await page.locator('#auth-send-btn').click();
  const msg = (await page.locator('#auth-msg').textContent()).trim();
  if (!msg) f.push('no message for a bad email');
});

qa('PRINT', 'Print or save as PDF renders a clean printout', async ({ page, f }) => {
  await buildPlan(page, 'Pantry');
  const btn = page.getByRole('button', { name: /Print or save as PDF/ });
  if (!(await btn.count())) { f.push('no Print or save as PDF button'); return; }
  // Print lays out at paper width, not the screen's: A4 at 96 dpi.
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.emulateMedia({ media: 'print' });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (over > 1) f.push(`printout wider than the page by ${over}px`);
  const hidden = await page.evaluate(() => [...document.querySelectorAll('#res-steps .tname')].filter((e) => e.offsetParent === null).length);
  if (hidden) f.push(`${hidden} step names hidden in print`);
});
