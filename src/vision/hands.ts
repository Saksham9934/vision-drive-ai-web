// Hand pose classification (port of vision/hand_tracking.py).
import type { HandGesture, HandInfo, Landmark } from './types.ts';

export const OPEN_RATIO = 1.62;
export const FIST_RATIO = 1.22;
export const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

/** Mirror normalised landmarks horizontally (selfie view). */
export function mirrorLandmarks(lm: Landmark[]): Landmark[] {
  return lm.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z }));
}

/** OPEN / GRIP / FIST from how far the fingertips are from the wrist relative to the knuckles. Returns [gesture, ratio]. */
export function classify(lm: Landmark[], w: number, h: number): [HandGesture, number] {
  const p = (i: number): [number, number, number] => [(lm[i] as Landmark).x * w, (lm[i] as Landmark).y * h, (lm[i] as Landmark).z * w];
  const dist = (a: [number, number, number], b: [number, number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const wrist = p(0);
  let sum = 0;
  for (const [tip, mcp] of [[8, 5], [12, 9], [16, 13], [20, 17]] as const) {
    sum += dist(p(tip), wrist) / (dist(p(mcp), wrist) + 1e-6);
  }
  const r = sum / 4;
  if (r >= OPEN_RATIO) return ['OPEN', r];
  if (r <= FIST_RATIO) return ['FIST', r];
  return ['GRIP', r];
}

export function buildHand(lm: Landmark[], score: number, w: number, h: number): HandInfo {
  const pts = lm.map((l) => [l.x * w, l.y * h] as [number, number]);
  let cx = 0;
  let cy = 0;
  for (const i of [0, 5, 9, 13, 17]) {
    cx += (pts[i] as [number, number])[0];
    cy += (pts[i] as [number, number])[1];
  }
  const [gesture, curl] = classify(lm, w, h);
  return { pts, center: [cx / 5, cy / 5], score, gesture, curl };
}
