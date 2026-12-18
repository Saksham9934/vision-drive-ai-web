import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBolt, makeRainStreaks } from '../src/render/effects.ts';

test('rain streaks: both vertices of a streak share a start position, tail flag 0/1, positions stay in the box', () => {
  const box = { w: 40, h: 25, d: 60 };
  const r = makeRainStreaks(500, box, 3);
  assert.equal(r.base.length, 500 * 2 * 3);
  assert.equal(r.end.length, 1000);
  for (let i = 0; i < 500; i++) {
    const a = i * 2 * 3;
    assert.deepEqual([...r.base.slice(a, a + 3)], [...r.base.slice(a + 3, a + 6)]);
    assert.equal(r.end[i * 2], 0);
    assert.equal(r.end[i * 2 + 1], 1);
    assert.equal(r.rand[i * 2], r.rand[i * 2 + 1]);
    assert.ok(Math.abs(r.base[a]!) <= box.w / 2 && r.base[a + 1]! >= 0 && r.base[a + 1]! <= box.h && r.base[a + 2]! >= -box.d && r.base[a + 2]! <= box.d * 0.1 + 1e-6);
  }
  assert.deepEqual([...makeRainStreaks(10, box, 3).base], [...makeRainStreaks(10, box, 3).base]);
  assert.notDeepEqual([...makeRainStreaks(10, box, 3).base], [...makeRainStreaks(10, box, 4).base]);
});

test('lightning bolt: deterministic, descends from the sky to the ground, finite numbers, has branches', () => {
  const a = makeBolt(5);
  assert.deepEqual([...a], [...makeBolt(5)]);
  assert.notDeepEqual([...a], [...makeBolt(6)]);
  assert.equal(a.length % 6, 0);
  assert.ok(a.every(Number.isFinite));
  let maxY = -Infinity;
  let minY = Infinity;
  for (let i = 1; i < a.length; i += 3) {
    maxY = Math.max(maxY, a[i]!);
    minY = Math.min(minY, a[i]!);
  }
  assert.ok(maxY >= 259 && minY <= 1);
  assert.ok(a.length / 6 > 14, 'main bolt plus branches');
  for (let i = 0; i < 14; i++) assert.ok(a[i * 6 + 4]! < a[i * 6 + 1]!, 'main path always goes down');
});
