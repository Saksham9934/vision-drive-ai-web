// Face analysis from MediaPipe face-mesh landmarks: head pose, eye aspect ratio (blink), gaze. Port of vision/face_tracking.py,
// except head pose uses the 3-D landmarks directly (no OpenCV solvePnP in the browser).
import type { FaceInfo, Landmark } from './types.ts';

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export const BLINK_EAR = 0.16;

/**
 * Head pose (yaw, pitch, roll in degrees) from 3-D face landmarks in a y-down, z-away-from-camera frame (pixels for x / y,
 * z scaled like x). Face axes: right = cheek(454) - cheek(234), down = chin(152) - forehead(10).
 */
export function headPose(lm: Landmark[], w: number, h: number): { yaw: number; pitch: number; roll: number } {
  const P = (i: number): V3 => [(lm[i] as Landmark).x * w, (lm[i] as Landmark).y * h, (lm[i] as Landmark).z * w];
  const xAxis = norm(sub(P(454), P(234))); // face's left -> right across the cheeks
  const yRaw = sub(P(152), P(10)); // forehead -> chin
  const yAxis = norm(sub(yRaw, [xAxis[0] * dot(yRaw, xAxis), xAxis[1] * dot(yRaw, xAxis), xAxis[2] * dot(yRaw, xAxis)]));
  const zAxis = norm(cross(xAxis, yAxis)); // pointing out of the face (towards the camera when looking straight)
  // With the face looking at the camera: xAxis ~ (1,0,0), yAxis ~ (0,1,0), zAxis ~ (0,0,-1) in this frame.
  const yaw = (Math.atan2(xAxis[2], xAxis[0]) * 180) / Math.PI;
  const pitch = (Math.atan2(-yAxis[2], yAxis[1]) * 180) / Math.PI;
  const roll = (Math.atan2(xAxis[1], xAxis[0]) * 180) / Math.PI;
  void zAxis;
  return { yaw, pitch, roll };
}

const d2 = (a: Landmark, b: Landmark, w: number, h: number) => Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);

function ear(lm: Landmark[], a: number, b: number, c: number, d: number, e: number, f: number, w: number, h: number): number {
  const L = (i: number) => lm[i] as Landmark;
  const v = d2(L(a), L(b), w, h) + d2(L(c), L(d), w, h);
  const hz = d2(L(e), L(f), w, h) * 2 + 1e-6;
  return v / hz;
}

/** Mirror a face's drawing coordinates (selfie view). Pose and gaze are always measured on the un-mirrored landmarks. */
export function mirrorFaceInfo(f: FaceInfo, w: number): FaceInfo {
  return {
    ...f,
    nose: [w - f.nose[0], f.nose[1]],
    iris: f.iris.map(([x, y]) => [w - x, y] as [number, number]),
    box: [w - f.box[2], f.box[1], w - f.box[0], f.box[3]],
  };
}

/** Full analysis of one face (landmarks normalised, 468 or 478 points) in a w x h frame. */
export function analyseFace(lm: Landmark[], w: number, h: number): FaceInfo {
  const L = (i: number) => lm[i] as Landmark;
  const pose = headPose(lm, w, h);
  const earL = ear(lm, 159, 145, 158, 153, 33, 133, w, h);
  const earR = ear(lm, 386, 374, 385, 380, 362, 263, w, h);
  const earV = (earL + earR) / 2;
  let gazeX = 0.5;
  let gazeY = 0.5;
  const iris: [number, number][] = [];
  if (lm.length >= 478) {
    // Iris position between the eye corners (0 = outer corner, 1 = inner corner). The two eyes face opposite ways, so the second
    // ratio is flipped: both then grow when the eyes move towards the image's right. (The desktop version averaged them
    // un-flipped, which cancelled any sideways gaze out.)
    const ratio = (ir: number, outer: number, inner: number): number => {
      const span = (L(inner).x - L(outer).x) * w;
      return Math.abs(span) > 1e-3 ? ((L(ir).x - L(outer).x) * w) / span : 0.5;
    };
    gazeX = (ratio(468, 33, 133) + (1 - ratio(473, 263, 362))) / 2;
    const up = (L(159).y + L(386).y) / 2;
    const lo = (L(145).y + L(374).y) / 2;
    gazeY = ((L(468).y + L(473).y) / 2 - up) / (lo - up + 1e-9);
    iris.push([L(468).x * w, L(468).y * h], [L(473).x * w, L(473).y * h]);
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of lm) {
    minX = Math.min(minX, p.x * w);
    maxX = Math.max(maxX, p.x * w);
    minY = Math.min(minY, p.y * h);
    maxY = Math.max(maxY, p.y * h);
  }
  return {
    present: true, yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll, gazeX, gazeY, ear: earV, blink: earV < BLINK_EAR,
    nose: [L(1).x * w, L(1).y * h], iris, box: [minX, minY, maxX, maxY],
  };
}
