import test from 'node:test';
import assert from 'node:assert/strict';
import { AttentionMonitor } from '../src/vision/attention.ts';
import type { FaceInfo } from '../src/vision/types.ts';
import { NO_FACE } from '../src/vision/types.ts';
import { face, frames } from './visionHelpers.ts';

const feed = (m: AttentionMonitor, f: FaceInfo | null, secs: number, y0 = 0, p0 = 0, g0 = 0.5) => frames(secs, (_, dt) => m.update(f, dt, y0, p0, g0), 60);

test('looking at the road never warns', () => {
  const m = new AttentionMonitor();
  feed(m, face({ yaw: 3, pitch: 2, gazeX: 0.5 }), 30);
  assert.equal(m.warning, false);
  assert.equal(m.status, 'ON ROAD');
});

test('head turned away: warning after 2 s, cleared almost instantly when the driver looks back', () => {
  const m = new AttentionMonitor();
  feed(m, face({ yaw: 40 }), 1.9);
  assert.equal(m.warning, false);
  assert.equal(m.status, 'HEAD TURNED');
  feed(m, face({ yaw: 40 }), 0.2);
  assert.equal(m.warning, true);
  feed(m, face({ yaw: 0 }), 0.1);
  assert.equal(m.warning, true, 'needs 0.15 s of attention to clear');
  feed(m, face({ yaw: 0 }), 0.1);
  assert.equal(m.warning, false);
  assert.equal(m.awayT, 0);
});

test('looking down / up beyond the pitch limit counts as away', () => {
  const m = new AttentionMonitor();
  feed(m, face({ pitch: 30 }), 2.1);
  assert.equal(m.warning, true);
});

test('a brief glance (under 2 s) and back resets the timer', () => {
  const m = new AttentionMonitor();
  feed(m, face({ yaw: 50 }), 1.5);
  feed(m, face({ yaw: 0 }), 0.3);
  feed(m, face({ yaw: 50 }), 1.5);
  assert.equal(m.warning, false);
});

test('ordinary blinking is never treated as looking away', () => {
  const m = new AttentionMonitor();
  for (let i = 0; i < 20; i++) {
    feed(m, face({ blink: true, ear: 0.1 }), 0.25); // 250 ms blinks
    feed(m, face({}), 1.0);
  }
  assert.equal(m.warning, false);
  const b = new AttentionMonitor();
  feed(b, face({ blink: true, ear: 0.1 }), 0.5);
  assert.equal(b.status, 'BLINK');
});

test('eyes closed for more than 1.2 s count as away, warning after 2 more seconds', () => {
  const m = new AttentionMonitor();
  feed(m, face({ blink: true, ear: 0.05 }), 3.0);
  assert.equal(m.status, 'EYES CLOSED');
  assert.equal(m.warning, false);
  feed(m, face({ blink: true, ear: 0.05 }), 0.5);
  assert.equal(m.warning, true);
});

test('gaze off the road warns, but not while blinking', () => {
  const m = new AttentionMonitor();
  feed(m, face({ gazeX: 0.78 }), 2.1);
  assert.equal(m.warning, true);
  assert.equal(m.status, 'LOOKING ASIDE');
  const b = new AttentionMonitor();
  feed(b, face({ gazeX: 0.78, blink: true }), 1.0);
  assert.notEqual(b.status, 'LOOKING ASIDE');
});

test('face lost: 0.4 s grace, then counts as away', () => {
  const m = new AttentionMonitor();
  feed(m, face({}), 1);
  feed(m, NO_FACE, 0.3);
  assert.equal(m.awayT, 0);
  assert.equal(m.status, 'ON ROAD');
  feed(m, null, 2.3);
  assert.equal(m.warning, true);
  assert.equal(m.status, 'FACE LOST');
});

test('limits are relative to the calibrated straight-ahead pose', () => {
  const m = new AttentionMonitor();
  feed(m, face({ yaw: 35, pitch: -20, gazeX: 0.6 }), 5, 30, -18, 0.58);
  assert.equal(m.warning, false);
  const far = new AttentionMonitor();
  feed(far, face({ yaw: 35 }), 2.5, 0);
  assert.equal(far.warning, true);
});

test('reset clears timers and the warning', () => {
  const m = new AttentionMonitor();
  feed(m, face({ yaw: 60 }), 3);
  m.reset();
  assert.equal(m.warning, false);
  assert.equal(m.awayT, 0);
  assert.equal(m.status, 'NO FACE');
});
