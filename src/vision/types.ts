// Shared vision types. Landmarks are MediaPipe-style normalised points; "display space" = mirrored when the mirror option is on.
export interface Landmark { x: number; y: number; z: number }

export type HandGesture = 'OPEN' | 'GRIP' | 'FIST';

export interface HandInfo {
  pts: [number, number][]; // 21 points in pixels (display space)
  center: [number, number]; // palm centre in pixels (display space)
  score: number;
  gesture: HandGesture;
  curl: number; // mean tip/knuckle distance ratio
}

export interface FaceInfo {
  present: boolean;
  yaw: number; // deg, head turn (sign depends on mirror; only the difference to the calibrated value matters)
  pitch: number;
  roll: number;
  gazeX: number; // 0 = looking to one side, 0.5 = centred, 1 = other side
  gazeY: number;
  ear: number; // eye aspect ratio
  blink: boolean;
  nose: [number, number]; // px
  iris: [number, number][]; // px
  box: [number, number, number, number]; // px: minX, minY, maxX, maxY
}

export const NO_FACE: FaceInfo = { present: false, yaw: 0, pitch: 0, roll: 0, gazeX: 0.5, gazeY: 0.5, ear: 1, blink: false, nose: [0, 0], iris: [], box: [0, 0, 0, 0] };

export interface CalibrationData {
  angle0: number; // wheel angle (deg) when hands are level
  angleRange: number; // wheel angle (deg) that means full lock
  yaw0: number;
  pitch0: number;
  gaze0: number;
}

export const DEFAULT_CALIBRATION: CalibrationData = { angle0: 0, angleRange: 40, yaw0: 0, pitch0: 0, gaze0: 0.5 };

/** Everything the UI / game needs to know about the vision pipeline (port of the desktop ControlState). */
export interface VisionState {
  steer: number;
  throttle: number;
  brake: number;
  nitro: boolean;
  hands: number;
  safety: boolean;
  resuming: boolean;
  gesture: string;
  rawAngle: number;
  cameraOk: boolean;
  trackingOk: boolean;
  faceModelOk: boolean;
  status: string;
  handConf: number;
  faceOk: boolean;
  attentionWarning: boolean;
  awayTime: number;
  lookStatus: string;
  fps: number;
  latencyMs: number;
  calibrating: boolean;
  calibMessage: string;
  calibProgress: number;
  calibStep: number; // 0..2 while calibrating
  calibrated: boolean;
  yaw: number;
  pitch: number;
  gazeX: number;
}

export const IDLE_VISION: VisionState = {
  steer: 0, throttle: 0, brake: 0, nitro: false, hands: 0, safety: false, resuming: false, gesture: 'CAMERA OFF', rawAngle: 0, cameraOk: false,
  trackingOk: false, faceModelOk: false, status: 'AI controls are off', handConf: 0, faceOk: false, attentionWarning: false, awayTime: 0, lookStatus: '--',
  fps: 0, latencyMs: 0, calibrating: false, calibMessage: '', calibProgress: 0, calibStep: 0, calibrated: false, yaw: 0, pitch: 0, gazeX: 0.5,
};
