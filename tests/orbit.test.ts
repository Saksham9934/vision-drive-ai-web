import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_DIST, MAX_PITCH, MIN_DIST, MIN_PITCH, Orbit, PRESETS } from '../src/render/orbit.ts';
import type { ViewPreset } from '../src/render/orbit.ts';

const settle = (o: Orbit, secs = 2.2) => { for (let i = 0; i < secs * 60; i++) o.update(1 / 60); };

test('dragging rotates the car view and clamps the pitch; zoom clamps the distance', () => {
  const o = new Orbit();
  o.autoRotate = false;
  o.drag(100, 0);
  settle(o);
  assert.ok(Math.abs(o.yaw - (PRESETS['three-quarter'].yaw - 0.8)) < 1e-4, `yaw ${o.yaw}`);
  o.drag(0, 5000);
  settle(o);
  assert.ok(Math.abs(o.pitch - MAX_PITCH) < 1e-4);
  o.drag(0, -50000);
  settle(o);
  assert.ok(Math.abs(o.pitch - MIN_PITCH) < 1e-4);
  o.zoom(-100000);
  settle(o);
  assert.ok(Math.abs(o.dist - MIN_DIST) < 1e-4);
  o.zoom(100000);
  settle(o);
  assert.ok(Math.abs(o.dist - MAX_DIST) < 1e-4);
});

test('presets move the camera to the right place smoothly (shortest way round)', () => {
  const o = new Orbit();
  o.autoRotate = false;
  for (const name of Object.keys(PRESETS) as ViewPreset[]) {
    o.go(name);
    o.update(1 / 60);
    const first = o.position();
    settle(o, 3);
    const p = PRESETS[name];
    assert.ok(Math.abs(o.dist - p.dist) < 1e-3 && Math.abs(o.pitch - p.pitch) < 1e-3 && Math.abs(Math.atan2(Math.sin(o.yaw - p.yaw), Math.cos(o.yaw - p.yaw))) < 1e-3, name);
    assert.ok(first.every(Number.isFinite));
  }
  const r = new Orbit({ ...PRESETS.front, yaw: 3.0 });
  r.go('rear'); // PI from 3.0: must not spin the long way round
  r.update(1 / 60);
  assert.ok(Math.abs(r.yaw - 3.0) < 0.3, `moved ${Math.abs(r.yaw - 3.0)}`);
});

test('camera positions: front looks at the nose (-z), rear at the tail (+z), side from the right, top from above', () => {
  const o = new Orbit();
  o.autoRotate = false;
  o.go('front'); settle(o, 3);
  assert.ok(o.position()[2] > 5 === false && o.position()[2] < -5, 'front camera is in front of the car (negative z)');
  o.go('rear'); settle(o, 3);
  assert.ok(o.position()[2] > 5);
  o.go('side'); settle(o, 3);
  assert.ok(o.position()[0] > 5);
  o.go('top'); settle(o, 3);
  assert.ok(o.position()[1] > 6);
  o.go('wheel'); settle(o, 3);
  const d = Math.hypot(o.position()[0] - 0.9, o.position()[1] - 0.38, o.position()[2] + 1.5);
  assert.ok(Math.abs(d - PRESETS.wheel.dist) < 0.01, 'close to the front wheel');
});

test('auto turntable starts after 2.5 s without interaction, stops when dragged, not in wheel / top views', () => {
  const o = new Orbit();
  settle(o, 2);
  const y0 = o.yaw;
  assert.ok(Math.abs(y0 - PRESETS['three-quarter'].yaw) < 1e-6, 'idle: no rotation yet');
  settle(o, 3);
  assert.ok(Math.abs(o.yaw - y0) > 0.3, 'turntable running');
  o.drag(10, 0);
  const y1 = o.goal.yaw;
  o.update(1 / 60);
  assert.ok(Math.abs(o.goal.yaw - y1) < 1e-9, 'paused right after interaction');
  const w = new Orbit();
  w.go('wheel');
  settle(w, 6);
  assert.ok(Math.abs(w.yaw - PRESETS.wheel.yaw) < 1e-3, 'wheel inspection does not spin');
  const off = new Orbit();
  off.autoRotate = false;
  settle(off, 6);
  assert.ok(Math.abs(off.yaw - PRESETS['three-quarter'].yaw) < 1e-9);
});
