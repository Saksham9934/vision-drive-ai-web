// Pure mixing maths for the engine: which loops play, at what playbackRate and level. Unit-tested; the AudioManager only applies it.
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

export interface AnchorMix {
  rate: number; // playbackRate that makes this anchor's loop run at the requested RPM
  on: number; // level of the on-throttle layer
  off: number; // level of the off-throttle layer
  active: boolean;
}

/**
 * eff = real RPM of each anchor loop (ascending). Two neighbouring anchors are crossfaded equal-power in log-RPM, both pitched to
 * the exact RPM with playbackRate (so the pitch glides smoothly instead of stepping). Throttle blends the on / off layers.
 */
export function engineMix(rpm: number, throttle: number, eff: number[]): AnchorMix[] {
  const n = eff.length;
  const out: AnchorMix[] = eff.map(() => ({ rate: 1, on: 0, off: 0, active: false }));
  if (n === 0) return out;
  const r = Math.max(rpm, 1);
  if (n === 1) {
    out[0] = { rate: r / (eff[0] as number), on: 0.1 + 0.9 * clamp(throttle), off: 1 - 0.9 * clamp(throttle), active: true };
    return out;
  }
  let lo = 0;
  while (lo < n - 2 && r >= (eff[lo + 1] as number)) lo++;
  const e0 = eff[lo] as number;
  const e1 = eff[lo + 1] as number;
  const w = clamp(Math.log(r / e0) / Math.log(e1 / e0));
  const thr = clamp(throttle);
  const on = 0.1 + 0.9 * thr;
  const off = 1 - 0.9 * thr;
  const a0 = Math.cos((w * Math.PI) / 2);
  const a1 = Math.sin((w * Math.PI) / 2);
  out[lo] = { rate: r / e0, on: on * a0, off: off * a0, active: true };
  out[lo + 1] = { rate: r / e1, on: on * a1, off: off * a1, active: true };
  return out;
}

export const SPEED_OF_SOUND = 343;

/** Doppler playback-rate factor for a source approaching (+) or receding (-) at `approach` m/s. Clamped to keep it musical. */
export function dopplerRate(approach: number): number {
  return clamp(SPEED_OF_SOUND / (SPEED_OF_SOUND - clamp(approach, -150, 150)), 0.88, 1.15);
}

/** Level of a sound source by distance: 1 at 0 m falling to 0 at maxDist (power curve). */
export function distanceGain(dist: number, maxDist: number, power = 1.5): number {
  return Math.max(0, 1 - Math.abs(dist) / maxDist) ** power;
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
