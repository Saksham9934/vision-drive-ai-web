// Engine sound profiles for the three cars (same models as the desktop game's synthesised engines).
export interface EngineProfile {
  name: string;
  cyl: number;
  banks: string; // exhaust bank of each cylinder in firing order (L / R)
  noise: number; // combustion + intake noise amount
  turbo: boolean;
  pops: number; // exhaust pop frequency on lift-off
  lope: number; // idle lope (cam overlap roughness)
  whine: number; // electric-motor whine (hybrid)
  fc: number; // exhaust brightness (low-pass corner, Hz)
  ft: number;
  tilt: number; // spectral slope
  jitT: number; // firing time jitter at idle (ms)
  jitA: number; // firing level jitter at idle
  pipe: [number, number, number][]; // fixed exhaust / body resonances: [Hz, Q, gain]
}

export const RPM_LO = 900;
export const RPM_HI = 8200;

export const PROFILES: EngineProfile[] = [
  { name: 'V8', cyl: 8, banks: 'LRRLRLLR', noise: 0.2, turbo: false, pops: 0.6, lope: 0.35, whine: 0, fc: 3300, ft: 260, tilt: 0.8, jitT: 0.4, jitA: 0.1,
    pipe: [[72, 3, 1], [145, 4, 0.9], [215, 5, 0.8], [430, 5, 0.7], [780, 6, 0.55], [1350, 6, 0.4], [2400, 6, 0.3]] },
  { name: 'V10', cyl: 10, banks: 'LRLRLRLRLR', noise: 0.15, turbo: false, pops: 1.0, lope: 0.05, whine: 0, fc: 5200, ft: 420, tilt: 0.55, jitT: 0.18, jitA: 0.05,
    pipe: [[95, 3.5, 0.8], [210, 5, 0.9], [330, 6, 0.8], [640, 6, 0.8], [1100, 7, 0.7], [1900, 7, 0.6], [3200, 7, 0.4]] },
  { name: 'HYBRID', cyl: 8, banks: 'LRLRLRLR', noise: 0.12, turbo: true, pops: 1.4, lope: 0.1, whine: 0.35, fc: 4300, ft: 330, tilt: 0.65, jitT: 0.22, jitA: 0.06,
    pipe: [[85, 3.5, 0.8], [170, 4.5, 0.8], [260, 5, 0.7], [520, 6, 0.7], [980, 6, 0.55], [1700, 7, 0.45], [2900, 7, 0.3]] },
];

/** Target RPMs of the recorded-style loops. Playback rate does the fine tuning, so a handful is enough. */
export const ANCHORS = 9;
export const ANCHOR_RPM: number[] = Array.from({ length: ANCHORS }, (_, i) => RPM_LO * (RPM_HI / RPM_LO) ** (i / (ANCHORS - 1)));
