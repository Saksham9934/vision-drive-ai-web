// Keyboard + touch input -> Controls. No DOM access except attach(), so everything else is unit-testable.
import type { Controls } from '../game/player.ts';

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Move `cur` toward `target` by at most `maxStep`. */
export function approach(cur: number, target: number, maxStep: number): number {
  if (cur < target) return Math.min(target, cur + maxStep);
  return Math.max(target, cur - maxStep);
}

const KEY_LEFT = ['ArrowLeft', 'KeyA'];
const KEY_RIGHT = ['ArrowRight', 'KeyD'];
const KEY_GAS = ['ArrowUp', 'KeyW'];
const KEY_BRAKE = ['ArrowDown', 'KeyS'];
const KEY_NITRO = ['ShiftLeft', 'ShiftRight', 'Space'];
export const KEY_PAUSE = ['Escape', 'KeyP'];

export class KeyboardInput {
  down = new Set<string>();
  state: Controls = { steer: 0, throttle: 0, brake: 0, nitro: false };
  sensitivity = 1;

  press(code: string): void {
    this.down.add(code);
  }
  release(code: string): void {
    this.down.delete(code);
  }
  clear(): void {
    this.down.clear();
  }
  any(codes: string[]): boolean {
    return codes.some((c) => this.down.has(c));
  }
  get steerKeys(): boolean {
    return this.any(KEY_LEFT) || this.any(KEY_RIGHT);
  }
  get gasKey(): boolean {
    return this.any(KEY_GAS);
  }
  get brakeKey(): boolean {
    return this.any(KEY_BRAKE);
  }

  /** Smoothed controls for this frame. */
  update(dt: number): Controls {
    const s = this.state;
    const dir = (this.any(KEY_RIGHT) ? 1 : 0) - (this.any(KEY_LEFT) ? 1 : 0);
    const target = dir * clamp(this.sensitivity, 0.3, 1.5);
    // quick return to centre, slightly slower build-up so taps do not snap the wheel
    const rate = dir === 0 || Math.sign(dir) !== Math.sign(s.steer) ? 7 : 4.5;
    s.steer = clamp(approach(s.steer, clamp(target, -1, 1), rate * dt), -1, 1);
    s.throttle = approach(s.throttle, this.any(KEY_GAS) ? 1 : 0, (this.any(KEY_GAS) ? 3.5 : 6) * dt);
    s.brake = approach(s.brake, this.any(KEY_BRAKE) ? 1 : 0, (this.any(KEY_BRAKE) ? 6 : 8) * dt);
    s.nitro = this.any(KEY_NITRO);
    return s;
  }

  attach(target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>, onPause: () => void, onCalibrate?: () => void): () => void {
    const handled = [...KEY_LEFT, ...KEY_RIGHT, ...KEY_GAS, ...KEY_BRAKE, ...KEY_NITRO];
    const kd = (e: Event) => {
      const ev = e as KeyboardEvent;
      if (KEY_PAUSE.includes(ev.code)) {
        if (!ev.repeat) onPause();
        return;
      }
      if (ev.code === 'KeyC' && onCalibrate) {
        if (!ev.repeat) onCalibrate();
        return;
      }
      if (handled.includes(ev.code)) {
        ev.preventDefault();
        this.press(ev.code);
      }
    };
    const ku = (e: Event) => this.release((e as KeyboardEvent).code);
    const blur = () => this.clear();
    target.addEventListener('keydown', kd);
    target.addEventListener('keyup', ku);
    target.addEventListener('blur', blur);
    return () => {
      target.removeEventListener('keydown', kd);
      target.removeEventListener('keyup', ku);
      target.removeEventListener('blur', blur);
    };
  }
}

/** Angle (deg) of a pointer around a wheel centre: 0 = straight up, clockwise positive. */
export function wheelAngle(cx: number, cy: number, px: number, py: number): number {
  return (Math.atan2(px - cx, -(py - cy)) * 180) / Math.PI;
}

export class TouchInput {
  steerTarget = 0; // from the on-screen wheel
  wheelDeg = 0;
  gas = false;
  brakeOn = false;
  nitroOn = false;
  dragging = false;
  state: Controls = { steer: 0, throttle: 0, brake: 0, nitro: false };
  maxDeg = 100;

  setWheelFromPointer(cx: number, cy: number, px: number, py: number): void {
    this.wheelDeg = clamp(wheelAngle(cx, cy, px, py), -this.maxDeg, this.maxDeg);
    this.steerTarget = this.wheelDeg / this.maxDeg;
    this.dragging = true;
  }
  releaseWheel(): void {
    this.dragging = false;
    this.steerTarget = 0;
  }
  update(dt: number): Controls {
    const s = this.state;
    s.steer = clamp(approach(s.steer, this.steerTarget, (this.dragging ? 14 : 7) * dt), -1, 1);
    if (!this.dragging) this.wheelDeg = s.steer * this.maxDeg;
    s.throttle = approach(s.throttle, this.gas ? 1 : 0, (this.gas ? 4 : 6) * dt);
    s.brake = approach(s.brake, this.brakeOn ? 1 : 0, 8 * dt);
    s.nitro = this.nitroOn;
    return s;
  }
}

/** Combine two input sources (keyboard + touch, later gestures). */
export function mergeControls(a: Controls, b: Controls): Controls {
  return {
    steer: clamp(a.steer + b.steer, -1, 1),
    throttle: Math.max(a.throttle, b.throttle),
    brake: Math.max(a.brake, b.brake),
    nitro: a.nitro || b.nitro,
  };
}

export interface Overrides {
  steer: boolean; // a steering key is held or the touch wheel is being dragged
  gas: boolean;
  brake: boolean;
}

/**
 * Merge AI (webcam) controls with keyboard / touch. Like the desktop game, keys always win over the camera on the axis they
 * control, so the player can take over at any moment; without AI controls this is just keyboard + touch.
 */
export function combineInputs(ai: Controls | null, manual: Controls, over: Overrides): Controls {
  if (!ai) return manual;
  const gas = over.gas;
  return {
    steer: over.steer ? manual.steer : ai.steer,
    throttle: gas ? manual.throttle : ai.throttle,
    brake: gas ? (over.brake ? manual.brake : 0) : over.brake ? manual.brake : ai.brake,
    nitro: ai.nitro || manual.nitro,
  };
}
