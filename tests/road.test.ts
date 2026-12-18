import test from 'node:test';
import assert from 'node:assert/strict';
import { Road } from '../src/game/road.ts';
import { SEG_M } from '../src/config/constants.ts';

const road = new Road(11);

test('road has the 15 desktop sections (1340 segments) and is deterministic', () => {
  assert.equal(road.n, 1340); // same as the Python road
  assert.equal(road.length, 1340 * SEG_M);
  const again = new Road(11);
  assert.deepEqual(again.pothole, road.pothole);
  assert.equal(again.decor.flat().length, road.decor.flat().length);
});

test('elevation is balanced over a loop (no net climb) and slopes stay gentle', () => {
  const total = road.dElev.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total) < 1.5, `net climb ${total}`);
  for (const d of road.dElev) assert.ok(Math.abs(d / SEG_M) < 0.08, `slope ${d / SEG_M}`);
});

test('the player sits at the origin of its own path frame', () => {
  for (const z of [0, 3.3, 777.7, 5000.1, road.length + 12.5]) {
    const path = road.path(z, 10, 100);
    const pt = road.pointOn(path, z);
    assert.ok(pt);
    assert.ok(Math.abs(pt.x) < 1e-9 && Math.abs(pt.z) < 1e-9 && Math.abs(pt.y) < 1e-9, `z=${z} -> ${JSON.stringify(pt)}`);
  }
});

test('consecutive path points are one segment apart in plan view and continuous', () => {
  const path = road.path(1234.5, 10, 150);
  for (let k = 0; k < path.count - 1; k++) {
    const d = Math.hypot((path.x[k + 1] as number) - (path.x[k] as number), (path.z[k + 1] as number) - (path.z[k] as number));
    assert.ok(Math.abs(d - SEG_M) < 1e-9);
  }
});

test('a right-hand curve pushes the road to the right ahead of the player', () => {
  // find a segment inside a strong positive curve
  const i = road.curve.findIndex((c) => c > 4.9);
  assert.ok(i > 0);
  const z = i * SEG_M;
  const path = road.path(z, 5, 120);
  const far = path.count - 1;
  assert.ok((path.x[far] as number) > 20, 'road should bend right');
  const left = road.curve.findIndex((c) => c < -4.9);
  const path2 = road.path(left * SEG_M, 5, 120);
  assert.ok((path2.x[path2.count - 1] as number) < -20, 'road should bend left');
});

test('path is shift-invariant across the loop seam', () => {
  const a = road.path(10, 5, 60);
  const b = road.path(10 + road.length, 5, 60);
  for (let k = 0; k < a.count; k++) {
    assert.ok(Math.abs((a.x[k] as number) - (b.x[k] as number)) < 1e-6);
    assert.ok(Math.abs((a.y[k] as number) - (b.y[k] as number)) < 1e-6);
  }
});

test('tunnels have no decor, roads have lights and poles', () => {
  for (let i = 330; i < 410; i++) assert.equal((road.decor[i] as unknown[]).length, 0);
  assert.ok(road.decor.flat().some((d) => d.kind === 'light'));
  assert.ok(road.decor.flat().some((d) => d.kind === 'building'));
  assert.ok(road.pothole.some((p) => p !== null));
});

test('curveAt interpolates and segIndex wraps', () => {
  assert.equal(road.segIndex(-1), road.n - 1);
  assert.equal(road.segIndex(road.length + 1), 0);
  const c = road.curveAt(SEG_M * 100 + SEG_M / 2);
  const lo = Math.min(road.curve[100] as number, road.curve[101] as number);
  const hi = Math.max(road.curve[100] as number, road.curve[101] as number);
  assert.ok(c >= lo - 1e-9 && c <= hi + 1e-9);
});
