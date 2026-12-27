import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '../e2e/fixtures.mjs';
import { ifAsked } from '../e2e/helpers.mjs';
import { SETUP_TYPES } from '../../js/wizard-data.js';
import { SETUP_ARCHETYPE } from '../../js/layout.js';

/* The front-on editor ("Arrange your shelves") in every setup the planner
   offers, at phone, iPad and desktop sizes: what is drawn, a thing added from
   the list, its size, a heavy thing aimed high, a bin and its label, a shelf
   from above, then a save, a reopen and the 3D view and back. The e2e specs
   (wall-view-*.spec.mjs) prove each rule on one or two setups; this walks the
   whole job in all of them. Findings go to the same log as the other cases. */

const LOG = fileURLToPath(new URL('../../qa-results/qa-log.jsonl', import.meta.url));
const SHOTS = fileURLToPath(new URL('../../qa-results/shots/', import.meta.url));
const SETUPS = Object.entries(SETUP_TYPES).flatMap(([space, list]) => list.map((s) => [space, s.id]));

/* The sample plan as the planner makes it: rows fitted to the setup, and the
   setup's usual measurements when nobody measured. */
async function openSpace(page, space, setup) {
  await page.goto('/index.html');
  await page.evaluate(async ([sp, id]) => {
    const [{ scenarioKeyFor, SETUP_DIMS }, { getDemoScenario }, { normalizeAi }, { state }] = await Promise.all([
      import('/js/wizard-data.js'), import('/js/demo-scenarios.js'), import('/js/plan.js'), import('/js/state.js'),
    ]);
    const d = SETUP_DIMS[id];
    state.space = sp; state.setup = id;
    state.dims = { w_in: Math.round(d.w * 12), h_in: Math.round(d.h * 12), d_in: Math.round(d.d * 12), shelves: null, measured: false };
    state.ai = normalizeAi(getDemoScenario(scenarioKeyFor(sp, id), null, { kids: { present: 'no' }, pets: { present: 'no' }, mobility: [] }, null, id));
    await window.openPlanView();
  }, [space, setup]);
  await page.locator('#v3d-wall[data-layout]').waitFor({ state: 'attached', timeout: 20_000 });
  await page.locator('#v3d-wall').scrollIntoViewIfNeeded();
}

const snap = (page) => page.evaluate(() => {
  const v = window.__v3dView, st = document.querySelector('#v3d-wall .wv-stage').getBoundingClientRect();
  return {
    wall: v.wall || '', walls: (v.walls || []).map((w) => w.id),
    surfaces: v.surfaces.map((s) => ({ key: s.key, kind: s.kind, index: s.index, lanes: s.lanes, rack: s.rack ?? null, eye: !!(s.row && s.row.eye) })),
    items: v.items.map((i) => ({ id: i.id, name: i.name, sk: i.sk, own: !!i.own, bin: !!i.container, hidden: !!i.el.hidden })),
    outside: v.items.filter((i) => !i.el.hidden).filter((i) => {
      const r = i.el.getBoundingClientRect();
      return r.width && (r.left < st.left - 4 || r.right > st.right + 4 || r.top < st.top - 4 || r.bottom > st.bottom + 4);
    }).map((i) => i.name),
    full: [...document.querySelectorAll('#v3d-wall .wv-zone')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter((t) => /\bfull\b/i.test(t)),
  };
});

/* Tap a place over a surface, scrolled into the window first. */
async function tapOn(page, key, fx = 0.5, fy = 0.5) {
  await page.evaluate(([k, x, y]) => {
    const at = window.__v3dView.pointOn(k, x, y);
    if (at.y < 120 || at.y > window.innerHeight - 160) window.scrollBy({ top: at.y - window.innerHeight / 2, behavior: 'instant' });
  }, [key, fx, fy]);
  const at = await page.evaluate(([k, x, y]) => window.__v3dView.pointOn(k, x, y), [key, fx, fy]);
  await page.mouse.click(at.x, at.y);
  // Some setups start close to capacity. Confirm the deliberate overfill
  // before trying to operate controls underneath the modal.
  await ifAsked(page);
}

async function addNamed(page, name, key) {
  await page.locator('#v3d-own-btn').click();
  await page.locator('#v3d-own-name').fill(name);
  await page.locator('#v3d-own-form button[type="submit"]').click();
  await tapOn(page, key);
  return page.evaluate((n) => { const i = window.__v3dView.items.filter((q) => q.own && q.name === n).pop(); return i ? { id: i.id, sk: i.sk, index: i.shelfIndex, w: i.nat, h: i.hIn } : null; }, name);
}

for (const [space, setup] of SETUPS) {
  test(`ED ${space} / ${setup}`, async ({ page }, info) => {
    const f = [], errors = [];
    const extra = {};
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 300)); });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 300)));
    await page.route('**/*.supabase.co/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    const wide = async (where) => {
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (over > 1) f.push(`${where}: page scrolls sideways by ${over}px`);
    };
    try {
      await openSpace(page, space, setup);
      const layout = await page.locator('#v3d-wall').getAttribute('data-layout');
      if (layout !== SETUP_ARCHETYPE[setup]) f.push(`opened as ${layout}, expected ${SETUP_ARCHETYPE[setup]}`);
      const first = await snap(page);
      if (first.outside.length) f.push(`drawn outside the frame: ${first.outside.join(', ')}`);
      extra.fullAtStart = first.full;
      if (first.full.length) f.push(`the plan's own arrangement is marked full: ${first.full.join(' / ')}`);
      await wide('editor');
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.locator('#v3d-wall').screenshot({ path: `${SHOTS}editor-${space}-${setup}-${info.project.name}.png` });

      const stands = first.surfaces.filter((s) => s.kind !== 'rod' && s.rack == null);
      if (!stands.length) { f.push('no place here takes a thing'); return; }
      const low = stands[stands.length - 1];

      // 1. A thing from this space's own list.
      await page.locator('#v3d-own-btn').click();
      await wide('add an item');
      const pick = page.locator('#v3d-own-list [data-own-name]').first();
      const name = await pick.getAttribute('data-own-name');
      await pick.click();
      await tapOn(page, low.key);
      let s = await snap(page);
      const added = s.items.find((i) => i.own);
      if (!added) f.push(`"${name}" from the list was not added by a tap on ${low.key}`);

      // 2. Its size.
      if (added) {
        const size = page.locator('#v3d-move [data-move="size"]');
        if (!(await size.isVisible())) f.push('no Size button on an added thing');
        else {
          await size.click();
          await ifAsked(page);
          if ((await size.textContent()) !== 'Size L') f.push(`Size button reads "${await size.textContent()}" after one tap`);
          await size.click();
          await ifAsked(page);
          await size.click();
          await ifAsked(page);
        }
        await wide('move bar');
        await page.locator('#v3d-move [data-move="done"]').click();
      }

      // 3. A heavy thing aimed at the highest place that takes things.
      const eye = stands.find((q) => q.eye), top = stands[0];
      const pan = await addNamed(page, 'Cast iron pan', top.key);
      if (!pan) f.push('a typed "Cast iron pan" was not added');
      else if (eye && top.index < eye.index && pan.index < eye.index) f.push('"Cast iron pan" stayed above eye level');
      if (pan) await page.locator('#v3d-move [data-move="done"]').click();

      // 4. A bin, one thing put in it from the panel, and a label.
      await page.locator('#v3d-bin-btn').click();
      await tapOn(page, low.key);
      const bins = await page.evaluate(() => window.__v3dView.containers());
      if (bins.length !== 1) f.push(`a tap on ${low.key} made ${bins.length} bins`);
      else {
        if (await page.locator('#v3d-bin').isHidden()) f.push('the bin panel did not open for a new bin');
        const near = page.locator('#v3d-bin-near .v3d-bin-chip:not([disabled])').first();
        if (await near.count()) {
          await near.click();
          await ifAsked(page);
          if ((await page.locator('#v3d-bin-in .v3d-bin-chip').count()) !== 1) f.push('a thing tapped into the bin is not listed in it');
        } else extra.binNoRoom = await page.locator('#v3d-bin-near .v3d-bin-chip').allTextContents();
        await page.locator('#v3d-bin-name').fill('QA bin');
        await wide('bin panel');
      }

      // 5. That place from above.
      const tag = page.locator(`#v3d-wall .wv-zone[data-key="${low.key}"]`);
      if (!(await tag.count())) f.push(`${low.key} has no name tag to open it from above`);
      else {
        await tag.first().focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('.wv-top')).toBeVisible();
        const off = await page.evaluate(() => {
          const b = document.querySelector('.wv-top-board').getBoundingClientRect();
          return [...document.querySelectorAll('.wv-topi')].filter((el) => { const r = el.getBoundingClientRect(); return r.width && (r.left < b.left - 3 || r.right > b.right + 3 || r.top < b.top - 3 || r.bottom > b.bottom + 3); }).map((el) => el.getAttribute('aria-label'));
        });
        // An overfull place is allowed and says "full"; only a place with room must hold its things.
        const over = (await snap(page)).full.length > 0;
        if (off.length && over) extra.overfull = off;
        else if (off.length) f.push(`from above, off the shelf: ${off.join(' / ')}`);
        await wide('from above');
        await page.locator('.wv-top').screenshot({ path: `${SHOTS}above-${space}-${setup}-${info.project.name}.png` });
        await page.locator('.wv-top-back').click();
      }
      await page.locator('#v3d-wall').screenshot({ path: `${SHOTS}packed-${space}-${setup}-${info.project.name}.png` });

      // 6. Kept through a save, a reopen, and the 3D view and back.
      const kept = () => page.evaluate(() => { const v = window.__v3dView; return JSON.stringify({ own: v.extras(), bins: v.containers(), at: v.placements().map((p) => [p.itemId, p.shelfIndex, p.spot || '']).sort() }); });
      const before = await kept();
      await page.evaluate(() => { const v = window.__v3dView; if (v._select) v._select(null, false); });
      await page.locator('#v3d-save').click();
      await expect(page.locator('#toast')).toContainText('Arrangement saved');
      await page.locator('#v3d-mode-btn').click();
      await page.locator('#v3d-canvas[data-layout]').waitFor({ state: 'attached', timeout: 30_000 });
      await page.locator('#v3d-mode-btn').click();
      await page.locator('#v3d-wall[data-layout]').waitFor({ state: 'attached', timeout: 20_000 });
      if ((await kept()) !== before) f.push(`3D and back changed the arrangement: ${before} -> ${await kept()}`);
      await page.evaluate(async () => { window.go('results'); await window.openPlanView(); });
      await page.locator('#v3d-wall[data-layout]').waitFor({ state: 'attached', timeout: 20_000 });
      if ((await kept()) !== before) f.push(`a reopen changed the arrangement: ${before} -> ${await kept()}`);
    } catch (e) {
      f.push('BLOCKED: ' + String(e.message || e).split('\n')[0].slice(0, 200));
      throw e;
    } finally {
      f.push(...errors.map((e) => 'console: ' + e));
      fs.mkdirSync(fileURLToPath(new URL('../../qa-results/', import.meta.url)), { recursive: true });
      fs.appendFileSync(LOG, JSON.stringify({ id: `ED-${space}-${setup}`, project: info.project.name, findings: f, extra }) + '\n');
      expect.soft(f, `${space} / ${setup}`).toEqual([]);
    }
  });
}
