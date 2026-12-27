import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '../e2e/fixtures.mjs';
import { openPlan3d } from '../e2e/helpers.mjs';

/* The QA plan's 60 space cases, walked the way the plan tells a person to
   walk them, at phone, iPad and desktop sizes. Expectations come from
   space-cases.json, which scripts/qa/extract-space-cases.py reads out of the
   workbook, so this file holds no second copy of the expected wording.

   Each run is a fresh browser context, so Step 5 starts at the defaults the
   plan assumes (2 adults, 0 kids, no chips): the carry-over that made one
   human run read 95 min instead of 85 cannot happen here.

   Checks are soft: one wrong line does not hide the rest of the case. Every
   case also appends its findings to qa-results/qa-log.jsonl, which
   scripts/qa/summarize.mjs turns into the results table. */

const CASES = JSON.parse(fs.readFileSync(new URL('./space-cases.json', import.meta.url), 'utf8'));
const PHOTO = fileURLToPath(new URL('../../assets/photos/ex-cab-before.webp', import.meta.url));
const LOG = fileURLToPath(new URL('../../qa-results/qa-log.jsonl', import.meta.url));

const norm = (s) => String(s || '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();

/* Every Supabase call answered here: nothing reaches the project, so no
   analysis limit is spent and no telemetry row is written. */
async function offline(page, plan) {
  await page.route('**/*.supabase.co/**', async (route) => {
    const url = route.request().url();
    if (/functions\/v1\/analyze-space/.test(url) && plan.current) {
      await new Promise((r) => setTimeout(r, 2500));
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ plan: plan.current, model: 'qa-mock', requestId: 'qa' }),
      });
    }
    if (/functions\/v1\//.test(url)) return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });
}

function watch(page) {
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 300));
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 300)));
  return errors;
}

async function noSideScroll(page, where, findings) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (over > 1) findings.push(`${where}: page scrolls sideways by ${over}px`);
}

const next = (page) => page.locator('#flow-next').click();
const stepNum = (page) => page.locator('.screen.active .step-num').textContent();
const texts = (page, sel) => page.locator(sel).evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));

async function check(findings, label, actual, expected) {
  const ok = norm(actual) === norm(expected);
  if (!ok) findings.push(`${label}: expected "${expected}", saw "${actual}"`);
  expect.soft(norm(actual), label).toBe(norm(expected));
}

/* Step 1 picks the space, Step 2 takes the photos, Step 3 asks how it is
   built (photos moved ahead of the setup question in PR #286). */
async function openPlanner(page, c, { photos = false } = {}) {
  await page.goto('/index.html?ref=qa');
  await page.locator('#screen-landing .btn-primary').first().click();
  await expect(page.locator('#screen-space')).toHaveClass(/active/);
  await page.locator('#space-cards .room-card', { hasText: c.spaceCard }).first().click();
  await next(page);
  await expect(page.locator('#screen-capture')).toHaveClass(/active/);
  if (photos) {
    await page.setInputFiles('#photo-input', [PHOTO, PHOTO]);
    await expect(page.locator('#photo-tiles .wz-photo')).toHaveCount(2);
  }
  await next(page);
  await expect(page.locator('#screen-setup')).toHaveClass(/active/);
}

/* ---------- the -00 cases: this space asks its own questions ---------- */
async function questionsCase(page, c, f) {
  await openPlanner(page, c);
  const cards = await texts(page, '#setup-cards .wz-setup .ws-ttl');
  await check(f, 'Step 3 cards', cards.join(', '), c.cards);
  await page.locator('#setup-cards .wz-setup').first().click();
  await next(page);
  await next(page); // measure
  const walls = await page.locator('#constraints-block:visible #constraint-chips').getByText('Nothing drilled or mounted').count();
  if (Boolean(walls) !== c.walls) f.push(`Step 5 walls question: expected ${c.walls ? 'shown' : 'hidden'}, it is ${walls ? 'shown' : 'hidden'}`);
  expect.soft(Boolean(walls), 'walls question').toBe(c.walls);
  await next(page);
  const s6 = await texts(page, '#contents-chips button');
  await check(f, 'Step 6 options', s6.join(', '), c.step6);
  await next(page);
  const s7 = await texts(page, '#goal-list .wz-goal');
  await check(f, 'Step 7 options', s7.join(', '), c.step7);
  await page.locator('#flow-back').click();
  await page.locator('#flow-back').click();
  await check(f, 'Back twice lands on', await stepNum(page), 'Step 5 of 11');
  await page.locator('button.wc-btn[data-k="kidCount"][data-d="1"]').click();
  await next(page);
  const s6k = await texts(page, '#contents-chips button');
  const s7kPromise = async () => { await next(page); return texts(page, '#goal-list .wz-goal'); };
  const added6 = s6k.filter((t) => !s6.includes(t));
  if (c.step6Kids) await check(f, 'Step 6 kid option', added6.join(', '), c.step6Kids);
  else if (added6.length) f.push(`Step 6 grew with kids but the plan lists no kid option: ${added6.join(', ')}`);
  const s7k = await s7kPromise();
  const added7 = s7k.filter((t) => !s7.includes(t));
  if (c.step7Kids === 'kids option') {
    if (!added7.some((t) => /kid/i.test(t))) f.push(`Step 7 kid option missing (saw ${added7.join(', ') || 'none added'})`);
  } else if (c.step7Kids) await check(f, 'Step 7 kid option', added7.join(', '), c.step7Kids);
  else if (added7.length) f.push(`Step 7 grew with kids but the plan lists no kid option: ${added7.join(', ')}`);
  return { s6, s7, s6k, s7k };
}

/* ---------- walk a build case to the plan ---------- */
async function buildCase(page, c, f, plan, { photos }) {
  await openPlanner(page, c, { photos });
  await page.locator('#setup-cards .wz-setup', { has: page.locator('.ws-ttl', { hasText: new RegExp(`^${c.setup.replace(/[+]/g, '\\+')}$`) }) }).first().click();
  await noSideScroll(page, 'Step 3', f);
  await next(page);
  if (c.measure) await check(f, 'Step 4 sentence', await page.locator('#measure-summary').textContent(), c.measure);
  await noSideScroll(page, 'Step 4', f);
  await next(page);
  // Step 5
  if (c.kids) await page.locator('button.wc-btn[data-k="kidCount"][data-d="1"]').click();
  if (c.toddler) await page.locator('#kid-age-chips button', { hasText: 'Toddler' }).click();
  if (c.noMount) await page.locator('#constraint-chips button', { hasText: 'Nothing drilled or mounted' }).click();
  await noSideScroll(page, 'Step 5', f);
  await next(page);
  // Step 6
  const cats = c.cats === 'first3'
    ? (await texts(page, '#contents-chips button')).slice(0, 3)
    : c.cats;
  for (const name of cats) {
    const chip = page.locator('#contents-chips button').filter({ hasText: new RegExp(`^${norm(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['’]")}$`) });
    if (!(await chip.count())) { f.push(`Step 6 has no chip "${name}"`); continue; }
    if ((await chip.first().getAttribute('aria-pressed')) !== 'true') await chip.first().click();
  }
  await next(page); await next(page); await next(page); await next(page); await next(page);
  await check(f, 'Review heading', await stepNum(page), 'Step 11 of 11');
  const review = norm((await texts(page, '#review-rows')).join(' '));
  for (const name of cats) if (!review.includes(norm(name))) f.push(`Review does not list "${name}"`);
  await noSideScroll(page, 'Review', f);

  if (photos) {
    plan.current = await page.evaluate(async () => {
      const [{ state }, { getDemoScenario }, { scenarioKeyFor }] = await Promise.all([
        import('/js/state.js'), import('/js/demo-scenarios.js'), import('/js/wizard-data.js')]);
      return getDemoScenario(scenarioKeyFor(state.space, state.setup), null, state.household, null, state.setup);
    });
  }
  await next(page); // Build my plan
  if (photos) {
    await expect.soft(page.locator('#load-steps')).toContainText('usually under 30 seconds', { timeout: 10_000 });
    if (!(await page.locator('#load-steps').textContent()).includes('usually under 30 seconds')) f.push('Loading screen never said "usually under 30 seconds"');
  }
  // A setup-mismatch question may appear; the plan says tap Keep.
  const results = page.locator('#screen-results.active');
  const keep = page.locator('#setup-check button', { hasText: /Keep/ });
  await Promise.race([results.waitFor({ timeout: 60_000 }), keep.waitFor({ timeout: 60_000 }).then(() => keep.click().then(() => f.push('note: setup-mismatch question shown, tapped Keep')))]);
  await results.waitFor({ timeout: 60_000 });
}

async function planChecks(page, c, f, { photos }) {
  if (c.planTitle) await check(f, 'Plan title', await page.locator('#res-title').textContent(), c.planTitle);
  if (c.chipDims) await check(f, 'Size chip', await page.locator('#chip-dims').textContent(), c.chipDims);
  if (c.time) {
    const effort = norm(await page.locator('#chip-effort').textContent());
    if (!effort.includes(c.time)) f.push(`Time chip: expected "${c.time}", saw "${effort}"`);
    expect.soft(effort, 'time chip').toContain(c.time);
  }
  const byline = norm(await page.locator('#res-byline').textContent());
  const want = photos ? 'Personalized plan · based on your photos and selections' : 'Personalized plan · based on your selections';
  await check(f, 'Badge', byline, want);
  const ai = await page.locator('#res-ai-badge').isVisible();
  if (ai !== photos) f.push(`"Analyzed by Claude" badge ${ai ? 'shown' : 'missing'}`);
  expect.soft(ai, 'Analyzed by Claude').toBe(photos);
  await noSideScroll(page, 'Plan', f);
}

async function levels(page) {
  return page.evaluate(async () => (await import('/js/state.js')).state.ai.map.map((m) => m.lv));
}

async function viewerChecks(page, c, f) {
  await openPlan3d(page); // the plan opens the front-on editor first; 3D is its preview
  if (c.shot) {
    fs.mkdirSync(shotDir, { recursive: true });
    await page.waitForTimeout(400);
    await page.screenshot({ path: c.shot });
  }
  const box = await page.locator('#v3d-canvas').boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 20, { steps: 8 });
    await page.mouse.up();
    // At some viewport sizes the center of the canvas is an item. Undo
    // that attempted move before reading the plan or changing tabs.
    const back = page.getByRole('button', { name: 'Put it back', exact: true });
    if (await back.isVisible()) {
      await back.press('Enter');
      await expect(page.locator('#v3d-ask')).toBeHidden();
    }
  }
  if (c.viewLine) await check(f, 'View tab first line', await page.locator('#v3d-zones-h').textContent(), c.viewLine);
  const err = await page.locator('#screen-viewer3d .callout.warn:visible, #v3d-error:visible').count().catch(() => 0);
  if (err) f.push('3D view shows an error message');
  await noSideScroll(page, '3D', f);
  if (c.layout) {
    await page.locator('#v3d-tab-adjust').click();
    const sel = await texts(page, '#v3d-layouts .v3d-chip.sel');
    await check(f, 'Highlighted layout type', sel.join(', '), c.layout);
    await page.locator('#v3d-tab-view').click();
  }
}

const shotDir = fileURLToPath(new URL('../../qa-results/shots/', import.meta.url));

for (const c of CASES) {
  test(`${c.id} ${c.space} ${c.setup}`, async ({ page }, info) => {
    const f = [];
    const plan = { current: null };
    await offline(page, plan);
    const errors = watch(page);
    const extra = {};
    try {
      if (/-00$/.test(c.id)) {
        Object.assign(extra, await questionsCase(page, c, f));
      } else if (/-B\d$/.test(c.id)) {
        await buildCase(page, c, f, plan, { photos: false });
        await behaviourCase(page, c, f, extra);
      } else {
        await buildCase(page, c, f, plan, { photos: c.photos });
        await planChecks(page, c, f, { photos: c.photos });
        extra.levels = await levels(page);
        if (c.levels && !c.photos) await check(f, "'Where things go' levels", extra.levels.join(', '), c.levels);
        await viewerChecks(page, { ...c, shot: `${shotDir}${c.id}-${info.project.name}.png` }, f);
      }
    } catch (e) {
      f.push('BLOCKED: ' + String(e.message || e).split('\n')[0].slice(0, 200));
      throw e;
    } finally {
      if (errors.length) f.push(...errors.map((e) => 'console: ' + e));
      fs.mkdirSync(fileURLToPath(new URL('../../qa-results/', import.meta.url)), { recursive: true });
      fs.appendFileSync(LOG, JSON.stringify({ id: c.id, project: info.project.name, findings: f, extra }) + '\n');
      expect.soft(errors, 'console errors').toEqual([]);
    }
  });
}

/* ---------- the -B cases: one behaviour each ---------- */
async function safetyNotes(page) {
  return texts(page, '#res-safety-notes');
}
async function mapRows(page) {
  return page.evaluate(async () => (await import('/js/state.js')).state.ai.map.map((m) => ({
    lv: m.lv, items: (m.items || []).map((i) => ({ name: i.name, flags: i.flags || [] })),
  })));
}
function hasNote(notes, text, f, label) {
  const all = norm(notes.join(' '));
  const ok = all.includes(norm(text));
  // Same note, worded differently from the plan: a wording fix for the plan.
  const near = !ok && all.includes(norm(text).slice(0, 40));
  if (near) f.push(`plan wording: ${label} note reads differently from "${text}"`);
  else if (!ok) f.push(`${label}: safety notes lack "${text}"`);
  expect.soft(ok || near, label).toBe(true);
}
const rowWith = (rows, re) => rows.filter((r) => r.items.some((i) => re.test(i.name)));

async function behaviourCase(page, c, f, extra) {
  const notes = await safetyNotes(page);
  const rows = await mapRows(page);
  extra.notes = notes; extra.rows = rows.map((r) => `${r.lv}: ${r.items.map((i) => i.name + (i.flags.length ? ` [${i.flags.join('/')}]` : '')).join('; ')}`);
  switch (c.id) {
    case 'SC-PAN-B1': {
      hasNote(notes, 'based on what you told us about kids', f, 'kids notes');
      hasNote(notes, 'Kid snacks live on the lower shelf so small hands can reach them without climbing.', f, 'kid snacks note');
      const r = rowWith(rows, /kid/i);
      if (!r.some((x) => /lower/i.test(x.lv))) f.push(`Kids' snacks not on Lower shelf (on ${r.map((x) => x.lv).join(', ') || 'no row'})`);
      const tag = await page.locator('#res-map .shelf', { hasText: /Kid/i }).filter({ hasText: /kid safe/i }).count();
      if (!tag) f.push("No 'kid safe' tag on the Kids' snacks row");
      break;
    }
    case 'SC-PAN-B2': {
      const box = page.locator('#res-spotted');
      await expect.soft(box.locator('#res-spotted-h')).toHaveText('Not in your list');
      await expect.soft(box.locator('.spotted-sub')).toHaveText('Your answers left these out. Tap one to put it back in the plan.');
      const chip = box.locator('.spot-chip', { hasText: 'Canned goods' }).first();
      if (!(await chip.count())) { f.push("No '+ Canned goods' chip under Not in your list"); break; }
      await chip.click();
      const after = await mapRows(page);
      if (!rowWith(after, /canned/i).length) f.push('Canned goods was not put into a zone');
      const still = await box.locator('.spot-chip', { hasText: '+ Canned goods' }).count();
      const pressed = await box.locator('.spot-chip', { hasText: 'Canned goods' }).first().getAttribute('aria-pressed').catch(() => null);
      extra.chipAfter = still ? 'still +' : (pressed === 'true' ? 'turned into a ✓ chip' : 'gone');
      if (still) f.push('The + chip did not change after tapping');
      else if (pressed === 'true') f.push('plan wording: chip turns into "✓ Canned goods" instead of going away');
      break;
    }
    case 'SC-CAB-B1': {
      const plan = norm((await texts(page, '#screen-results')).join(' '));
      const door = plan.match(/[^.]*\b(door rack|door hooks?|on the door|over-the-door)\b[^.]*/i);
      if (door) f.push(`Plan mentions a door: "${door[0].trim().slice(0, 140)}"`);
      await viewerChecks(page, { viewLine: null, layout: 'Shelves' }, f);
      const z = norm(await page.locator('#v3d-zones-h').textContent());
      extra.viewLine = z;
      if (/door/i.test(z)) f.push(`3D zone line mentions a door: ${z}`);
      break;
    }
    case 'SC-DRW-B1':
      hasNote(notes, 'Sharp tools live together in the second drawer.', f, 'sharps');
      hasNote(notes, 'The bottom drawer holds only unbreakable items.', f, 'unbreakable');
      break;
    case 'SC-FRG-B1': {
      hasNote(notes, 'Raw meat always below ready-to-eat food.', f, 'raw meat');
      const lvls = rows.map((r) => r.lv);
      const meat = rows.findIndex((r) => r.items.some((i) => /raw meat/i.test(i.name)));
      const left = rows.findIndex((r) => r.items.some((i) => /leftover/i.test(i.name)));
      if (meat < 0) f.push('Raw meat is in no zone');
      else if (!/lowest/i.test(lvls[meat])) f.push(`Raw meat is on "${lvls[meat]}", not the lowest shelf`);
      if (meat >= 0 && left >= 0 && meat < left) f.push('Raw meat is above leftovers');
      const frozen = rowWith(rows, /frozen meal/i);
      if (!frozen.some((r) => /freezer/i.test(r.lv))) f.push(`Frozen meals not in Freezer (on ${frozen.map((r) => r.lv).join(', ')})`);
      await viewerChecks(page, { viewLine: null, layout: 'Fridge' }, f);
      extra.viewLine = norm(await page.locator('#v3d-zones-h').textContent());
      break;
    }
    case 'SC-CLO-B1': {
      await viewerChecks(page, { viewLine: null, layout: null }, f);
      /* Done from the keyboard (3D-09's keys), which carries an item surface
         by surface through the same drop rules a drag uses. */
      const live = () => page.locator('#v3d-live').textContent();
      const kinds = await page.evaluate(() => window.__v3dView.items.map((m) => m.userData.kind));
      const rodIdx = await page.evaluate(() => window.__v3dView.surfaces.filter((s) => s.kind === 'rod').map((s) => s.index));
      if (rodIdx.length < 2) { f.push(`wardrobe drawing has ${rodIdx.length} rods`); break; }
      await page.locator('#v3d-canvas').focus();
      const carryTo = async (wantKind, avoidRod) => {
        for (let i = 0; i < kinds.length + 1; i++) {
          await page.keyboard.press('ArrowRight');
          const name = /^(.+?), on /.exec(await live())?.[1];
          const k = await page.evaluate((n) => window.__v3dView.items.find((m) => m.userData.name === n)?.userData.kind, name);
          const onRod = await page.evaluate((n) => { const v = window.__v3dView; const m = v.items.find((x) => x.userData.name === n); return v.surfaces.find((s2) => s2.index === m.userData.shelfIndex)?.kind === 'rod' ? m.userData.shelfIndex : null; }, name);
          if ((wantKind === 'garment') === (k === 'garment') && (avoidRod == null || onRod !== null)) return { name, onRod };
        }
        return null;
      };
      const folded = await carryTo('other', null);
      if (!folded) { f.push('no non-hanging item to try on a rod'); break; }
      await page.keyboard.press('Space');
      for (let i = 0; i < 8 && !/rod/i.test(await live()); i++) await page.keyboard.press('ArrowUp');
      for (let i = 0; i < 8 && !/rod/i.test(await live()); i++) await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Space');
      const toastText = norm(await page.locator('#toast').textContent());
      const want = `“${folded.name}” doesn’t hang on a rod, so it went back where it was.`;
      extra.rodToast = toastText;
      if (toastText !== norm(want)) f.push(`folded item on a rod: toast "${toastText}", expected "${want}"`);
      const hanging = await carryTo('garment', 'rod');
      if (!hanging) { f.push('no hanging item on a rod'); break; }
      await page.keyboard.press('Space');
      const other = rodIdx.find((r) => r !== hanging.onRod);
      for (let i = 0; i < 8; i++) {
        const at = await page.evaluate((n) => window.__v3dView.items.find((m) => m.userData.name === n).userData.shelfIndex, hanging.name);
        if (at === other) break;
        await page.keyboard.press(at > other ? 'ArrowUp' : 'ArrowDown');
      }
      await page.keyboard.press('Space');
      const said = await live();
      extra.hangLive = said;
      if (!/^Put down /.test(said)) f.push(`hanging item to the other rod: "${said}"`);
      break;
    }
    case 'SC-CLO-B2': {
      const tabs = await texts(page, '#res-wall-tabs [role=tab]');
      await check(f, 'Wall tabs', tabs.join(', '), 'Left wall, Back wall, Right wall, Floor');
      await viewerChecks(page, { viewLine: '6 zones on 3 walls', layout: null }, f);
      break;
    }
    case 'SC-DRS-B1':
      await check(f, 'Levels', rows.map((r) => r.lv).join(', '), 'Front bay, Back bay');
      await viewerChecks(page, { viewLine: '2 zones, one per bay', layout: 'Under-bed drawers' }, f);
      break;
    case 'SC-VAN-B1': {
      // The workbook says "on the highest level"; under a sink that was untrue (12-23).
      hasNote(notes, 'Cleaning chemicals live in one caddy, behind a latch if small kids are in the house.', f, 'chemicals');
      const r = rowWith(rows, /cleaning/i);
      if (!r.some((x) => x.lv === 'Cabinet: upper zone')) f.push(`Cleaning supplies on ${r.map((x) => x.lv).join(', ') || 'no row'}, not Cabinet: upper zone`);
      const tag = await page.locator('#res-map .shelf', { hasText: /Cleaning/i }).filter({ hasText: /lock or latch/i }).count();
      if (!tag) f.push("No 'lock or latch' tag on the cleaning row");
      break;
    }
    case 'SC-LIN-B1': {
      // The case ticks cleaners, which go up out of reach, so since 12-23 the
      // note says how they share that shelf instead of "only soft items".
      hasNote(notes, 'Cleaners and medicine share the top shelf with the soft things. Keep them in a lidded bin at one end, so pulling a blanket down never brings a bottle with it.', f, 'overhead');
      const top = rows[0];
      if (top && top.items.some((i) => /jar|tool/i.test(i.name))) f.push(`Top shelf holds ${top.items.map((i) => i.name).join(', ')}`);
      break;
    }
    case 'SC-GAR-B1': {
      hasNote(notes, 'All chemicals, paint, and solvents are on the top shelf, out of reach for children and pets.', f, 'chemicals top');
      const r = rowWith(rows, /paint|chemical/i);
      if (!r.some((x) => /^top shelf$/i.test(x.lv))) f.push(`Paint & chemicals on ${r.map((x) => x.lv).join(', ')}, not Top shelf`);
      break;
    }
    case 'SC-GAR-B2': {
      hasNote(notes, 'Nothing heavy, sharp, or chemical goes on the overhead rack.', f, 'rack');
      const r = rowWith(rows, /paint|chemical/i);
      if (r.length) f.push(`Paint & chemicals placed on ${r.map((x) => x.lv).join(', ')} of the overhead rack`);
      break;
    }
    case 'SC-WRK-B1': {
      const lv = rows.map((r) => r.lv);
      if (!lv.includes('Pegboard wall')) f.push(`No 'Pegboard wall' zone (${lv.join(', ')})`);
      const steps = norm((await texts(page, '#res-steps .tname')).join(' | '));
      const drill = steps.match(/[^|]*\b(drill|mount|hang (new )?(hooks?|racks?)|install)\b[^|]*/i);
      if (drill) f.push(`A step says to drill/mount: "${drill[0].trim()}"`);
      const prods = norm((await texts(page, '#res-upgrades .pname')).join(' | '));
      if (/hook rack|door rack|over-the-door/i.test(prods)) f.push(`Optional purchases include a rack: ${prods}`);
      extra.products = prods;
      break;
    }
    default:
      f.push('no automated check for this case');
  }
}
