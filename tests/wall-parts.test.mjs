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

test('only the layouts with a plan are drawn from parts, and the wall view opens for each of them', () => {
  assert.deepEqual(PART_LAYOUTS.slice().sort(), ['drawer-bank', 'under-bed']);
  assert.equal(wallParts('shelves', geo(30, 60, 14, [{}, {}])), null);
  assert.equal(wallParts('fridge', geo(30, 60, 14, [{}, {}])), null);
  for (const type of PART_LAYOUTS) assert.equal(wallViewFits('dresser', type), true, type);
});
