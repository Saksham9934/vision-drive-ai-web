import test from 'node:test';
import assert from 'node:assert/strict';
import { CALIB_STEPS, Calibrator, median, sanitizeCalibration } from '../src/vision/calibration.ts';
import { DEFAULT_CALIBRATION } from '../src/vision/types.ts';
import type { FaceInfo } from '../src/vision/types.ts';
import { face } from './visionHelpers.ts';

const run = (c: Calibrator, angleFor: (step: number, t: number) => number | null, faceFor: () => FaceInfo | null, dt = 1 / 30) => {
  let finished = 0;
  let guard = 0;
  while (c.active && guard++ < 10000) {
    const angle = angleFor(c.step, c.t);
    if (c.update(dt, angle, faceFor())) finished++;
  }
  return finished;
};

test('median handles odd, even and unsorted input', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test('the three guided steps give centre, range and the face baseline', () => {
  const c = new Calibrator({ ...DEFAULT_CALIBRATION });
  c.start();
  assert.equal(c.message, CALIB_STEPS[0]!.message);
  const done = run(c, (s) => (s === 0 ? 5 : s === 1 ? -30 : 32), () => face({ yaw: 3, pitch: -2, gazeX: 0.48 }));
  assert.equal(done, 1);
  assert.equal(c.active, false);
  assert.ok(Math.abs(c.cal.angle0 - 5) < 1e-9);
  assert.ok(Math.abs(c.cal.angleRange - (35 + 27) / 2) < 1e-9);
  assert.equal(c.cal.yaw0, 3);
  assert.equal(c.cal.pitch0, -2);
  assert.equal(c.cal.gaze0, 0.48);
});

test('samples are only taken after each step\'s lead-in, so settling movements are ignored', () => {
  const c = new Calibrator({ ...DEFAULT_CALIBRATION });
  c.start();
  // wild values in the first 1.2 s of the centre step, then 0
  run(c, (s, t) => (s === 0 ? (t < 1.2 ? 80 : 0) : s === 1 ? -20 : 20), () => null);
  assert.equal(c.cal.angle0, 0);
  assert.equal(c.cal.angleRange, 20);
});

test('progress and sampling flags follow the step clock', () => {
  const c = new Calibrator({ ...DEFAULT_CALIBRATION });
  assert.equal(c.progress, 0);
  c.start();
  assert.equal(c.sampling, false);
  c.update(1.3, 0, null);
  assert.equal(c.sampling, true);
  assert.ok(c.progress > 0.3 && c.progress < 0.4);
});

test('range is clamped to 18..75 deg; missing data leaves the old values alone', () => {
  const small = new Calibrator({ ...DEFAULT_CALIBRATION });
  small.start();
  run(small, (s) => (s === 0 ? 0 : s === 1 ? -4 : 4), () => null);
  assert.equal(small.cal.angleRange, 18);
  const big = new Calibrator({ ...DEFAULT_CALIBRATION });
  big.start();
  run(big, (s) => (s === 0 ? 0 : s === 1 ? -120 : 120), () => null);
  assert.equal(big.cal.angleRange, 75);
  const none = new Calibrator({ ...DEFAULT_CALIBRATION, angle0: 7, angleRange: 33, yaw0: 4 });
  none.start();
  run(none, () => null, () => null);
  assert.deepEqual(none.cal, { ...DEFAULT_CALIBRATION, angle0: 7, angleRange: 33, yaw0: 4 });
});

test('cancel stops calibrating without touching the values', () => {
  const c = new Calibrator({ ...DEFAULT_CALIBRATION });
  c.start();
  c.update(2, 10, null);
  c.cancel();
  assert.equal(c.active, false);
  assert.equal(c.update(1, 10, null), false);
  assert.deepEqual(c.cal, DEFAULT_CALIBRATION);
});

test('stored calibration is validated', () => {
  assert.equal(sanitizeCalibration(null), null);
  assert.equal(sanitizeCalibration('x'), null);
  assert.equal(sanitizeCalibration({}), null);
  const ok = sanitizeCalibration({ angle0: 5, angleRange: 500, yaw0: 'bad', pitch0: NaN, gaze0: 7 });
  assert.deepEqual(ok, { angle0: 5, angleRange: 75, yaw0: 0, pitch0: 0, gaze0: 1 });
});
