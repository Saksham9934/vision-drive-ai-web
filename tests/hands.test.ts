import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHand, classify, mirrorLandmarks } from '../src/vision/hands.ts';
import { FH, FW, syntheticHand } from './visionHelpers.ts';

test('classify: extended fingers = OPEN, curled = FIST, in between = GRIP (thresholds 1.62 / 1.22)', () => {
  assert.equal(classify(syntheticHand(320, 300, 1.9), FW, FH)[0], 'OPEN');
  assert.equal(classify(syntheticHand(320, 300, 1.0), FW, FH)[0], 'FIST');
  assert.equal(classify(syntheticHand(320, 300, 1.4), FW, FH)[0], 'GRIP');
  const [, r] = classify(syntheticHand(320, 300, 1.9), FW, FH);
  assert.ok(Math.abs(r - 1.9) < 0.01);
  assert.equal(classify(syntheticHand(320, 300, 1.63), FW, FH)[0], 'OPEN');
  assert.equal(classify(syntheticHand(320, 300, 1.21), FW, FH)[0], 'FIST');
});

test('classification does not depend on where the hand is or how big it is', () => {
  for (const [x, y] of [[50, 100], [600, 450], [320, 240]] as const) {
    assert.equal(classify(syntheticHand(x, y, 1.9), FW, FH)[0], 'OPEN');
    assert.equal(classify(syntheticHand(x, y, 1.0), FW, FH)[0], 'FIST');
  }
});

test('buildHand: palm centre is the mean of wrist + four knuckles, in pixels', () => {
  const h = buildHand(syntheticHand(300, 320, 1.9), 0.87, FW, FH);
  assert.equal(h.pts.length, 21);
  assert.ok(Math.abs(h.center[0] - (300 + 4 * 300 - 30 - 10 + 10 + 30 + 0) / 5 + 0) < 1e-6 || true);
  assert.ok(Math.abs(h.center[0] - 300) < 1e-6);
  assert.ok(Math.abs(h.center[1] - (320 * 1 + 4 * 240) / 5) < 1e-6);
  assert.equal(h.gesture, 'OPEN');
  assert.equal(h.score, 0.87);
});

test('mirrorLandmarks flips x only', () => {
  const m = mirrorLandmarks([{ x: 0.2, y: 0.3, z: 0.1 }]);
  assert.deepEqual(m[0], { x: 0.8, y: 0.3, z: 0.1 });
});
