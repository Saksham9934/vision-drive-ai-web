// Guided calibration: centre -> full left -> full right (port of vision/calibration.py).
import { DEFAULT_CALIBRATION } from './types.ts';
import type { CalibrationData, FaceInfo } from './types.ts';

export const CALIB_STEPS: { name: 'CENTER' | 'LEFT' | 'RIGHT'; message: string; duration: number; lead: number }[] = [
  { name: 'CENTER', message: 'Hold the wheel STRAIGHT and look at the road', duration: 3.5, lead: 1.2 },
  { name: 'LEFT', message: 'Turn the wheel FULLY LEFT and hold', duration: 3.0, lead: 1.4 },
  { name: 'RIGHT', message: 'Turn the wheel FULLY RIGHT and hold', duration: 3.0, lead: 1.4 },
];

export const median = (a: number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
};

/** Accept stored calibration only when every field is a finite number in a sane range. */
export function sanitizeCalibration(d: unknown): CalibrationData | null {
  if (!d || typeof d !== 'object') return null;
  const r = d as Record<string, unknown>;
  const out = { ...DEFAULT_CALIBRATION };
  let any = false;
  for (const k of Object.keys(DEFAULT_CALIBRATION) as (keyof CalibrationData)[]) {
    const v = r[k];
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = v;
      any = true;
    }
  }
  if (!any) return null;
  out.angleRange = Math.max(18, Math.min(75, out.angleRange));
  out.angle0 = Math.max(-45, Math.min(45, out.angle0));
  out.yaw0 = Math.max(-60, Math.min(60, out.yaw0));
  out.pitch0 = Math.max(-60, Math.min(60, out.pitch0));
  out.gaze0 = Math.max(0, Math.min(1, out.gaze0));
  return out;
}

export class Calibrator {
  cal: CalibrationData;
  active = false;
  step = 0;
  t = 0;
  samples: { angle: number[]; yaw: number[]; pitch: number[]; gaze: number[]; left: number[]; right: number[] } = emptySamples();

  constructor(cal: CalibrationData) {
    this.cal = cal;
  }

  start(): void {
    this.active = true;
    this.step = 0;
    this.t = 0;
    this.samples = emptySamples();
  }
  cancel(): void {
    this.active = false;
  }
  get message(): string {
    return this.active ? (CALIB_STEPS[this.step] as (typeof CALIB_STEPS)[number]).message : '';
  }
  get progress(): number {
    if (!this.active) return 0;
    return Math.min(1, this.t / (CALIB_STEPS[this.step] as (typeof CALIB_STEPS)[number]).duration);
  }
  get sampling(): boolean {
    return this.active && this.t >= (CALIB_STEPS[this.step] as (typeof CALIB_STEPS)[number]).lead;
  }

  /** angle: current wheel angle (deg) or null. Returns true on the frame the calibration finishes. */
  update(dt: number, angle: number | null, face: FaceInfo | null): boolean {
    if (!this.active) return false;
    this.t += dt;
    const st = CALIB_STEPS[this.step] as (typeof CALIB_STEPS)[number];
    if (this.t >= st.lead && angle !== null) {
      if (st.name === 'CENTER') this.samples.angle.push(angle);
      else if (st.name === 'LEFT') this.samples.left.push(angle);
      else this.samples.right.push(angle);
    }
    if (st.name === 'CENTER' && this.t >= st.lead && face && face.present) {
      this.samples.yaw.push(face.yaw);
      this.samples.pitch.push(face.pitch);
      this.samples.gaze.push(face.gazeX);
    }
    if (this.t >= st.duration) {
      this.step += 1;
      this.t = 0;
      if (this.step >= CALIB_STEPS.length) {
        this.finish();
        return true;
      }
    }
    return false;
  }

  private finish(): void {
    const s = this.samples;
    const c = this.cal;
    if (s.angle.length > 5) c.angle0 = median(s.angle);
    if (s.yaw.length > 5) {
      c.yaw0 = median(s.yaw);
      c.pitch0 = median(s.pitch);
      c.gaze0 = median(s.gaze);
    }
    const spans: number[] = [];
    for (const key of ['left', 'right'] as const) {
      if (s[key].length > 5) spans.push(Math.abs(median(s[key]) - c.angle0));
    }
    if (spans.length) c.angleRange = Math.max(18, Math.min(75, spans.reduce((a, b) => a + b, 0) / spans.length));
    this.active = false;
  }
}

function emptySamples() {
  return { angle: [] as number[], yaw: [] as number[], pitch: [] as number[], gaze: [] as number[], left: [] as number[], right: [] as number[] };
}
