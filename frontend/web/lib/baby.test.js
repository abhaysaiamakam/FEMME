import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cord, pose, skin } from './baby.js';
import { GROW } from './pregnancy.js';

test('every week has a whole, closed shape that fits its space', () => {
  for (let week = 5; week <= 40; week += 1) {
    const { S, J } = pose(week), { V, n, ao, I } = skin(S, 92), edges = new Map();
    assert.ok(V.length > 9000 && n.length === V.length && ao.length * 3 === V.length, `week ${week}`);
    assert.ok(V.every(Number.isFinite) && n.every(Number.isFinite), `week ${week}`);
    for (let i = 0; i < I.length; i += 3) for (const [a, b] of [[I[i], I[i + 1]], [I[i + 1], I[i + 2]], [I[i + 2], I[i]]]) { const key = a < b ? `${a} ${b}` : `${b} ${a}`; edges.set(key, (edges.get(key) ?? 0) + 1); }
    assert.ok([...edges.values()].every((count) => count % 2 === 0), `week ${week} has a hole`);
    assert.ok(cord(J, week).V.every(Number.isFinite), `week ${week} cord`);
  }
});

test('what glows in each week exists on the baby', () => {
  for (let week = 5; week <= 40; week += 1) {
    const at = pose(week).J.parts[GROW[week][0]];
    assert.ok(at && at[0].every(Number.isFinite) && at[1].every(Number.isFinite), `week ${week}`);
  }
});

test('one day changes the shape a little, never with a jump', () => {
  for (let day = 35; day < 280; day += 1) {
    const a = pose(day / 7).J, b = pose((day + 1) / 7).J;
    assert.ok(Math.hypot(...a.head.c.map((v, i) => v - b.head.c[i])) < 0.03 && Math.abs(a.head.r - b.head.r) < 0.02, `day ${day}`);
  }
});
