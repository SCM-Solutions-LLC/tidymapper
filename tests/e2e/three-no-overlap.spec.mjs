import { test, expect } from './fixtures.mjs';

/* Every organizer a plan bought used to be drawn centred on its shelf, so two
   bins, a riser and the jars beside them shared one spot and went through
   each other. That, more than the crude boxes, is what made the drawing look
   wrong (Saawan, 12-24: "clunkiness of the viewer"). Each thing now has its
   own stretch of shelf. This checks it in all 37 setups. */

test('in every setup, nothing on a shelf is drawn through anything else', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/index.html');
  const { clashes, setups, organizers } = await page.evaluate(async () => {
    const [{ SETUP_TYPES, scenarioKeyFor }, { resolveLayout }, { getDemoScenario }, { normalizeAi }, { state }, { buildScene }, { surfaceOffsetForPoint }] = await Promise.all([
      import('/js/wizard-data.js'), import('/js/layout.js'), import('/js/demo-scenarios.js'),
      import('/js/plan.js'), import('/js/state.js'), import('/js/three/scene.js'), import('/js/three/surfaceMath.js'),
    ]);
    state.dims = null;
    const clashes = [];
    let setups = 0, organizers = 0;
    for (const [space, list] of Object.entries(SETUP_TYPES)) {
      for (const setup of list) {
        const ai = normalizeAi(getDemoScenario(scenarioKeyFor(space, setup.id), null, { kids: { present: 'no' }, pets: { present: 'no' }, mobility: [] }, null, setup.id));
        const layout = resolveLayout({ ai, setup: setup.id, scenarioKey: space, map: ai.map });
        const canvas = document.createElement('canvas');
        canvas.style.cssText = 'position:fixed;left:0;top:0;width:352px;height:450px';
        document.body.appendChild(canvas);
        const view = buildScene({
          geometry: ai.geometry, map: ai.map, placements: [], canvas, layout, environment: false,
          organizerPlan: { space, styles: [], prefs: [], productNeeds: ai.productNeeds, existingText: '' },
        });
        setups += 1;
        for (const surface of view.surfaces) {
          const groups = view.items.filter((m) => m.userData.shelfIndex === surface.index).map((m) => {
            const org = m.userData.organizer;
            if (org) organizers += 1;
            const box = (o) => {
              const u = surfaceOffsetForPoint(o.position, surface);
              return { l: u - o.scale.x / 2, r: u + o.scale.x / 2, b: o.position.y - o.scale.y / 2, t: o.position.y + o.scale.y / 2 };
            };
            const drawn = (o) => [o, ...(o.userData.displayCopies || [])].filter((c) => c.visible);
            return { name: m.userData.name, type: org && org.userData.type, parts: [...drawn(m), ...(org ? drawn(org) : [])].map(box) };
          });
          groups.forEach((a, i) => groups.slice(i + 1).forEach((b) => {
            let worst = 0;
            // A thing may stand on or under a riser, so a riser's own box is open.
            for (const p of a.parts) for (const q of b.parts) {
              const across = Math.min(p.r, q.r) - Math.max(p.l, q.l);
              const up = Math.min(p.t, q.t) - Math.max(p.b, q.b);
              worst = Math.max(worst, Math.min(across, up));
            }
            if (worst > 0.35) clashes.push(`${space}/${setup.id} ${surface.index}: ${a.name} (${a.type}) and ${b.name} (${b.type}) by ${worst.toFixed(1)}in`);
          }));
        }
        view.dispose();
        canvas.remove();
      }
    }
    return { clashes, setups, organizers };
  });
  expect(setups).toBe(37);
  expect(organizers).toBeGreaterThan(40);
  expect(clashes).toEqual([]);
});
