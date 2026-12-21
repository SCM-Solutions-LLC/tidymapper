import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lowerRowFor, aboveEye, keepLowKind } from '../js/keepLow.js';

/* Heavy things and glass that someone adds by hand stay at eye level or lower
   (js/keepLow.js), as the plan's own rows do (planSchema lowerHeavyOverhead). */
const rows = [
  { shelfIndex: 0, zone: 'Top' },
  { shelfIndex: 1, zone: 'Eye', eye: true },
  { shelfIndex: 2, zone: 'Low' },
];

test('a heavy thing aimed above the eye goes to the eye row', () => {
  assert.equal(lowerRowFor({ name: 'Canned soup' }, rows, rows[0]), rows[1]);
  assert.equal(lowerRowFor({ name: 'Cast iron pan' }, rows, rows[0]), rows[1]);
});

test('glass jars go down too; a light thing, or a row at or under the eye, stays', () => {
  assert.equal(lowerRowFor({ name: 'Glass jars' }, rows, rows[0]), rows[1]);
  assert.equal(lowerRowFor({ name: 'Cereal' }, rows, rows[0]), null);
  assert.equal(lowerRowFor({ name: 'Canned soup' }, rows, rows[1]), null);
  assert.equal(lowerRowFor({ name: 'Canned soup' }, rows, rows[2]), null);
});

test('each wall has its own eye row, and a wall with none is left alone', () => {
  const room = [
    { shelfIndex: 0, wall: 'back' }, { shelfIndex: 1, wall: 'back', eye: true },
    { shelfIndex: 2, wall: 'left' }, { shelfIndex: 3, wall: 'left', eye: true },
    { shelfIndex: 4, wall: 'right' }, { shelfIndex: 5, wall: 'right' },
  ];
  assert.equal(lowerRowFor({ name: 'Water bottles' }, room, room[2]), room[3]);
  assert.equal(lowerRowFor({ name: 'Water bottles' }, room, room[4]), null);
});

test('an eye row that takes nothing passes the thing to the next row under it that does', () => {
  const r = [{ shelfIndex: 0 }, { shelfIndex: 1, eye: true, surface: 'rod' }, { shelfIndex: 2, surface: 'drawer' }, { shelfIndex: 3, surface: 'shelf' }];
  assert.equal(lowerRowFor({ name: 'Paint cans' }, r, r[0]), r[3]);
});

test('a plan thing goes by its flags; a missing row is not above anything', () => {
  assert.equal(keepLowKind({ name: 'Mixer bowl', flags: ['heavy'] }), 'heavy');
  assert.equal(aboveEye(rows, null), false);
  assert.equal(aboveEye(rows, rows[0]), true);
});
