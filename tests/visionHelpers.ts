import type { FaceInfo, HandGesture, HandInfo, Landmark } from '../src/vision/types.ts';
import { NO_FACE } from '../src/vision/types.ts';

export const FW = 640;
export const FH = 480;

export const hand = (x: number, y: number, gesture: HandGesture = 'OPEN', score = 0.9): HandInfo => ({
  pts: [], center: [x, y], score, gesture, curl: gesture === 'OPEN' ? 1.9 : gesture === 'FIST' ? 1.0 : 1.4,
});

/** Run the logic for `secs` seconds at 30 fps with the same hands each frame. */
export const frames = <T>(secs: number, fn: (i: number, dt: number) => T, fps = 30): T | undefined => {
  let last: T | undefined;
  for (let i = 0; i < Math.round(secs * fps); i++) last = fn(i, 1 / fps);
  return last;
};

/** A synthetic 21-point hand: wrist at (cx, cy) pixels, knuckles 80 px away, fingertips `ratio` x further. */
export function syntheticHand(cx: number, cy: number, ratio: number, w = FW, h = FH): Landmark[] {
  const lm: Landmark[] = Array.from({ length: 21 }, () => ({ x: cx / w, y: cy / h, z: 0 }));
  const fingers: [number, number, number][] = [[5, 8, -30], [9, 12, -10], [13, 16, 10], [17, 20, 30]];
  for (const [mcp, tip, dx] of fingers) {
    const m = { x: cx + dx, y: cy - 80 };
    lm[mcp] = { x: m.x / w, y: m.y / h, z: 0 };
    const len = Math.hypot(m.x - cx, m.y - cy);
    const dir = { x: (m.x - cx) / len, y: (m.y - cy) / len };
    lm[tip] = { x: (cx + dir.x * len * ratio) / w, y: (cy + dir.y * len * ratio) / h, z: 0 };
  }
  return lm;
}

export const face = (o: Partial<FaceInfo> = {}): FaceInfo => ({ ...NO_FACE, present: true, ear: 0.3, ...o });

/** Face landmarks built from a rough 3-D head model (mm), rotated and projected into a w x h frame. Indices follow MediaPipe's mesh. */
export function syntheticFace(opts: { yaw?: number; pitch?: number; roll?: number; eyeOpen?: number; irisShift?: number; iris?: boolean } = {}, w = FW, h = FH): Landmark[] {
  const { yaw = 0, pitch = 0, roll = 0, eyeOpen = 9, irisShift = 0, iris = true } = opts;
  const model = new Map<number, [number, number, number]>();
  model.set(234, [-70, 0, 20]); model.set(454, [70, 0, 20]); model.set(10, [0, -90, 20]); model.set(152, [0, 95, 20]); model.set(1, [0, 10, -30]);
  // left eye (image left): outer 33, inner 133, upper 159/158, lower 145/153
  model.set(33, [-45, -30, 0]); model.set(133, [-15, -28, 0]);
  model.set(159, [-30, -30 - eyeOpen / 2, -2]); model.set(145, [-30, -30 + eyeOpen / 2, -2]);
  model.set(158, [-24, -30 - eyeOpen / 2, -2]); model.set(153, [-24, -30 + eyeOpen / 2, -2]);
  // right eye: outer 263, inner 362, upper 386/385, lower 374/380
  model.set(263, [45, -30, 0]); model.set(362, [15, -28, 0]);
  model.set(386, [30, -30 - eyeOpen / 2, -2]); model.set(374, [30, -30 + eyeOpen / 2, -2]);
  model.set(385, [24, -30 - eyeOpen / 2, -2]); model.set(380, [24, -30 + eyeOpen / 2, -2]);
  model.set(468, [-30 + irisShift, -30, -3]); model.set(473, [30 + irisShift, -30, -3]);
  const rad = (d: number) => (d * Math.PI) / 180;
  const rot = ([x0, y0, z0]: [number, number, number]): [number, number, number] => {
    let [x, y, z] = [x0, y0, z0];
    // yaw (about y), then pitch (about x), then roll (about z); conventions chosen so headPose() returns +yaw / +pitch / +roll
    [x, z] = [x * Math.cos(rad(yaw)) - z * Math.sin(rad(yaw)), x * Math.sin(rad(yaw)) + z * Math.cos(rad(yaw))];
    [y, z] = [y * Math.cos(rad(pitch)) + z * Math.sin(rad(pitch)), -y * Math.sin(rad(pitch)) + z * Math.cos(rad(pitch))];
    [x, y] = [x * Math.cos(rad(roll)) - y * Math.sin(rad(roll)), x * Math.sin(rad(roll)) + y * Math.cos(rad(roll))];
    return [x, y, z];
  };
  const n = iris ? 478 : 468;
  const lm: Landmark[] = Array.from({ length: n }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  const k = 3; // px per mm
  for (const [i, p] of model) {
    if (!iris && i >= 468) continue;
    const [x, y, z] = rot(p);
    lm[i] = { x: (w / 2 + x * k) / w, y: (h / 2 + y * k) / h, z: (z * k) / w };
  }
  return lm;
}
