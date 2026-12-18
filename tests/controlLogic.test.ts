import test from 'node:test';
import assert from 'node:assert/strict';
import { GestureControlLogic, mostCommon } from '../src/vision/controlLogic.ts';
import type { LogicSettings } from '../src/vision/controlLogic.ts';
import { DEFAULT_CALIBRATION } from '../src/vision/types.ts';
import type { CalibrationData, HandGesture, HandInfo } from '../src/vision/types.ts';
import { frames, hand } from './visionHelpers.ts';

const S: LogicSettings = { cameraSensitivity: 1, steerSmoothing: 1 };
const run = (l: GestureControlLogic, hands: HandInfo[], secs: number, cal: CalibrationData = DEFAULT_CALIBRATION, s = S) =>
  frames(secs, (_, dt) => l.update(hands, dt, s, cal));
const pair = (y1: number, y2: number, g: HandGesture = 'OPEN', x1 = 170, x2 = 470): HandInfo[] => [hand(x1, y1, g), hand(x2, y2, g)];

test('level hands, open palms: no steering, full throttle', () => {
  const l = new GestureControlLogic();
  run(l, pair(240, 240), 2);
  assert.ok(Math.abs(l.steer) < 1e-9);
  assert.ok(l.throttle > 0.98);
  assert.equal(l.mode, 'ACCEL');
  assert.equal(l.label, 'OPEN PALM: ACCELERATE');
  assert.equal(l.brake, 0);
});

test('right hand lower = steer right, left hand lower = steer left, proportional to the wheel angle', () => {
  const r = new GestureControlLogic();
  run(r, pair(240, 300), 1.5); // atan(60/300) = 11.3 deg
  assert.ok(r.steer > 0.15 && r.steer < 0.3, `steer ${r.steer}`);
  const l = new GestureControlLogic();
  run(l, pair(300, 240), 1.5);
  assert.ok(l.steer < -0.15 && l.steer > -0.3);
  assert.ok(Math.abs(l.steer + r.steer) < 1e-9, 'symmetric');
  const full = new GestureControlLogic();
  run(full, pair(150, 150 + 300 * Math.tan((40 * Math.PI) / 180)), 2); // 40 deg = default full lock
  assert.ok(full.steer > 0.97, `full lock ${full.steer}`);
});

test('dead zone: tiny tilts do not steer', () => {
  const l = new GestureControlLogic();
  run(l, pair(240, 240 + 300 * Math.tan((3 * Math.PI) / 180)), 1);
  assert.equal(l.steer, 0);
});

test('calibration: the calibrated centre angle is treated as straight, the calibrated range as full lock', () => {
  const cal: CalibrationData = { ...DEFAULT_CALIBRATION, angle0: 10, angleRange: 25 };
  const a = new GestureControlLogic();
  run(a, pair(240, 240 + 300 * Math.tan((10 * Math.PI) / 180)), 1.5, cal);
  assert.ok(Math.abs(a.steer) < 1e-6, `centre ${a.steer}`);
  const b = new GestureControlLogic();
  run(b, pair(240, 240 + 300 * Math.tan((35 * Math.PI) / 180)), 2, cal); // 25 deg beyond centre = full lock
  assert.ok(b.steer > 0.97);
});

test('sensitivity scales how far the wheel must turn', () => {
  const hands = pair(240, 240 + 300 * Math.tan((15 * Math.PI) / 180));
  const lo = new GestureControlLogic();
  const hi = new GestureControlLogic();
  run(lo, hands, 2, DEFAULT_CALIBRATION, { cameraSensitivity: 0.6, steerSmoothing: 1 });
  run(hi, hands, 2, DEFAULT_CALIBRATION, { cameraSensitivity: 1.6, steerSmoothing: 1 });
  assert.ok(hi.steer > lo.steer * 1.5);
});

test('steering is rate limited: it cannot jump from centre to full lock in one frame', () => {
  const l = new GestureControlLogic();
  l.update(pair(240, 240), 1 / 30, S, DEFAULT_CALIBRATION);
  l.update(pair(150, 450), 1 / 30, S, DEFAULT_CALIBRATION);
  assert.ok(Math.abs(l.steer) <= 4 / 30 + 1e-9);
});

test('tracking glitch: up to four wildly different angles in a row are ignored, a fifth is accepted', () => {
  const l = new GestureControlLogic();
  run(l, pair(240, 240), 1);
  const jump = [hand(300, 100), hand(340, 420)]; // ~ +82 deg, e.g. two hands swapped or a wrong detection
  for (let i = 0; i < 4; i++) l.update(jump, 1 / 30, S, DEFAULT_CALIBRATION);
  assert.ok(Math.abs(l.rawAngle) < 1e-9, 'ignored');
  l.update(jump, 1 / 30, S, DEFAULT_CALIBRATION);
  assert.ok(Math.abs(l.rawAngle) > 60, 'accepted after 4 ignored frames');
});

test('fist brakes (even with one hand), hands pinched together brake, open palm accelerates', () => {
  const f = new GestureControlLogic();
  run(f, [hand(170, 240, 'FIST'), hand(470, 240, 'OPEN')], 1);
  assert.equal(f.mode, 'BRAKE');
  assert.ok(f.brake > 0.95 && f.throttle < 0.05);
  const one = new GestureControlLogic();
  run(one, [hand(300, 240, 'FIST')], 1);
  assert.ok(one.brake > 0.95);
  const pinch = new GestureControlLogic();
  run(pinch, [hand(300, 240), hand(300 + 0.09 * 640, 240)], 1);
  assert.equal(pinch.mode, 'BRAKE');
  const apart = new GestureControlLogic();
  run(apart, [hand(300, 240), hand(300 + 0.2 * 640, 240)], 1);
  assert.equal(apart.mode, 'ACCEL');
});

test('mixed poses: one open hand = light throttle, grips only = wheel hold with gentle throttle', () => {
  const a = new GestureControlLogic();
  run(a, [hand(170, 240, 'OPEN'), hand(470, 240, 'GRIP')], 3);
  assert.equal(a.mode, 'ACCEL_LIGHT');
  assert.ok(Math.abs(a.throttle - 0.65) < 0.01);
  const b = new GestureControlLogic();
  run(b, pair(240, 240, 'GRIP'), 3);
  assert.equal(b.mode, 'WHEEL');
  assert.ok(Math.abs(b.throttle - 0.35) < 0.01);
});

test('gesture is smoothed over the last four frames (one stray frame does not flip the mode)', () => {
  const l = new GestureControlLogic();
  run(l, pair(240, 240, 'OPEN'), 1);
  l.update(pair(240, 240, 'GRIP'), 1 / 30, S, DEFAULT_CALIBRATION);
  assert.equal(l.mode, 'ACCEL');
  assert.equal(mostCommon(['ACCEL', 'BRAKE']), 'ACCEL');
  assert.equal(mostCommon(['BRAKE', 'ACCEL', 'ACCEL']), 'ACCEL');
});

test('one hand: no steering input, slow centring, label says so', () => {
  const l = new GestureControlLogic();
  run(l, pair(240, 300), 1.5);
  assert.ok(l.steer > 0.1);
  const before = l.steer;
  run(l, [hand(300, 240)], 0.5);
  assert.equal(l.label, 'ONE HAND: STEERING CENTERING');
  assert.ok(l.steer < before && l.steer > 0, 'eases back slowly');
  run(l, [hand(300, 240)], 3);
  assert.ok(Math.abs(l.steer) < 0.01);
});

test('hands lost: grace period of 0.5 s, then safety slowdown (brake 0.45, no throttle); returning hands ramp throttle back in', () => {
  const l = new GestureControlLogic();
  run(l, pair(240, 240), 1);
  assert.ok(l.throttle > 0.95);
  run(l, [], 0.3);
  assert.equal(l.safety, false);
  assert.equal(l.label, 'NO HANDS');
  assert.ok(l.throttle > 0.9, 'coasts on the last throttle during the grace period');
  run(l, [], 1.5);
  assert.equal(l.safety, true);
  assert.equal(l.label, 'HANDS LOST - SAFETY SLOWDOWN');
  assert.ok(l.brake > 0.44 && l.brake < 0.46);
  assert.ok(l.throttle < 0.01);
  l.update(pair(240, 240), 1 / 30, S, DEFAULT_CALIBRATION);
  assert.equal(l.safety, false);
  assert.ok(l.throttle < 0.2, 'throttle held back right after recovery');
  run(l, pair(240, 240), 1.5);
  assert.ok(l.throttle > 0.95);
});

test('nitro needs both hands raised to the top 17 % of the frame for 0.35 s', () => {
  const l = new GestureControlLogic();
  run(l, pair(50, 50), 0.3);
  assert.equal(l.nitro, false);
  run(l, pair(50, 50), 0.2);
  assert.equal(l.nitro, true);
  run(l, pair(50, 240), 0.1);
  assert.equal(l.nitro, false, 'one hand lowered cancels it');
  const one = new GestureControlLogic();
  run(one, [hand(300, 40)], 1);
  assert.equal(one.nitro, false);
  const low = new GestureControlLogic();
  run(low, pair(90, 90), 1);
  assert.equal(low.nitro, false, '90 px is below the 17 % line (81.6 px)');
});

test('works with other frame sizes (nitro line and pinch distance scale with the frame)', () => {
  const l = new GestureControlLogic(1280, 720);
  frames(1, (_, dt) => l.update([hand(300, 100), hand(900, 100)], dt, S, DEFAULT_CALIBRATION));
  assert.equal(l.nitro, true); // 100 < 0.17 * 720
  const p = new GestureControlLogic(1280, 720);
  frames(1, (_, dt) => p.update([hand(600, 300), hand(600 + 0.1 * 1280, 300)], dt, S, DEFAULT_CALIBRATION));
  assert.equal(p.mode, 'BRAKE');
});

test('reset clears everything', () => {
  const l = new GestureControlLogic();
  run(l, pair(240, 300), 1);
  l.reset();
  assert.equal(l.steer, 0);
  assert.equal(l.throttle, 0);
  assert.equal(l.label, 'NO HANDS');
});
