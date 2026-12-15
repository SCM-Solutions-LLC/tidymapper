/* Replays each benchmark plan (already captured, so free) in the real app and
   reconciles the plan with the 3D scene. No network beyond localhost.

     node scripts/bench/viewer-check.mjs <results-dir>
     node scripts/bench/viewer-check.mjs --all <dir-of-plan-fixtures>

   --all replays every *.json in the folder that holds a `rawPlan` (and,
   optionally, its `context`), not only the benchmark's C0x files. A file
   with no `validatedPlan` is put through today's validatePlan first, so the
   replay shows what a user would see now. The setup drawn is the context's
   own (setup.id, spaceType), so an L-shaped or walk-in plan is drawn as one.

   Per plan: every map row has a surface, every planned item has exactly one
   mesh on its own row, nothing floats above or sinks into its surface, and the
   floor row is the lowest surface. Writes <run>.viewer.json and a front-view
   screenshot beside each result. */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const all = process.argv.includes('--all');
const dir = path.resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) || '');
const files = fs.readdirSync(dir).filter((f) => (all ? /\.json$/ : /^C0\d-claude-.*\.json$/).test(f) && !f.includes('.viewer.'));
const { validatePlan } = await import(new URL('../../supabase/functions/_shared/planSchema.js', import.meta.url).href);

const server = spawn('python3', ['-m', 'http.server', '8123'], { cwd: root, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  for (const f of files) {
    const rec = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    let plan = rec.validatedPlan || null;
    if (!plan && rec.rawPlan && all) {
      const v = validatePlan(structuredClone(rec.rawPlan), rec.context || {});
      if (!v.ok) { console.log(f, 'does not validate today:', v.errors.slice(0, 3).join(' | ')); continue; }
      plan = v.value;
    }
    plan = plan || rec.rawPlan;
    const setup = (rec.context && rec.context.setup && rec.context.setup.id) || 'reachin';
    const space = (rec.context && rec.context.spaceType) || 'pantry';
    if (!plan) { console.log(f, 'no plan to replay'); continue; }
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    // Everything off-box is blocked: a replay must not reach Supabase or a CDN.
    await page.route(/^(?!http:\/\/localhost:8123)/, (route) => route.abort());
    const blocked = [];
    page.on('requestfailed', (r) => blocked.push(r.url()));
    await page.goto('http://localhost:8123/index.html');
    await page.waitForFunction(() => typeof window.openViewer3d === 'function', null, { timeout: 15000 })
      .catch(() => { throw new Error('app did not boot; blocked: ' + blocked.slice(0, 5).join(', ')); });
    const out = await page.evaluate(async ({ plan, setup, space }) => {
      const [{ state }, { normalizeAi }] = await Promise.all([import('/js/state.js'), import('/js/plan.js')]);
      Object.assign(state, { space, setup, setupLabel: setup, setupTouched: true, dims: null });
      state.ai = normalizeAi(structuredClone(plan));
      window.__v3dView = null;
      await window.openViewer3d();
      for (let i = 0; i < 120 && !window.__v3dView; i++) await new Promise((r) => setTimeout(r, 50));
      const view = window.__v3dView;
      if (!view) return { error: 'viewer did not open' };
      await new Promise((r) => setTimeout(r, 400));
      const surfaces = (view.surfaces || view.shelves || []).map((s) => ({ index: s.index, kind: s.kind, y: s.y }));
      const items = view.items.map((m) => {
        m.updateMatrixWorld(true);
        const box = new m.position.constructor(); // Vector3
        let minY = Infinity;
        m.traverse((o) => {
          if (!o.geometry) return;
          o.geometry.computeBoundingBox();
          const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
          minY = Math.min(minY, bb.min.y);
        });
        void box;
        return { name: m.userData.name, shelfIndex: m.userData.shelfIndex, flags: m.userData.flags, minY, visible: m.visible };
      });
      const rows = state.ai.map.map((r) => ({ shelfIndex: r.shelfIndex, level: r.level, surface: r.surface,
        items: (r.items || []).map((it) => it.name), safety: r.safety && r.safety.flag }));
      return { surfaces, items, rows, geometry: state.ai.geometry,
        unplacedOrganizers: view.scene.userData.unplacedOrganizerQty || 0,
        mountedElsewhere: (view.scene.userData.mountedElsewhere || []).length };
    }, { plan, setup, space });
    await page.screenshot({ path: path.join(dir, f.replace('.json', '.front.png')) });

    const problems = [];
    if (out.error) problems.push(out.error);
    else {
      const surfIdx = new Set(out.surfaces.map((s) => s.index));
      for (const r of out.rows) {
        if (!surfIdx.has(r.shelfIndex)) problems.push(`row ${r.shelfIndex} "${r.level}" has no 3D surface`);
        const meshes = out.items.filter((m) => m.shelfIndex === r.shelfIndex);
        for (const name of r.items) {
          const n = meshes.filter((m) => m.name === name).length;
          if (n === 0) problems.push(`"${name}" (row ${r.shelfIndex}) has no mesh on its row`);
          if (n > 1) problems.push(`"${name}" (row ${r.shelfIndex}) drawn ${n} times`);
        }
      }
      for (const m of out.items) {
        if (!out.rows.some((r) => r.shelfIndex === m.shelfIndex && r.items.includes(m.name))) problems.push(`mesh "${m.name}" on row ${m.shelfIndex} is not in that plan row`);
        const s = out.surfaces.find((x) => x.index === m.shelfIndex);
        if (s && Number.isFinite(s.y) && Number.isFinite(m.minY) && Math.abs(m.minY - s.y) > 3) {
          problems.push(`"${m.name}" sits ${(m.minY - s.y).toFixed(1)} in off its surface`);
        }
        if (!m.visible) problems.push(`"${m.name}" is hidden`);
      }
      const floorRows = out.rows.filter((r) => r.surface === 'floor');
      const ys = out.surfaces.filter((s) => Number.isFinite(s.y));
      for (const fr of floorRows) {
        const s = out.surfaces.find((x) => x.index === fr.shelfIndex);
        if (s && ys.some((o) => o.y < s.y - 0.5)) problems.push(`floor row ${fr.shelfIndex} is not the lowest surface`);
        if (s && s.y > 3) problems.push(`floor row ${fr.shelfIndex} drawn ${s.y.toFixed(1)} in above the floor (raised board)`);
      }
    }
    const result = { run: f, ok: problems.length === 0, problems, ...out };
    fs.writeFileSync(path.join(dir, f.replace('.json', '.viewer.json')), JSON.stringify(result, null, 2));
    console.log(f, result.ok ? '3D ok' : `3D problems: ${problems.length}`, problems.slice(0, 4).join(' | '));
    await page.close();
  }
} finally {
  await browser.close();
  server.kill();
}
