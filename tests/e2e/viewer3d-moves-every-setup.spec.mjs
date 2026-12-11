import { test, expect } from 'playwright/test';

/* "Does the 3D viewer work for all areas, not just cabinets?" (Saawan, 12-11.)
   The touch moves, the move bar and the organizer pick were written against
   the sample pantry cabinet. This walks all 37 setups, the way
   three-setup-matrix does, and makes the same three moves in each at a
   phone's canvas size: a tap chooses an item, the bar's steps move one, and
   a drag carries a chosen item to another surface. A press on an organizer
   picks up its item wherever the setup draws one. */

test('in every setup a tap chooses an item, the bar moves one and a drag carries one', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/index.html');
  const results = await page.evaluate(async () => {
    const [{ SETUP_TYPES, scenarioKeyFor }, { resolveLayout }, { getDemoScenario }, { normalizeAi }, { state }, { buildScene }, { attachDrag }, THREE] = await Promise.all([
      import('/js/wizard-data.js'), import('/js/layout.js'), import('/js/demo-scenarios.js'),
      import('/js/plan.js'), import('/js/state.js'), import('/js/three/scene.js'),
      import('/js/three/interact.js'), import('three'),
    ]);
    state.dims = null;
    const out = [];
    for (const [space, setups] of Object.entries(SETUP_TYPES)) {
      for (const setup of setups) {
        const ai = normalizeAi(getDemoScenario(scenarioKeyFor(space, setup.id), null, { kids: { present: 'no' }, pets: { present: 'no' }, mobility: [] }, null));
        const layout = resolveLayout({ ai, setup: setup.id, scenarioKey: space, map: ai.map });
        const canvas = document.createElement('canvas');
        canvas.style.cssText = 'position:fixed;left:0;top:0;width:352px;height:450px;z-index:9999';
        document.body.appendChild(canvas);
        const view = buildScene({
          geometry: ai.geometry, map: ai.map, placements: [], canvas, layout, environment: false,
          organizerPlan: { space, styles: [], prefs: [], productNeeds: ai.productNeeds, existingText: '' },
        });
        view.setSize();
        // The synthetic pointers below have no real id to capture; the camera is not under test.
        view.controls.enabled = false;
        let selected = null;
        const detach = attachDrag(view, { onSelect: (item) => { selected = item; } });
        const rect = canvas.getBoundingClientRect();
        const screen = (v3) => {
          const p = v3.clone().project(view.camera);
          return { x: rect.left + (p.x + 1) / 2 * rect.width, y: rect.top + (1 - p.y) / 2 * rect.height, z: p.z };
        };
        let id = 1;
        const fire = (type, at, pointerType = 'touch', pid = id) => canvas.dispatchEvent(new PointerEvent(type, {
          pointerId: pid, pointerType, clientX: at.x, clientY: at.y, bubbles: true, isPrimary: true,
        }));
        const tap = (at) => { id++; fire('pointerdown', at); fire('pointerup', at); };
        const onCanvas = (at) => at.z < 1 && at.x > rect.left && at.x < rect.right && at.y > rect.top && at.y < rect.bottom;

        // 1. A tap on each item's centre chooses an item (that one, or one in front of it).
        let chose = 0, choseExact = 0, visible = 0;
        for (const item of view.items) {
          const at = screen(item.position);
          if (!onCanvas(at)) continue;
          visible++;
          detach.clearSelection();
          selected = null;
          tap(at);
          if (selected) chose++;
          if (selected === item) choseExact++;
        }

        // 2. The move bar: some item can take a step somewhere.
        let stepped = false;
        for (const item of view.items) {
          const at = screen(item.position);
          if (!onCanvas(at)) continue;
          detach.clearSelection(); selected = null;
          tap(at);
          if (!selected) continue;
          const was = [selected.userData.shelfIndex, selected.userData.slot];
          for (const [ds, dl] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            if (detach.moveSelected(ds, dl)) break;
          }
          if (selected.userData.shelfIndex !== was[0] || selected.userData.slot !== was[1]) { stepped = true; break; }
        }

        // 3. A touch drag: a chosen item carried to another surface it can see.
        let dragged = false;
        const surfaces = view.surfaces || view.shelves;
        outer:
        for (const item of view.items) {
          const from = screen(item.position);
          if (!onCanvas(from)) continue;
          detach.clearSelection(); selected = null;
          tap(from);
          if (!selected) continue;
          const carried = selected;
          for (const s of surfaces) {
            if (s.index === carried.userData.shelfIndex) continue;
            const to = screen(s.hitbox.getWorldPosition(new THREE.Vector3()));
            if (!onCanvas(to)) continue;
            const start = screen(carried.position);
            id++;
            fire('pointerdown', start);
            for (let i = 1; i <= 8; i++) fire('pointermove', { x: start.x + (to.x - start.x) * i / 8, y: start.y + (to.y - start.y) * i / 8 });
            fire('pointerup', to);
            if (carried.userData.shelfIndex !== item.userData.shelfIndex || carried.userData.shelfIndex === s.index) {
              if (carried.userData.shelfIndex === s.index) { dragged = true; break outer; }
            }
            detach.clearSelection(); selected = null;
            tap(screen(carried.position));
            if (selected !== carried) break;
          }
        }

        // 4. Organizers: a press on one that is not behind an item picks up its item.
        const ray = new THREE.Raycaster();
        const hosts = view.items.filter((m) => m.userData.organizer);
        let organizerPicks = 0, organizersTried = 0;
        for (const host of hosts) {
          const org = host.userData.organizer;
          const box = new THREE.Box3().setFromObject(org);
          if (box.isEmpty()) continue;
          let point = null;
          for (let fy = 0.05; fy < 1 && !point; fy += 0.15) for (let fx = 0.05; fx < 1 && !point; fx += 0.1) {
            const p = new THREE.Vector3(box.min.x + (box.max.x - box.min.x) * fx, box.min.y + (box.max.y - box.min.y) * fy, (box.min.z + box.max.z) / 2).project(view.camera);
            ray.setFromCamera(new THREE.Vector2(p.x, p.y), view.camera);
            if (ray.intersectObjects(view.items, false).length) continue;
            if (!ray.intersectObject(org, true).length) continue;
            point = { x: rect.left + (p.x + 1) / 2 * rect.width, y: rect.top + (1 - p.y) / 2 * rect.height, z: p.z };
          }
          if (!point || !onCanvas(point)) continue;
          organizersTried++;
          detach.clearSelection(); selected = null;
          id++;
          fire('pointerdown', point, 'mouse'); fire('pointerup', point, 'mouse');
          if (selected && selected.userData.organizer) organizerPicks++;
        }

        // 5. The labels switch.
        view.setZoneLabels(false);
        const labelsOff = view.zoneLabelsOn() === false;
        view.setZoneLabels(true);

        out.push({ key: `${space}/${setup.id}`, layout: layout.type, items: view.items.length, visible, chose, choseExact,
          stepped, dragged, organizersTried, organizerPicks, labelsOff });
        detach();
        view.dispose();
        view.renderer.forceContextLoss();
        canvas.remove();
      }
    }
    return out;
  });

  expect(results).toHaveLength(37);
  for (const r of results) {
    expect(r.visible, `${r.key}: no item on screen`).toBeGreaterThan(0);
    expect(r.chose, `${r.key}: a tap on an item chose nothing`).toBe(r.visible);
    expect(r.stepped, `${r.key}: the move bar moved nothing`).toBe(true);
    expect(r.dragged, `${r.key}: no chosen item could be dragged to another surface`).toBe(true);
    expect(r.organizerPicks, `${r.key}: a press on an organizer picked nothing up`).toBe(r.organizersTried);
    expect(r.labelsOff, `${r.key}: labels did not hide`).toBe(true);
  }
});
