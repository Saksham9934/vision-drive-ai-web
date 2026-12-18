// Player vehicle state and driving physics (port of game/player.py, in metres / m/s).
import { CARS, GEAR_KMH, KMH, START_TIME, V_BASE, X_LIM } from '../config/constants.ts';
import type { CarSpec } from '../config/constants.ts';

export interface Controls {
  steer: number; // -1 (left) .. +1 (right)
  throttle: number; // 0..1
  brake: number; // 0..1
  nitro: boolean;
}

export const NO_CONTROLS: Controls = { steer: 0, throttle: 0, brake: 0, nitro: false };

export interface PlayerState {
  z: number; // distance travelled along the road, m
  x: number; // normalised lateral position
  speed: number; // m/s
  steer: number;
  nitro: number;
  nitroActive: boolean;
  health: number;
  distanceM: number;
  score: number;
  overtaken: number;
  maxKmh: number;
  invuln: number;
  timeLeft: number;
  rpm: number;
  gear: number;
  offroad: boolean;
  skid: number;
  lateral: number;
  accel: number; // m/s^2 (for body pitch / audio)
}

export function newPlayer(car: CarSpec): PlayerState {
  return {
    z: 0, x: 0, speed: 0, steer: 0, nitro: car.nitro, nitroActive: false, health: 100, distanceM: 0, score: 0,
    overtaken: 0, maxKmh: 0, invuln: 0, timeLeft: START_TIME, rpm: 900, gear: 1, offroad: false, skid: 0, lateral: 0, accel: 0,
  };
}

export const kmh = (p: PlayerState): number => p.speed * KMH;

/** Advance the player one step. `curve` is the road curve value under the car, `grip` the weather grip (0.7 .. 1). */
export function stepPlayer(p: PlayerState, car: CarSpec, ctrl: Controls, dt: number, curve: number, grip: number): void {
  const prevSpeed = p.speed;
  let top = V_BASE * car.top;
  const wantNitro = ctrl.nitro && p.nitro > 1 && p.speed > V_BASE * 0.12;
  p.nitroActive = wantNitro;
  if (wantNitro) {
    p.nitro = Math.max(0, p.nitro - 26 * dt);
    top *= 1.32;
  } else {
    p.nitro = Math.min(car.nitro, p.nitro + 2.5 * dt);
  }
  const accel = (V_BASE / 5) * car.accel * (wantNitro ? 2.2 : 1);
  const target = ctrl.throttle * top;
  if (ctrl.brake > 0.05) p.speed -= V_BASE * 1.15 * ctrl.brake * car.brake * dt;
  else if (p.speed < target) p.speed += accel * dt;
  else p.speed -= (V_BASE / 7) * dt;
  p.offroad = Math.abs(p.x) > 1.05;
  if (p.offroad && p.speed > V_BASE * 0.28) p.speed -= V_BASE * 0.55 * dt;
  p.speed = Math.max(0, Math.min(p.speed, top));

  const pct = p.speed / V_BASE;
  const authority = (0.25 + 0.75 * pct) * Math.min(1, p.speed / (0.06 * V_BASE));
  const dx = 2.0 * dt * authority;
  p.steer = ctrl.steer;
  const lateral = dx * ctrl.steer * car.handling * grip;
  const drift = (dx * pct * curve * 0.3) / Math.max(0.5, grip);
  p.x = Math.max(-X_LIM, Math.min(X_LIM, p.x + lateral - drift));
  p.lateral = Math.abs(ctrl.steer) * pct + Math.abs(curve) * pct * 0.06;
  p.skid = Math.max(0, Math.min(1, (p.lateral - (0.55 / Math.max(0.6, grip)) * 0.6) * 2.5 + ctrl.brake * pct * 0.8));

  const step = p.speed * dt;
  p.z += step;
  p.distanceM += step;
  p.maxKmh = Math.max(p.maxKmh, kmh(p));
  p.invuln = Math.max(0, p.invuln - dt);
  p.timeLeft -= dt;
  p.score += dt * kmh(p) * 0.12;
  p.accel = dt > 0 ? (p.speed - prevSpeed) / dt : 0;

  // gears / rpm
  const k = kmh(p);
  let g = 0;
  while (g < GEAR_KMH.length - 2 && k >= (GEAR_KMH[g + 1] as number)) g++;
  p.gear = g + 1;
  const lo = GEAR_KMH[g] as number;
  const hi = GEAR_KMH[g + 1] as number;
  const tgt = 1100 + ((k - lo) / Math.max(1, hi - lo)) * 6200 + ctrl.throttle * 500;
  p.rpm += (Math.min(8200, tgt) - p.rpm) * Math.min(1, dt * 9);
}

/** Crash penalty. Returns the player's speed fraction before the hit. */
export function crashPlayer(p: PlayerState, hard = 1): number {
  const pct = p.speed / V_BASE;
  p.health -= (8 + 24 * pct) * hard;
  p.speed *= 0.38;
  p.invuln = 1.3;
  return pct;
}

export function carFor(index: number): CarSpec {
  return CARS[((index % CARS.length) + CARS.length) % CARS.length] as CarSpec;
}
