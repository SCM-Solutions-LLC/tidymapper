import test from 'node:test';
import assert from 'node:assert/strict';
import { layOut, stageFor } from '../js/three/teardownLayout.js';

/* Where the pieces go when a space is taken apart (three/teardownLayout.js). */

const FRAMES = [{ width: 760, height: 480 }, { width: 330, height: 460 }];
const PARTS = [[9, 6], [12, 4], [30, 20], [3, 8], [5, 5], [16, 11], [2, 2], [14, 14], [8, 30], [10, 6], [4, 9], [22, 3]].map(([w, h]) => ({ w, h }));
const LABEL = { labelW: 112, labelH: 30 };

const apart = (a, b) => a.x + a.w / 2 <= b.x - b.w / 2 + 1e-6 || b.x + b.w / 2 <= a.x - a.w / 2 + 1e-6 || a.y >= b.y + b.h - 1e-6 || b.y >= a.y + a.h - 1e-6;

test('no piece or name of the overview stands over another, and all of it is in the frame', () => {
  for (const frame of FRAMES) {
    for (const n of [1, 2, 5, 12]) {
      const parts = PARTS.slice(0, n);
      const { places, perPx } = layOut(parts, frame, LABEL);
      assert.equal(places.length, n);
      // Each cell: the piece with its name under it.
      const cells = parts.map((p, i) => ({ x: places[i].x, y: places[i].y - LABEL.labelH * perPx, w: Math.max(p.w, LABEL.labelW * perPx), h: p.h + LABEL.labelH * perPx }));
      cells.forEach((a, i) => cells.slice(i + 1).forEach((b) => assert.ok(apart(a, b), `${n} parts at ${frame.width}`)));
      for (const c of cells) {
        assert.ok(Math.abs(c.x) + c.w / 2 <= frame.width * perPx / 2 + 0.5, 'off the side');
        assert.ok(c.y >= -frame.height * perPx / 2 - 0.5 && c.y + c.h <= frame.height * perPx / 2 + 0.5, 'off the top or foot');
      }
    }
  }
});

test('the overview keeps the order of the shelves, along each row and then down', () => {
  const { places } = layOut(PARTS, FRAMES[0], LABEL);
  for (let i = 1; i < places.length; i++) {
    assert.ok(places[i].y < places[i - 1].y || places[i].x > places[i - 1].x, `piece ${i} is before piece ${i - 1}`);
  }
});

test('one box brought forward: its things stand clear above it and of each other', () => {
  const things = [[4, 9], [5, 8], [3, 3], [6, 6], [4, 7]].map(([w, h]) => ({ w, h }));
  for (const frame of FRAMES) {
    const s = stageFor({ w: 11, h: 6 }, things, frame, LABEL);
    const label = LABEL.labelH * s.perPx;
    const cells = things.map((t, i) => ({ x: s.places[i].x, y: s.places[i].y - label, w: Math.max(t.w, LABEL.labelW * s.perPx * 0.98), h: t.h + label }));
    cells.forEach((a, i) => cells.slice(i + 1).forEach((b) => assert.ok(apart(a, b), `things ${i} at ${frame.width}`)));
    for (const c of cells) assert.ok(c.y >= s.holder.y + 6, 'a thing is still in the box');
    assert.ok(s.h <= frame.height * s.perPx * 1.02 && s.w <= frame.width * s.perPx * 1.02, 'it does not fit the frame');
  }
});
