// Hands -> driving controls (port of GestureController.update_controls). Pure: no camera, no DOM.
import type { CalibrationData, HandInfo } from './types.ts';

export type GestureMode = 'WHEEL' | 'ACCEL' | 'ACCEL_LIGHT' | 'BRAKE';

export const GESTURE_TEXT: Record<GestureMode, string> = {
  ACCEL: 'OPEN PALM: ACCELERATE', ACCEL_LIGHT: 'ACCELERATE (LIGHT)', BRAKE: 'FIST: BRAKE', WHEEL: 'WHEEL HOLD: STEERING',
};

export interface LogicSettings {
  cameraSensitivity: number; // 0.5 .. 2
  steerSmoothing: number; // 0.3 .. 2
}

export class GestureControlLogic {
  steer = 0;
  throttle = 0;
  brake = 0;
  lastAngle = 0;
  glitch = 0;
  gestHist: GestureMode[] = [];
  noHandsT = 0;
  safety = false;
  resumeT = 1;
  nitroT = 0;
  rawAngle = 0;
  mode: GestureMode = 'WHEEL';
  label = 'NO HANDS';
  frameW: number;
  frameH: number;

  constructor(frameW = 640, frameH = 480) {
    this.frameW = frameW;
    this.frameH = frameH;
  }

  reset(): void {
    this.steer = this.throttle = this.brake = 0;
    this.lastAngle = this.rawAngle = 0;
    this.glitch = 0;
    this.gestHist = [];
    this.noHandsT = 0;
    this.safety = false;
    this.resumeT = 1;
    this.nitroT = 0;
    this.mode = 'WHEEL';
    this.label = 'NO HANDS';
  }

  /** Returns the wheel angle in degrees (two hands) or null. `hands` are in display (mirrored) pixel space of frameW x frameH. */
  update(hands: HandInfo[], dt: number, s: LogicSettings, cal: CalibrationData): number | null {
    const n = hands.length;
    let angle: number | null = null;
    let steerTarget = 0;
    let throttleT = 0;
    let brakeT = 0;
    let steerRate = 10 * s.steerSmoothing;
    if (n) {
      this.noHandsT = 0;
      if (this.safety) {
        this.safety = false;
        this.resumeT = 0;
      }
      this.resumeT = Math.min(1, this.resumeT + dt);
      const gs = hands.map((h) => h.gesture);
      const hs = [...hands].sort((a, b) => a.center[0] - b.center[0]);
      let sep = 1;
      if (n >= 2) {
        const a = (hs[0] as HandInfo).center;
        const b = (hs[hs.length - 1] as HandInfo).center;
        angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
        sep = Math.hypot(b[0] - a[0], b[1] - a[1]) / this.frameW;
        if (Math.abs(angle - this.lastAngle) > 55 && this.glitch < 4) {
          this.glitch += 1; // tracking glitch / hand swap: keep the last angle for a few frames
          angle = this.lastAngle;
        } else {
          this.glitch = 0;
        }
        this.lastAngle = angle;
        this.rawAngle = angle - cal.angle0;
        let rel = this.rawAngle;
        const dead = 3.5;
        rel = Math.abs(rel) < dead ? 0 : rel - Math.sign(rel) * dead;
        const norm = Math.max(-1, Math.min(1, rel / (Math.max(10, cal.angleRange - dead) / s.cameraSensitivity)));
        steerTarget = Math.sign(norm) * Math.abs(norm) ** 1.15;
      } else {
        steerRate = 3;
        this.rawAngle = 0;
      }
      let raw: GestureMode;
      if (gs.includes('FIST') || (n >= 2 && sep < 0.13)) raw = 'BRAKE';
      else if (gs.every((g) => g === 'OPEN')) raw = 'ACCEL';
      else if (gs.includes('OPEN')) raw = 'ACCEL_LIGHT';
      else raw = 'WHEEL';
      this.gestHist.push(raw);
      if (this.gestHist.length > 4) this.gestHist.shift();
      this.mode = mostCommon(this.gestHist);
      throttleT = { ACCEL: 1, ACCEL_LIGHT: 0.65, WHEEL: 0.35, BRAKE: 0 }[this.mode];
      brakeT = this.mode === 'BRAKE' ? 1 : 0;
      throttleT *= this.resumeT;
      this.label = n >= 2 ? GESTURE_TEXT[this.mode] : 'ONE HAND: STEERING CENTERING';
      // nitro: both hands raised near the top of the frame
      if (n >= 2 && hands.every((h) => h.center[1] < 0.17 * this.frameH)) this.nitroT += dt;
      else this.nitroT = 0;
    } else {
      this.noHandsT += dt;
      this.nitroT = 0;
      this.gestHist = [];
      if (this.noHandsT > 0.5) {
        this.safety = true;
        brakeT = 0.45;
        throttleT = 0;
        this.label = 'HANDS LOST - SAFETY SLOWDOWN';
      } else {
        throttleT = this.throttle;
        this.label = 'NO HANDS';
      }
      steerRate = 3;
    }
    // smoothing + rate limiting: prevents sudden unwanted steering
    const k = 1 - Math.exp(-dt * steerRate);
    const step = (steerTarget - this.steer) * k;
    const lim = 4 * dt;
    this.steer += Math.max(-lim, Math.min(lim, step));
    this.throttle += (throttleT - this.throttle) * (1 - Math.exp(-dt * 6));
    this.brake += (brakeT - this.brake) * (1 - Math.exp(-dt * 12));
    return angle;
  }

  get nitro(): boolean {
    return this.nitroT > 0.35;
  }
}

/** Most frequent value; ties go to the value seen first (like Python's Counter.most_common). */
export function mostCommon<T>(items: T[]): T {
  const counts = new Map<T, number>();
  for (const it of items) counts.set(it, (counts.get(it) ?? 0) + 1);
  let best = items[0] as T;
  let bestN = -1;
  for (const [k, c] of counts) {
    if (c > bestN) {
      best = k;
      bestN = c;
    }
  }
  return best;
}
