import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wallParts, PART_LAYOUTS } from '../js/wallParts.js';
import { wallViewFits } from '../js/wallView.js';
import { evenShelfFracs } from '../js/three/viewerOptions.js';
import { boardYsFromFracs, gapsAboveFor } from '../js/three/roomBoards.js';

/* js/wallParts.js: where the wall view puts the rows of a unit that is not
   plain shelves. Each layout follows its 3D builder, so the numbers here are
   the ones js/three/layouts/drawer-bank.js and under-bed.js draw with. */

const T = 0.75;
function geo(W, H, D, rows) {
  const shelfYs = boardYsFromFracs(evenShelfFracs(rows.length), H);
  return { W, H, D, T, NSH: rows.length, shelfYs, gapAbove: gapsAboveFor(shelfYs, H),
    rowsByShelf: new Map(rows.map((row, i) => [i, { shelfIndex: i, ...row }])) };
}

test('a dresser is a top that things stand on, over a stack of drawers that do not overlap', () => {
  const g = geo(48, 36, 18, [{ surface: 'worktop' }, { surface: 'drawer' }, { surface: 'drawer' }, { surface: 'drawer' }]);
  const p = wallParts('drawer-bank', g);
  assert.equal(p.look, 'drawers');
  assert.equal(p.worktop, true);
  assert.deepEqual(p.slots.map((s) => [s.index, s.kind, s.part]), [[0, 'shelf', 'worktop'], [1, 'drawer', 'drawer'], [2, 'drawer', 'drawer'], [3, 'drawer', 'drawer']]);
  // Things on the top stand on the unit's top, with room over them that the drawing has to leave.
  assert.equal(p.slots[0].y, 36);
  assert.ok(p.top >= 36 + p.slots[0].gap);
  // One front per drawer, each inside the body, none reaching into the one above it.
  assert.equal(p.fronts.length, 3);
  const fronts = p.fronts.slice().sort((a, b) => b.y - a.y);
  fronts.forEach((f, k) => {
    assert.ok(f.y >= 0 && f.y + f.h <= 36, `front ${k} is inside the body`);
    if (k) assert.ok(f.y + f.h <= fronts[k - 1].y + 0.01, `front ${k} stops under the one above`);
    assert.ok(f.w < 48 && f.w > 40);
  });
  // A drawer's things have the box to stand in: its floor, and its height less a little.
  p.slots.slice(1).forEach((s, k) => {
    const f = p.fronts[k];
    assert.ok(s.y >= f.y && s.y + s.gap <= f.y + f.h + 0.01);
    assert.ok(s.gap >= f.h - 1);
    assert.equal(s.depth, 18 - T - 1);
  });
});

test('a bank whose first row is a drawer has no top, and a tool chest is drawn as one', () => {
  const rows = [{ surface: 'drawer' }, { surface: 'drawer' }, { surface: 'drawer' }];
  const p = wallParts('drawer-bank', geo(24, 30, 20, rows));
  assert.equal(p.worktop, false);
  assert.equal(p.top, 30);
  assert.deepEqual(p.slots.map((s) => s.kind), ['drawer', 'drawer', 'drawer']);
  assert.equal(p.fronts.length, 3);
  assert.equal(wallParts('drawer-bank', { ...geo(24, 30, 20, rows), setup: 'toolchest' }).look, 'chest');
  // One row alone is a drawer, never a top with nothing under it.
  assert.equal(wallParts('drawer-bank', geo(24, 8, 20, [{}])).worktop, false);
});

test('a bed has its drawers side by side under the mattress, one bay per row, all one height', () => {
  const p = wallParts('under-bed', geo(60, 14, 40, [{}, {}, {}]));
  assert.equal(p.look, 'bed');
  assert.equal(p.slots.length, 3);
  const xs = p.slots.map((s) => s.x);
  assert.deepEqual(xs, [-20, 0, 20]);
  assert.equal(new Set(p.slots.map((s) => s.y)).size, 1);
  assert.equal(new Set(p.slots.map((s) => s.gap)).size, 1);
  p.slots.forEach((s, k) => {
    assert.equal(s.kind, 'drawer');
    // Each bay keeps to its third of the bed.
    assert.ok(s.x - s.length / 2 >= -30 + k * 20 && s.x + s.length / 2 <= -30 + (k + 1) * 20);
    assert.ok(s.y + s.gap <= p.body.y1);
    assert.equal(s.depth, 38);
  });
  assert.ok(p.mattress.y0 >= p.body.y1 - 0.01 && p.top === p.mattress.y1);
});

/* The rows below are the ones js/setupStructure.js gives each setup. */
function geoFor(W, H, D, rows, setup) { return { ...geo(W, H, D, rows), setup }; }
const byIndex = (p) => new Map(p.slots.map((s) => [s.index, s]));
const span = (s) => [s.x - s.length / 2, s.x + s.length / 2];

test('a closet has one rod: its rows hang side by side from it, with a shelf above and the floor under', () => {
  const rows = [{ surface: 'shelf' }, { surface: 'rod' }, { surface: 'rod' }, { surface: 'floor' }];
  const p = wallParts('closet-rod', geoFor(48, 84, 24, rows, 'wardrobe'));
  const s = byIndex(p);
  assert.equal(p.look, 'closet');
  assert.deepEqual(p.slots.map((x) => [x.index, x.kind]).sort((a, b) => a[0] - b[0]), [[0, 'shelf'], [1, 'rod'], [2, 'rod'], [3, 'shelf']]);
  // One rod, and both rows hang from it at the same height.
  assert.equal(p.rods.length, 1);
  assert.equal(s.get(1).rodY, p.rods[0].y);
  assert.equal(s.get(2).rodY, p.rods[0].y);
  // Side by side, not one over the other (the 3D closet stacks them).
  assert.ok(span(s.get(1))[1] <= span(s.get(2))[0] + 0.01);
  assert.ok(span(s.get(1))[0] >= p.rods[0].x0 - 0.01 && span(s.get(2))[1] <= p.rods[0].x1 + 0.01);
  // Clothes hang down from the rod into their stretch, clear of the floor's things.
  for (const k of [1, 2]) {
    assert.ok(Math.abs(s.get(k).y + s.get(k).gap - s.get(k).rodY) < 0.01);
    assert.ok(s.get(k).y >= s.get(3).y + s.get(3).gap - 0.01, 'the rod stretch starts above the floor zone');
  }
  // The shelf is over the rod and inside the closet.
  assert.ok(s.get(0).y > p.rods[0].y && s.get(0).y + s.get(0).gap <= 84 + 0.01);
  assert.equal(s.get(3).part, 'floor');
  assert.equal(p.fronts.length, 0);
});

test('a built-in closet keeps its shelf column, its drawers and its rod apart', () => {
  const rows = [{ surface: 'shelf' }, { surface: 'rod' }, { surface: 'shelf' }, { surface: 'drawer' }, { surface: 'floor' }];
  const p = wallParts('closet-system', geoFor(72, 84, 24, rows, 'builtin'));
  const s = byIndex(p);
  assert.equal(s.get(1).kind, 'rod');
  assert.equal(s.get(3).kind, 'drawer');
  // The open shelves are a column of their own, left of everything that hangs.
  assert.ok(span(s.get(2))[1] <= span(s.get(1))[0] + 0.01);
  // The drawer is a real one: a front around the row, under the clothes.
  const front = p.fronts.find((f) => f.index === 3);
  assert.ok(front && front.y + front.h <= s.get(1).y + 0.01);
  assert.ok(s.get(3).y >= front.y && s.get(3).y + s.get(3).gap <= front.y + front.h + 0.01);
  // The floor zone and the drawers do not share a stretch.
  assert.ok(span(s.get(4))[1] <= span(s.get(3))[0] + 0.01);
  // The rod hangs over what is left of the closet, not over the shelf column.
  assert.ok(p.rods[0].x0 >= span(s.get(2))[1] - 0.01);
});

test('a counter has upper shelves, the worktop, a drawer under it and the cabinet below, in that order', () => {
  const rows = [{ surface: 'shelf' }, { surface: 'shelf' }, { surface: 'worktop' }, { surface: 'drawer' }, { surface: 'shelf' }];
  const p = wallParts('counter', geoFor(60, 84, 24, rows, 'butler'));
  const s = byIndex(p);
  assert.equal(p.look, 'counter');
  assert.equal(s.get(2).part, 'worktop');
  assert.equal(s.get(2).y, 36);
  // Uppers stand over the worktop with its working room left clear.
  assert.ok(s.get(1).y >= s.get(2).y + s.get(2).gap - 0.01);
  assert.ok(s.get(0).y >= s.get(1).y + s.get(1).gap - 0.01);
  assert.ok(s.get(0).y + s.get(0).gap <= 84 + 0.01);
  // Uppers are shallow, the worktop is not.
  assert.ok(s.get(0).depth < s.get(2).depth);
  // The drawer hangs right under the worktop; the cabinet is under the drawer.
  assert.equal(s.get(3).kind, 'drawer');
  const front = p.fronts.find((f) => f.index === 3);
  assert.ok(front.y + front.h <= 36 && front.y >= s.get(4).y + s.get(4).gap - 0.01);
});

test('a sink cabinet is a cupboard; only a vanity with drawers gets drawers', () => {
  const rows = [{ surface: 'drawer' }, { surface: 'drawer' }, { surface: 'shelf' }, { surface: 'floor' }];
  const plain = wallParts('under-sink', geoFor(30, 30, 21, rows, 'undersink'));
  assert.equal(plain.look, 'sink');
  assert.deepEqual(plain.slots.map((x) => x.kind), ['shelf', 'shelf', 'shelf', 'shelf']);
  assert.equal(plain.fronts.length, 0);
  // Four levels that share the cupboard's height and do not overlap.
  const levels = plain.slots.slice().sort((a, b) => b.y - a.y);
  levels.forEach((l, k) => {
    assert.ok(l.gap >= 6, 'a level is tall enough to stand a bottle in');
    if (k) assert.ok(l.y + l.gap <= levels[k - 1].y + 0.01);
  });
  assert.ok(levels[0].y + levels[0].gap <= plain.body.y1 + 0.01);
  assert.equal(levels[levels.length - 1].part, 'floor');
  // The basin and the tap stand over the cabinet, and the drawing leaves them room.
  assert.ok(plain.top > plain.body.y1);

  const vanity = wallParts('under-sink', geoFor(36, 30, 21, rows, 'vanitydr'));
  const v = byIndex(vanity);
  assert.deepEqual([v.get(0).kind, v.get(1).kind, v.get(2).kind, v.get(3).kind], ['drawer', 'drawer', 'shelf', 'shelf']);
  // Drawers in a column beside the cupboard, never over its things.
  assert.ok(span(v.get(2))[1] <= span(v.get(0))[0] + 0.01);
  // Two drawers to open, at a drawer's height, and a shut front for the rest of the stack.
  const open = vanity.fronts.filter((f) => f.index != null);
  assert.equal(open.length, 2);
  open.forEach((f) => assert.ok(f.h <= 8.01));
  assert.equal(vanity.fronts.filter((f) => f.index == null).length, 1);
});

test('a workbench has the wall over the bench, the bench top, a drawer and the space under it', () => {
  const rows = [{ surface: 'pegboard' }, { surface: 'shelf' }, { surface: 'worktop' }, { surface: 'drawer' }, { surface: 'floor' }];
  const p = wallParts('workbench', geoFor(72, 72, 24, rows, 'bench'));
  const s = byIndex(p);
  assert.equal(p.look, 'bench');
  assert.equal(p.ground, true);
  assert.equal(s.get(2).part, 'worktop');
  assert.ok(s.get(2).y >= 30 && s.get(2).y <= 38, 'a bench is at working height');
  // The shelf is above the pegboard's rail whatever order the plan lists them in.
  assert.equal(s.get(0).part, 'peg');
  assert.ok(s.get(1).y > s.get(0).y);
  assert.ok(s.get(0).y >= s.get(2).y + s.get(2).gap - 0.01);
  assert.ok(s.get(1).y + s.get(1).gap <= 72 + 0.01);
  // The drawer and what is kept below do not share a stretch.
  assert.equal(s.get(3).kind, 'drawer');
  assert.ok(span(s.get(4))[1] <= span(s.get(3))[0] + 0.01);
  assert.ok(s.get(4).y + s.get(4).gap <= s.get(2).y);
});

test('an overhead rack is one deck under the ceiling, its halves going back, not shelves in a stack', () => {
  const p = wallParts('overhead-rack', geoFor(96, 24, 48, [{ surface: 'shelf' }, { surface: 'shelf' }], 'overhead'));
  assert.equal(p.look, 'overhead');
  assert.equal(p.hung, true);
  assert.deepEqual(p.slots.map((x) => x.part), ['deck', 'deck']);
  // Both halves start near the deck: the back one is a step up so it shows, not a shelf of its own.
  assert.ok(p.slots[1].y - p.slots[0].y < p.slots[0].gap / 2);
  assert.ok(p.slots[1].y + p.slots[1].gap <= p.top);
  // The halves split the rack's depth between them.
  assert.equal(p.slots[0].depth + p.slots[1].depth, 48);
});

test('only the layouts with a plan are drawn from parts, and the wall view opens for each of them', () => {
  assert.deepEqual(PART_LAYOUTS.slice().sort(), ['closet-rod', 'closet-system', 'counter', 'drawer-bank', 'overhead-rack', 'under-bed', 'under-sink', 'workbench']);
  assert.equal(wallParts('shelves', geo(30, 60, 14, [{}, {}])), null);
  assert.equal(wallParts('fridge', geo(30, 60, 14, [{}, {}])), null);
  for (const type of PART_LAYOUTS) assert.equal(wallViewFits('dresser', type), true, type);
});

/* A walk-in or an L, one wall at a time (js/wallParts.js room). The rows
   are on the walls and boards js/three/roomBoards.js roomPlanFor gives
   them, the ones the 3D view draws from. */
function roomGeo(W, H, D, rows, wall, layout = {}) {
  const map = rows.map((row, i) => ({ shelfIndex: i, items: [], ...row }));
  const n = 3;
  const shelfYs = boardYsFromFracs(Array.from({ length: n }, (_, i) => 0.92 * (i + 1) / (n + 1)), H);
  return { W, H, D, T, NSH: n, shelfYs, gapAbove: gapsAboveFor(shelfYs, H), map, layout,
    rowsByShelf: new Map(map.map((row) => [row.shelfIndex, row])), wall };
}
const WALKIN = [
  { level: 'Left wall: high shelf', surface: 'shelf', wall: 'left' },
  { level: 'Left wall: eye level', surface: 'shelf', wall: 'left' },
  { level: 'Back wall: eye level', surface: 'shelf', wall: 'back' },
  { level: 'Back wall: lower shelves', surface: 'shelf', wall: 'back' },
  { level: 'Right wall: hanging rod', surface: 'rod', wall: 'right' },
  { level: 'Floor: full run', surface: 'floor', wall: 'floor' },
];

test('a walk-in is drawn one wall at a time: every row has one place, and only the faced wall is on', () => {
  for (const wall of ['left', 'back', 'right']) {
    const p = wallParts('walkin-u', roomGeo(72, 96, 72, WALKIN, wall));
    assert.equal(p.room, true);
    assert.equal(p.wall, wall);
    assert.deepEqual(p.walls.map((w) => w.id), ['left', 'back', 'right']);
    // Every row once, on its own wall; the floor's rows under the back wall.
    assert.deepEqual(p.slots.map((s) => s.index).sort(), [0, 1, 2, 3, 4, 5]);
    for (const s of p.slots) {
      const want = s.index < 2 ? 'left' : s.index < 4 ? 'back' : s.index === 4 ? 'right' : 'back';
      assert.equal(s.wall, want, `row ${s.index}`);
      assert.equal(!!s.off, s.wall !== wall, `row ${s.index} is drawn only on its own wall`);
    }
    // What is drawn is inside the wall faced, which is the room's width or depth across.
    for (const s of p.slots.filter((q) => !q.off)) {
      assert.ok(s.x - s.length / 2 >= -p.width / 2 && s.x + s.length / 2 <= p.width / 2, `row ${s.index} is on the wall`);
      assert.ok(s.y >= 0 && s.y + s.gap <= 96);
    }
  }
  // Facing a wall the plan has no rows on falls back to the back wall.
  assert.equal(wallParts('walkin-u', roomGeo(72, 96, 72, WALKIN, 'front')).wall, 'back');
});

test('a rod in a room hangs under the board over it, and the boards it would hang through are left out', () => {
  const p = wallParts('walkin-u', roomGeo(72, 96, 72, WALKIN, 'right'));
  const rod = p.slots.find((s) => s.kind === 'rod');
  assert.ok(rod && !rod.off);
  assert.equal(p.rods.length, 1);
  // A wall with one row has it near eye level, on the middle board; its rod hangs under the top board.
  const g = roomGeo(72, 96, 72, WALKIN, 'right');
  assert.ok(Math.abs(rod.rodY - (g.shelfYs[0] - 5)) < 0.01);
  assert.ok(rod.gap >= 30, 'room enough for a shirt');
  // No board cuts through the clothes.
  for (const b of p.boards) assert.ok(b.y > rod.rodY || b.y <= rod.y + 0.01, `board at ${b.y}`);
});

test('an L has a long run and a short run, and the floor goes under the long run', () => {
  const rows = [
    { level: 'Long run: upper shelf', surface: 'shelf', wall: 'back' },
    { level: 'Long run: eye level', surface: 'shelf', wall: 'back' },
    { level: 'Short run: upper shelf', surface: 'shelf', wall: 'right' },
    { level: 'Floor', surface: 'floor', wall: 'floor' },
  ];
  const p = wallParts('l-run', roomGeo(72, 96, 60, rows, 'side'));
  assert.deepEqual(p.walls.map((w) => [w.id, w.label]), [['back', 'Back wall'], ['side', 'Right wall']]);
  assert.equal(p.wall, 'side');
  assert.equal(p.width, 60);
  assert.deepEqual(p.slots.filter((s) => !s.off).map((s) => s.index), [2]);
  assert.equal(p.slots.find((s) => s.index === 3).wall, 'back');
  // An L whose short run is on the left calls it the left wall.
  assert.equal(wallParts('l-run', roomGeo(72, 96, 60, rows, 'side', { lSide: 'left' })).walls[1].label, 'Left wall');
});

test('a room\'s rods are placed once, for the 3D view and the wall view alike', async () => {
  const { roomRodsFor, roomPlanFor, ROD_DROP } = await import('../js/three/roomBoards.js');
  const g = roomGeo(72, 96, 72, WALKIN, 'right');
  const plan = roomPlanFor({ map: g.map, layout: { type: 'walkin-u' }, N: 3, boardYs: g.shelfYs, rowsByShelf: g.rowsByShelf });
  const hangs = roomRodsFor(plan, g.shelfYs, 96, (i) => g.rowsByShelf.get(i).surface);
  const b = plan.boardOf.get(4);
  // Under the board over its own, down to the floor (nothing else on that wall).
  assert.deepEqual(hangs.at.get(`right:${b}`), { rodY: g.shelfYs[b - 1] - ROD_DROP, bottom: T });
  for (let k = b; k < 3; k++) assert.ok(hangs.skip.has(`right:${k}`));
  assert.ok(!hangs.skip.has(`right:${b - 1}`));
  // The other walls keep every board.
  assert.ok([...hangs.skip].every((k) => k.startsWith('right:')));
  // The wall view hangs the rod where this says.
  const p = wallParts('walkin-u', g);
  assert.equal(p.slots.find((s) => s.kind === 'rod').rodY, g.shelfYs[b - 1] - ROD_DROP);
});
