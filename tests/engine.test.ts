import test from 'node:test';
import assert from 'node:assert/strict';
import { VisionEngine } from '../src/vision/VisionEngine.ts';
import type { FaceDetector, HandDetector, RawFace, RawHand, Trackers, VisionConfig, VideoLike } from '../src/vision/VisionEngine.ts';
import type { CalibrationData, Landmark } from '../src/vision/types.ts';
import { FH, FW, syntheticFace, syntheticHand } from './visionHelpers.ts';

const CFG: VisionConfig = { mirror: false, attentionMonitor: true, cameraSensitivity: 1, steerSmoothing: 1, calibration: null };
const VIDEO: VideoLike = { readyState: 4, videoWidth: FW, videoHeight: FH };
let clock = 0;
const now = () => clock;

const mkEngine = (cfg: Partial<VisionConfig> = {}, calibrated: CalibrationData[] = []) => {
  clock = 1000;
  const config = { ...CFG, ...cfg };
  return { eng: new VisionEngine(() => config, (c) => calibrated.push(c), now), config };
};
const hands2 = (yl: number, yr: number, ratio = 1.9, xl = 170, xr = 470): RawHand[] => [
  { landmarks: syntheticHand(xl, yl, ratio), score: 0.9 },
  { landmarks: syntheticHand(xr, yr, ratio), score: 0.8 },
];
class FakeHands implements HandDetector {
  next: RawHand[] = [];
  calls: number[] = [];
  boom = false;
  closed = false;
  detect(_v: unknown, ts: number): RawHand[] {
    this.calls.push(ts);
    if (this.boom) throw new Error('gpu lost');
    return this.next;
  }
  close() { this.closed = true; }
}
class FakeFace implements FaceDetector {
  next: RawFace | null = null;
  calls: number[] = [];
  detect(_v: unknown, ts: number): RawFace | null {
    this.calls.push(ts);
    return this.next;
  }
  close() {}
}
const run = (eng: VisionEngine, secs: number, fps = 30) => {
  for (let i = 0; i < secs * fps; i++) {
    clock += 1000 / fps;
    eng.step(VIDEO, clock);
  }
};
const attach = (eng: VisionEngine, hands: HandDetector | null, face: FaceDetector | null, errors: string[] = []) => {
  const t: Trackers = { hands, face, errors };
  eng.attach(t);
};

test('two level open hands: no steering, full throttle, state reports hands and confidence', () => {
  const { eng } = mkEngine();
  const h = new FakeHands();
  h.next = hands2(240, 240);
  attach(eng, h, null);
  run(eng, 2);
  const s = eng.state;
  assert.equal(s.cameraOk, true);
  assert.equal(s.trackingOk, true);
  assert.equal(s.hands, 2);
  assert.ok(Math.abs(s.steer) < 1e-6);
  assert.ok(s.throttle > 0.98);
  assert.equal(s.gesture, 'OPEN PALM: ACCELERATE');
  assert.ok(Math.abs(s.handConf - 0.85) < 1e-9);
  assert.equal(s.status, 'Tracking OK');
  assert.ok(s.fps > 20);
  assert.equal(eng.latest.hands.length, 2);
});

test('mirror option: the display is mirrored, so the hand that appears on the right of the image is the right hand', () => {
  // un-mirrored camera: image-left hand is lower. Mirrored selfie view puts it on the right => steer RIGHT.
  const raw = hands2(300, 240);
  const a = mkEngine({ mirror: true });
  const ha = new FakeHands();
  ha.next = raw;
  attach(a.eng, ha, null);
  run(a.eng, 2);
  assert.ok(a.eng.state.steer > 0.1, `mirrored steer ${a.eng.state.steer}`);
  const b = mkEngine({ mirror: false });
  const hb = new FakeHands();
  hb.next = raw;
  attach(b.eng, hb, null);
  run(b.eng, 2);
  assert.ok(b.eng.state.steer < -0.1, `unmirrored steer ${b.eng.state.steer}`);
});

test('hands disappear: safety slowdown is reported, then recovery', () => {
  const { eng } = mkEngine();
  const h = new FakeHands();
  h.next = hands2(240, 240);
  attach(eng, h, null);
  run(eng, 1);
  h.next = [];
  run(eng, 1.5);
  assert.equal(eng.state.safety, true);
  assert.equal(eng.state.gesture, 'HANDS LOST - SAFETY SLOWDOWN');
  assert.ok(eng.state.brake > 0.4);
  h.next = hands2(240, 240);
  run(eng, 0.1);
  assert.equal(eng.state.safety, false);
  assert.equal(eng.state.resuming, true);
});

test('fist brakes, raised hands trigger nitro', () => {
  const { eng } = mkEngine();
  const h = new FakeHands();
  attach(eng, h, null);
  h.next = hands2(240, 240, 1.0);
  run(eng, 1);
  assert.ok(eng.state.brake > 0.9);
  h.next = hands2(50, 50);
  run(eng, 1);
  assert.equal(eng.state.nitro, true);
});

test('guided calibration: centre, left, right -> stored through the callback and applied immediately', () => {
  const saved: CalibrationData[] = [];
  const { eng } = mkEngine({}, saved);
  const h = new FakeHands();
  const f = new FakeFace();
  f.next = { landmarks: syntheticFace({ yaw: 4, pitch: 2 }) };
  attach(eng, h, f);
  eng.startCalibration();
  assert.equal(eng.state.calibrating, true, 'the guide appears immediately');
  assert.equal(eng.state.calibStep, 0);
  const tilt = (deg: number): RawHand[] => hands2(240, 240 + 300 * Math.tan((deg * Math.PI) / 180));
  h.next = tilt(5);
  run(eng, 3.6);
  assert.equal(eng.state.calibrating, true);
  assert.equal(eng.state.calibStep, 1);
  h.next = tilt(-30);
  run(eng, 3.1);
  assert.equal(eng.state.calibStep, 2);
  h.next = tilt(30);
  run(eng, 3.1);
  assert.equal(saved.length, 1);
  assert.equal(eng.state.calibrating, false);
  assert.equal(eng.state.calibrated, true);
  const c = saved[0]!;
  assert.ok(Math.abs(c.angle0 - 5) < 0.5, `angle0 ${c.angle0}`);
  assert.ok(Math.abs(c.angleRange - 30) < 1.5, `range ${c.angleRange}`); // mean of |-30-5| and |30-5|
  assert.ok(Math.abs(c.yaw0 - 4) < 1, `yaw0 ${c.yaw0}`);
  // after calibration a 5 deg tilt is "straight"
  h.next = tilt(5);
  run(eng, 2);
  assert.ok(Math.abs(eng.state.steer) < 0.02, `steer ${eng.state.steer}`);
});

test('attention: looking away for 2 s warns, looking back clears; disabling the monitor silences it', () => {
  const { eng, config } = mkEngine();
  const h = new FakeHands();
  const f = new FakeFace();
  h.next = hands2(240, 240);
  f.next = { landmarks: syntheticFace({ yaw: 0 }) };
  attach(eng, h, f);
  run(eng, 2);
  assert.equal(eng.state.attentionWarning, false);
  assert.equal(eng.state.lookStatus, 'ON ROAD');
  f.next = { landmarks: syntheticFace({ yaw: 45 }) };
  run(eng, 1.5);
  assert.equal(eng.state.attentionWarning, false);
  assert.equal(eng.state.lookStatus, 'HEAD TURNED');
  run(eng, 1);
  assert.equal(eng.state.attentionWarning, true);
  f.next = { landmarks: syntheticFace({ yaw: 0 }) };
  run(eng, 0.5);
  assert.equal(eng.state.attentionWarning, false);
  f.next = { landmarks: syntheticFace({ yaw: 45 }) };
  config.attentionMonitor = false;
  run(eng, 4);
  assert.equal(eng.state.attentionWarning, false);
  assert.equal(eng.state.lookStatus, 'OFF');
});

test('blinking while driving never triggers the warning', () => {
  const { eng } = mkEngine();
  const f = new FakeFace();
  attach(eng, new FakeHands(), f);
  for (let i = 0; i < 20; i++) {
    f.next = { landmarks: syntheticFace({ eyeOpen: 2 }) };
    run(eng, 0.2);
    f.next = { landmarks: syntheticFace({ eyeOpen: 9 }) };
    run(eng, 1);
  }
  assert.equal(eng.state.attentionWarning, false);
});

test('face is analysed on every second frame (or every frame while no face is known); timestamps strictly increase', () => {
  const { eng } = mkEngine();
  const h = new FakeHands();
  const f = new FakeFace();
  f.next = { landmarks: syntheticFace() };
  attach(eng, h, f);
  run(eng, 2);
  assert.ok(f.calls.length >= 29 && f.calls.length <= 33, `face calls ${f.calls.length}`);
  assert.equal(h.calls.length, 60);
  for (const calls of [h.calls, f.calls]) for (let i = 1; i < calls.length; i++) assert.ok(calls[i]! > calls[i - 1]!);
  const { eng: e2 } = mkEngine();
  const f2 = new FakeFace();
  f2.next = null;
  attach(e2, new FakeHands(), f2);
  run(e2, 1);
  assert.equal(f2.calls.length, 30);
});

test('a tracker that throws never takes the loop down; the error is reported and tracking resumes', () => {
  const { eng } = mkEngine();
  const h = new FakeHands();
  h.next = hands2(240, 240);
  attach(eng, h, null);
  run(eng, 0.5);
  h.boom = true;
  assert.doesNotThrow(() => run(eng, 0.5));
  assert.match(eng.state.status, /hand tracking error: gpu lost/);
  h.boom = false;
  run(eng, 0.5);
  assert.equal(eng.state.status, 'Tracking OK');
});

test('missing models are reported and keep controls neutral; a missing face model is reported when attention is on', () => {
  const none = mkEngine();
  attach(none.eng, null, null, ['hand model failed to load']);
  run(none.eng, 1);
  assert.equal(none.eng.state.trackingOk, false);
  assert.equal(none.eng.state.gesture, 'NO HAND TRACKING');
  assert.equal(none.eng.state.status, 'hand model failed to load');
  assert.equal(none.eng.state.throttle, 0);
  const h = new FakeHands();
  const noFace = mkEngine();
  attach(noFace.eng, h, null);
  run(noFace.eng, 1);
  assert.equal(noFace.eng.state.faceModelOk, false);
  assert.equal(noFace.eng.state.lookStatus, 'NO FACE MODEL');
  assert.equal(noFace.eng.state.attentionWarning, false);
});

test('frames are skipped until the video is ready; step is a no-op before attach and after stop', () => {
  const { eng } = mkEngine();
  assert.equal(eng.step(VIDEO, 2000), false);
  const h = new FakeHands();
  attach(eng, h, null);
  assert.equal(eng.step({ readyState: 1, videoWidth: FW, videoHeight: FH }, 2000), false);
  assert.equal(eng.step({ readyState: 4, videoWidth: 0, videoHeight: 0 }, 2000), false);
  assert.equal(h.calls.length, 0);
  eng.stop();
  assert.equal(h.closed, true);
  assert.equal(eng.step(VIDEO, 3000), false);
  assert.equal(eng.state.cameraOk, false);
});

test('run() pulls frames through the scheduler until stopped', () => {
  const { eng } = mkEngine();
  const h = new FakeHands();
  h.next = hands2(240, 240);
  attach(eng, h, null);
  const queue: (() => void)[] = [];
  let cancelled = 0;
  eng.run(VIDEO, (cb) => {
    queue.push(cb);
    return () => { cancelled++; };
  });
  for (let i = 0; i < 10; i++) {
    clock += 33;
    queue.shift()!();
  }
  assert.equal(h.calls.length, 10);
  eng.stopLoop();
  assert.ok(cancelled >= 1);
});

test('subscribers are notified (throttled) and snapshots are replaced, not mutated', () => {
  const { eng } = mkEngine();
  const h = new FakeHands();
  attach(eng, h, null);
  let n = 0;
  eng.subscribe(() => n++);
  const first = eng.getSnapshot();
  run(eng, 1);
  assert.ok(n >= 10 && n <= 20, `notifications ${n}`);
  assert.notEqual(eng.getSnapshot(), first);
  assert.equal(first.hands, 0);
});

test('works with a 16:9 camera (1280x720)', () => {
  const { eng } = mkEngine();
  const h = new FakeHands();
  h.next = [
    { landmarks: syntheticHand(300, 360, 1.9, 1280, 720), score: 0.9 },
    { landmarks: syntheticHand(900, 360, 1.9, 1280, 720), score: 0.9 },
  ];
  attach(eng, h, null);
  const big: VideoLike = { readyState: 4, videoWidth: 1280, videoHeight: 720 };
  for (let i = 0; i < 60; i++) {
    clock += 33;
    eng.step(big, clock);
  }
  assert.equal(eng.state.hands, 2);
  assert.ok(Math.abs(eng.state.steer) < 1e-6);
  assert.equal(eng.latest.frameW, 1280);
});

export type { Landmark };

import { describeCameraError } from '../src/vision/CameraManager.ts';
import { drawVision } from '../src/vision/draw.ts';
import { buildHand } from '../src/vision/hands.ts';
import { IDLE_VISION } from '../src/vision/types.ts';

test('camera errors map to actionable messages', () => {
  assert.equal(describeCameraError({ name: 'NotAllowedError' }).kind, 'denied');
  assert.equal(describeCameraError({ name: 'NotFoundError' }).kind, 'notfound');
  assert.equal(describeCameraError({ name: 'OverconstrainedError' }).kind, 'notfound');
  assert.equal(describeCameraError({ name: 'NotReadableError' }).kind, 'busy');
  assert.equal(describeCameraError({ name: 'TypeError' }).kind, 'unsupported');
  assert.equal(describeCameraError(new Error('boom')).kind, 'unknown');
  assert.match(describeCameraError(new Error('boom')).message, /boom/);
  assert.equal(describeCameraError(null, false).kind, 'insecure');
  assert.match(describeCameraError({ name: 'NotAllowedError' }).message, /permission/i);
});

test('overlay drawing issues canvas calls for hands, face and the wheel axis and never throws on empty input', () => {
  const calls: string[] = [];
  const ctx = new Proxy({ strokeStyle: '', fillStyle: '', lineWidth: 0, globalAlpha: 1 } as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => void calls.push(k + a.length)),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as never;
  drawVision(ctx, FW, FH, { hands: [], face: null, frameW: FW, frameH: FH, mirror: true }, IDLE_VISION);
  const before = calls.length;
  const hands = [buildHand(syntheticHand(170, 240, 1.9), 0.9, FW, FH), buildHand(syntheticHand(470, 260, 1.0), 0.9, FW, FH)];
  drawVision(ctx, FW, FH, { hands, face: { ...IDLE_FACE }, frameW: FW, frameH: FH, mirror: true }, IDLE_VISION);
  assert.ok(calls.length > before + 50);
  assert.ok(calls.some((c) => c.startsWith('strokeRect')));
});
const IDLE_FACE = { present: true, yaw: 0, pitch: 0, roll: 0, gazeX: 0.5, gazeY: 0.5, ear: 0.3, blink: false, nose: [300, 200] as [number, number], iris: [[280, 180], [320, 180]] as [number, number][], box: [250, 120, 390, 300] as [number, number, number, number] };

test('mirror on: a face looking straight ahead is still "on road" (regression: mirrored landmarks flipped the head axis to ~180 deg)', () => {
  const { eng } = mkEngine({ mirror: true });
  const f = new FakeFace();
  f.next = { landmarks: syntheticFace({ yaw: 0 }) };
  attach(eng, new FakeHands(), f);
  run(eng, 4);
  assert.equal(eng.state.attentionWarning, false);
  assert.equal(eng.state.lookStatus, 'ON ROAD');
  assert.ok(Math.abs(eng.state.yaw) < 1, `yaw ${eng.state.yaw}`);
  // drawing coordinates ARE mirrored: nose of a centred face stays near the middle, a face on the left of the image moves to the right
  f.next = { landmarks: syntheticFace({ yaw: 0 }).map((p) => ({ ...p, x: p.x - 0.2 })) };
  run(eng, 1);
  assert.ok(eng.latest.face!.nose[0] > FW / 2 + 100, `mirrored nose x ${eng.latest.face!.nose[0]}`);
  // and turning the head is still detected with the mirror on
  f.next = { landmarks: syntheticFace({ yaw: 45 }) };
  run(eng, 2.5);
  assert.equal(eng.state.attentionWarning, true);
});

test('cancelling calibration clears the guide at once', () => {
  const { eng } = mkEngine();
  attach(eng, new FakeHands(), null);
  eng.startCalibration();
  eng.cancelCalibration();
  assert.equal(eng.state.calibrating, false);
  assert.equal(eng.state.calibMessage, '');
});
