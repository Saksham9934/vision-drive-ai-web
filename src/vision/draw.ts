// Canvas overlay for the vision panel: hand skeletons, wheel axis, face box + iris, nitro zone. Coordinates are display space.
import { HAND_CONNECTIONS } from './hands.ts';
import type { LatestVision } from './VisionEngine.ts';
import type { HandGesture, VisionState } from './types.ts';

const GESTURE_COLOR: Record<HandGesture, string> = { OPEN: '#ffd700', GRIP: '#3cc8ff', FIST: '#ff4646' };

export interface Ctx2D {
  clearRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, r: number, a0: number, a1: number): void;
  stroke(): void;
  fill(): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  setLineDash(d: number[]): void;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  fillStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  globalAlpha: number;
}

export function drawVision(ctx: Ctx2D, w: number, h: number, latest: LatestVision, st: VisionState): void {
  ctx.lineWidth = 2; // the caller has already drawn the (mirrored) camera image underneath
  // nitro zone: both hands above this line for a moment
  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = 'rgba(80,160,255,0.55)';
  ctx.beginPath();
  ctx.moveTo(0, 0.17 * h);
  ctx.lineTo(w, 0.17 * h);
  ctx.stroke();
  ctx.setLineDash([]);

  const f = latest.face;
  if (f && f.present) {
    ctx.strokeStyle = st.attentionWarning ? '#ff3d3d' : 'rgba(53,224,138,0.9)';
    ctx.lineWidth = 2;
    ctx.strokeRect(f.box[0], f.box[1], f.box[2] - f.box[0], f.box[3] - f.box[1]);
    ctx.fillStyle = '#19e3ff';
    for (const [x, y] of f.iris) {
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(f.nose[0], f.nose[1], 3, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const hand of latest.hands) {
    const col = GESTURE_COLOR[hand.gesture];
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    for (const [a, b] of HAND_CONNECTIONS) {
      const pa = hand.pts[a];
      const pb = hand.pts[b];
      if (!pa || !pb) continue;
      ctx.beginPath();
      ctx.moveTo(pa[0], pa[1]);
      ctx.lineTo(pb[0], pb[1]);
      ctx.stroke();
    }
    ctx.fillStyle = col;
    for (const p of hand.pts) {
      ctx.beginPath();
      ctx.arc(p[0], p[1], 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(hand.center[0], hand.center[1], 7, 0, Math.PI * 2);
    ctx.fill();
  }

  // wheel axis between the two outer hands
  if (latest.hands.length >= 2) {
    const hs = [...latest.hands].sort((a, b) => a.center[0] - b.center[0]);
    const a = hs[0]!.center;
    const b = hs[hs.length - 1]!.center;
    ctx.strokeStyle = st.safety ? '#ff3d3d' : '#19e3ff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }
}
