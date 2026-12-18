// Orchestrates one webcam frame: hands + face -> controls, calibration, attention, state. Independent of the DOM and of MediaPipe
// (trackers are injected), so the whole pipeline is unit-testable with fake detections.
import { AttentionMonitor } from './attention.ts';
import { Calibrator, sanitizeCalibration } from './calibration.ts';
import { GestureControlLogic } from './controlLogic.ts';
import { analyseFace, mirrorFaceInfo } from './face.ts';
import { buildHand, mirrorLandmarks } from './hands.ts';
import { DEFAULT_CALIBRATION, IDLE_VISION, NO_FACE } from './types.ts';
import type { CalibrationData, FaceInfo, HandInfo, Landmark, VisionState } from './types.ts';

export interface RawHand { landmarks: Landmark[]; score: number }
export interface RawFace { landmarks: Landmark[] }
export interface HandDetector { detect(video: unknown, tsMs: number): RawHand[]; close(): void }
export interface FaceDetector { detect(video: unknown, tsMs: number): RawFace | null; close(): void }
export interface Trackers { hands: HandDetector | null; face: FaceDetector | null; errors: string[] }
export interface VideoLike { readyState: number; videoWidth: number; videoHeight: number }

export interface VisionConfig {
  mirror: boolean;
  attentionMonitor: boolean;
  cameraSensitivity: number;
  steerSmoothing: number;
  calibration: CalibrationData | null;
}

export interface LatestVision {
  hands: HandInfo[];
  face: FaceInfo | null;
  frameW: number;
  frameH: number;
  mirror: boolean;
}

export type Schedule = (cb: () => void) => () => void;

export class VisionEngine {
  getConfig: () => VisionConfig;
  onCalibrated: (cal: CalibrationData) => void;
  now: () => number;
  logic = new GestureControlLogic();
  attention = new AttentionMonitor();
  cal: CalibrationData;
  calibrator: Calibrator;
  trackers: Trackers | null = null;
  state: VisionState = { ...IDLE_VISION };
  latest: LatestVision = { hands: [], face: null, frameW: 640, frameH: 480, mirror: true };
  listeners = new Set<() => void>();
  face: FaceInfo | null = null;
  frameNo = 0;
  lastTs = 0;
  tPrev = 0;
  t0 = 0;
  fps = 0;
  latencyMs = 0;
  cameraOk = false;
  cancelLoop: (() => void) | null = null;
  lastEmit = 0;
  errorNote = '';

  constructor(getConfig: () => VisionConfig, onCalibrated: (cal: CalibrationData) => void, now: () => number) {
    this.getConfig = getConfig;
    this.onCalibrated = onCalibrated;
    this.now = now;
    this.cal = { ...(getConfig().calibration ?? DEFAULT_CALIBRATION) };
    this.calibrator = new Calibrator(this.cal);
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = (): VisionState => this.state;

  /** Attach trackers (after MediaPipe has loaded). */
  attach(trackers: Trackers): void {
    this.trackers = trackers;
    this.cameraOk = true;
    this.t0 = this.tPrev = this.now();
    this.lastTs = 0;
    this.frameNo = 0;
    this.face = null;
    this.logic.reset();
    this.attention.reset();
    this.errorNote = trackers.errors.join(' | ');
    this.publish(true);
  }

  startCalibration(): void {
    this.calibrator.start();
    this.refreshCalibState();
  }
  cancelCalibration(): void {
    this.calibrator.cancel();
    this.refreshCalibState();
  }
  private refreshCalibState(): void {
    const c = this.calibrator;
    this.state = { ...this.state, calibrating: c.active, calibMessage: c.message, calibProgress: c.progress, calibStep: c.step };
    this.publish(true);
  }

  /** Start pulling frames with the given scheduler (requestVideoFrameCallback / timeout in the browser). */
  run(video: VideoLike, schedule: Schedule): void {
    this.stopLoop();
    const tick = () => {
      this.step(video, this.now());
      this.cancelLoop = schedule(tick);
    };
    this.cancelLoop = schedule(tick);
  }

  stopLoop(): void {
    this.cancelLoop?.();
    this.cancelLoop = null;
  }

  stop(): void {
    this.stopLoop();
    for (const t of [this.trackers?.hands, this.trackers?.face]) {
      try {
        t?.close();
      } catch {
        /* already closed */
      }
    }
    this.trackers = null;
    this.cameraOk = false;
    this.calibrator.cancel();
    this.logic.reset();
    this.attention.reset();
    this.latest = { ...this.latest, hands: [], face: null };
    this.state = { ...IDLE_VISION, calibrated: this.state.calibrated };
    for (const l of this.listeners) l();
  }

  /** Process one frame. Returns false when the video has no usable frame yet. */
  step(video: VideoLike, nowMs: number): boolean {
    if (!this.cameraOk || video.readyState < 2 || video.videoWidth === 0) return false;
    const cfg = this.getConfig();
    const tProc = this.now();
    const w = video.videoWidth;
    const h = video.videoHeight;
    const dt = Math.max(1e-3, Math.min(0.1, (nowMs - this.tPrev) / 1000));
    this.tPrev = nowMs;
    this.fps = this.fps * 0.9 + (1 / dt) * 0.1;
    let ts = Math.floor(nowMs - this.t0);
    ts = Math.max(ts, this.lastTs + 1); // MediaPipe needs strictly increasing timestamps
    this.lastTs = ts;
    this.frameNo += 1;
    const tr = this.trackers;
    const errs: string[] = [];

    let hands: HandInfo[] = [];
    if (tr?.hands) {
      try {
        hands = tr.hands.detect(video, ts).map((r) => buildHand(cfg.mirror ? mirrorLandmarks(r.landmarks) : r.landmarks, r.score, w, h));
      } catch (e) {
        errs.push(`hand tracking error: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (tr?.face && (this.frameNo % 2 === 0 || !this.face?.present)) { // every 2nd frame, but every frame while no face is known
      try {
        const r = tr.face.detect(video, ts + 1);
        // pose / gaze are measured on the raw landmarks (mirroring would flip the head's x-axis); only the drawing is mirrored
        const info = r ? analyseFace(r.landmarks, w, h) : { ...NO_FACE };
        this.face = r && cfg.mirror ? mirrorFaceInfo(info, w) : info;
      } catch (e) {
        errs.push(`face tracking error: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    this.logic.frameW = w;
    this.logic.frameH = h;
    const angle = this.logic.update(hands, dt, { cameraSensitivity: cfg.cameraSensitivity, steerSmoothing: cfg.steerSmoothing }, this.cal);
    if (this.calibrator.update(dt, angle, this.face)) {
      const clean = sanitizeCalibration(this.cal) ?? { ...DEFAULT_CALIBRATION };
      this.cal = { ...clean };
      this.calibrator.cal = this.cal;
      this.onCalibrated({ ...clean });
    }
    const faceModelOk = tr?.face != null;
    if (cfg.attentionMonitor && faceModelOk) this.attention.update(this.face, dt, this.cal.yaw0, this.cal.pitch0, this.cal.gaze0);
    else {
      this.attention.reset();
      this.attention.status = cfg.attentionMonitor ? 'NO FACE MODEL' : 'OFF';
    }
    this.latencyMs = this.latencyMs * 0.85 + (this.now() - tProc) * 0.15;
    this.latest = { hands, face: this.face, frameW: w, frameH: h, mirror: cfg.mirror };
    const note = errs.length ? errs.join(' | ') : this.errorNote;
    this.state = this.makeState(hands, cfg, note, faceModelOk);
    this.publish(false);
    return true;
  }

  private makeState(hands: HandInfo[], cfg: VisionConfig, note: string, faceModelOk: boolean): VisionState {
    const c = this.calibrator;
    const l = this.logic;
    const handsOk = this.trackers?.hands != null;
    return {
      steer: l.steer, throttle: l.throttle, brake: l.brake, nitro: l.nitro, hands: hands.length, safety: l.safety && this.cameraOk,
      resuming: l.resumeT < 1 && hands.length > 0, gesture: handsOk ? l.label : 'NO HAND TRACKING', rawAngle: l.rawAngle, cameraOk: this.cameraOk,
      trackingOk: handsOk, faceModelOk, status: note || (handsOk ? 'Tracking OK' : 'Hand tracking unavailable'),
      handConf: hands.length ? hands.reduce((a, b) => a + b.score, 0) / hands.length : 0, faceOk: !!this.face && this.face.present,
      attentionWarning: this.attention.warning && cfg.attentionMonitor, awayTime: this.attention.awayT,
      lookStatus: cfg.attentionMonitor ? this.attention.status : 'OFF', fps: this.fps, latencyMs: this.latencyMs, calibrating: c.active,
      calibMessage: c.message, calibProgress: c.progress, calibStep: c.step, calibrated: cfg.calibration !== null || this.cal !== DEFAULT_CALIBRATION,
      yaw: this.face?.present ? this.face.yaw - this.cal.yaw0 : 0, pitch: this.face?.present ? this.face.pitch - this.cal.pitch0 : 0,
      gazeX: this.face?.present ? this.face.gazeX : 0.5,
    };
  }

  /** Notify React at ~15 Hz (or immediately when forced). */
  private publish(force: boolean): void {
    const t = this.now();
    if (!force && t - this.lastEmit < 66) return;
    this.lastEmit = t;
    for (const l of this.listeners) l();
  }
}
