import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseFace, headPose } from '../src/vision/face.ts';
import { FH, FW, syntheticFace } from './visionHelpers.ts';

const near = (a: number, b: number, tol: number, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b}`);

test('head pose: facing the camera is 0 / 0 / 0', () => {
  const p = headPose(syntheticFace(), FW, FH);
  near(p.yaw, 0, 0.5);
  near(p.pitch, 0, 0.5);
  near(p.roll, 0, 0.5);
});

test('head pose recovers yaw, pitch and roll (both directions)', () => {
  for (const yaw of [-45, -28, -10, 10, 28, 45]) near(headPose(syntheticFace({ yaw }), FW, FH).yaw, yaw, 1, `yaw ${yaw}`);
  for (const pitch of [-35, -24, 24, 35]) near(headPose(syntheticFace({ pitch }), FW, FH).pitch, pitch, 1, `pitch ${pitch}`);
  for (const roll of [-20, 20]) near(headPose(syntheticFace({ roll }), FW, FH).roll, roll, 1, `roll ${roll}`);
});

test('combined yaw + pitch stays close, and yaw alone does not leak into pitch', () => {
  const p = headPose(syntheticFace({ yaw: 20, pitch: 10 }), FW, FH);
  near(p.yaw, 20, 1.5);
  near(p.pitch, 10, 1.5);
  near(headPose(syntheticFace({ yaw: 30 }), FW, FH).pitch, 0, 0.5);
});

test('works for other frame sizes', () => {
  near(headPose(syntheticFace({ yaw: 25 }, 1280, 720), 1280, 720).yaw, 25, 1);
});

test('eye aspect ratio: open eyes are not a blink, closed eyes are', () => {
  const open = analyseFace(syntheticFace({ eyeOpen: 9 }), FW, FH);
  const closed = analyseFace(syntheticFace({ eyeOpen: 3 }), FW, FH);
  near(open.ear, 0.3, 0.01);
  assert.equal(open.blink, false);
  assert.equal(closed.blink, true);
  assert.ok(closed.ear < 0.16);
});

test('gaze: centred iris = 0.5; shifted iris moves gazeX', () => {
  near(analyseFace(syntheticFace(), FW, FH).gazeX, 0.5, 0.02);
  const left = analyseFace(syntheticFace({ irisShift: -6 }), FW, FH).gazeX;
  const right = analyseFace(syntheticFace({ irisShift: 6 }), FW, FH).gazeX;
  near(left, 0.3, 0.02, 'iris moved left');
  near(right, 0.7, 0.02, 'iris moved right');
});

test('face without iris landmarks (468 points) still analyses; gaze stays neutral', () => {
  const f = analyseFace(syntheticFace({ iris: false }), FW, FH);
  assert.equal(f.present, true);
  assert.equal(f.gazeX, 0.5);
  assert.equal(f.iris.length, 0);
});

test('nose point and bounding box are in pixels', () => {
  const f = analyseFace(syntheticFace(), FW, FH);
  near(f.nose[0], FW / 2, 1);
  assert.ok(f.box[2] > f.box[0] && f.box[3] > f.box[1]);
  assert.equal(f.iris.length, 2);
});
