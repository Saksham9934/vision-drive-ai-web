// Procedural road: the same 15 sections as the desktop game, in 4 m segments, with real 3D heading + elevation.
import { CURVE_K, ELEV_K, SEG_M } from '../config/constants.ts';
import { Rng } from './rng.ts';

const easeIn = (a: number, b: number, p: number) => a + (b - a) * p * p;
const easeOut = (a: number, b: number, p: number) => a + (b - a) * (1 - (1 - p) * (1 - p));
const easeInOut = (a: number, b: number, p: number) => a + (b - a) * (-Math.cos(p * Math.PI) / 2 + 0.5);

export type DecorKind = 'light' | 'sign' | 'neon' | 'building' | 'palm' | 'bush' | 'shop' | 'board' | 'bridge';
export interface Decor {
  kind: DecorKind;
  variant: number;
  off: number; // normalised lateral offset (1 = road edge)
}

export interface RoadPath {
  first: number; // absolute segment index of the first boundary
  count: number; // number of boundaries
  x: Float64Array; // lateral (right +) in the player's frame, metres
  z: Float64Array; // forward distance in the player's frame, metres
  y: Float64Array; // height relative to the player's ground, metres
  h: Float64Array; // heading (rad, right turn +) of the segment starting at the boundary
}

const SECTIONS: [number, number, number, number, number][] = [
  [30, 30, 30, 0, 0], [25, 25, 25, 0, 20], [25, 40, 25, 3, -8], [20, 30, 20, -4, -12], [30, 40, 30, 0, 0],
  [25, 35, 25, -3, 15], [25, 35, 25, 4, -15], [20, 20, 20, 0, 0], [30, 45, 30, -2, 25], [30, 60, 30, 0, -25],
  [25, 30, 25, 5, 0], [25, 30, 25, -5, 0], [20, 40, 20, 2, 10], [20, 40, 20, -2, -10], [40, 60, 40, 0, 0],
];
const TUNNELS: [number, number][] = [[330, 410], [905, 975]];

export class Road {
  n = 0;
  length = 0;
  curve: number[] = [];
  dElev: number[] = []; // metres of climb across each segment
  pothole: (number | null)[] = [];
  tunnel: boolean[] = [];
  decor: Decor[][] = [];

  constructor(seed = 11) {
    let yUnits = 0;
    const rawY: number[] = [];
    const add = (curve: number, y: number) => {
      this.curve.push(curve);
      rawY.push(y - yUnits);
      yUnits = y;
    };
    for (const [enter, hold, leave, curve, y] of SECTIONS) {
      const start = yUnits;
      const end = yUnits + y * 200;
      const total = enter + hold + leave;
      for (let k = 0; k < enter; k++) add(easeIn(0, curve, k / enter), easeInOut(start, end, k / total));
      for (let k = 0; k < hold; k++) add(curve, easeInOut(start, end, (enter + k) / total));
      for (let k = 0; k < leave; k++) add(easeOut(curve, 0, k / leave), easeInOut(start, end, (enter + hold + k) / total));
    }
    this.n = this.curve.length;
    this.length = this.n * SEG_M;
    this.dElev = rawY.map((d) => (d / 200) * SEG_M * ELEV_K);
    this.decorate(new Rng(seed));
  }

  private decorate(rng: Rng): void {
    const n = this.n;
    for (let i = 0; i < n; i++) {
      this.tunnel.push(TUNNELS.some(([a, b]) => i >= a && i < b));
      this.decor.push([]);
      this.pothole.push(null);
    }
    for (let i = 0; i < n; i++) {
      if (!this.tunnel[i] && i > 40 && rng.next() < 0.012) this.pothole[i] = rng.pick([-0.75, -0.25, 0.25, 0.75]);
    }
    for (let i = 0; i < n; i++) {
      if (this.tunnel[i]) continue;
      const d = this.decor[i] as Decor[];
      const zone = Math.floor(i / 110) % 4; // 0 palm boulevard, 1 downtown, 2 shops, 3 mixed
      if (i % 8 === 0) {
        d.push({ kind: 'light', variant: 0, off: -1.18 }, { kind: 'light', variant: 0, off: 1.18 });
      }
      const step = zone === 0 ? 8 : 4;
      if (i % step === 0) {
        const side = Math.floor(i / step) % 2 === 0 ? -1 : 1;
        d.push({ kind: 'building', variant: rng.int(12), off: side * (2.0 + rng.next() * 3.0 + (zone === 0 ? 1.2 : 0)) });
      }
      if (i % 8 === 2 && rng.next() < 0.7) d.push({ kind: 'building', variant: rng.int(12), off: (rng.chance(0.5) ? -1 : 1) * (5.8 + rng.next() * 3.5) });
      if ((zone === 0 || zone === 3) && i % 5 === 1) d.push({ kind: 'palm', variant: rng.int(3), off: (rng.chance(0.5) ? -1 : 1) * (1.4 + rng.next() * 0.25) });
      if ((zone === 0 || zone === 3) && i % 5 === 3) d.push({ kind: 'bush', variant: rng.int(3), off: (rng.chance(0.5) ? -1 : 1) * (1.3 + rng.next() * 0.2) });
      if (zone === 2 && i % 9 === 4) d.push({ kind: 'shop', variant: rng.int(8), off: (rng.chance(0.5) ? -1 : 1) * (2.1 + rng.next() * 0.4) });
      if (i % 55 === 20) d.push({ kind: 'board', variant: rng.int(6), off: (rng.chance(0.5) ? -1 : 1) * (1.9 + rng.next() * 0.7) });
      if (i % 45 === 10) d.push({ kind: 'sign', variant: rng.int(6), off: (rng.chance(0.5) ? -1 : 1) * 1.5 });
      if (i % 30 === 15) d.push({ kind: 'neon', variant: rng.int(6), off: (rng.chance(0.5) ? -1 : 1) * (1.5 + rng.next() * 0.8) });
      if (i % 260 === 150) d.push({ kind: 'bridge', variant: 0, off: 0 });
    }
  }

  /** Segment index (wrapped) of a distance. */
  segIndex(z: number): number {
    const i = Math.floor(z / SEG_M) % this.n;
    return i < 0 ? i + this.n : i;
  }

  /** Curve value (interpolated). Positive = road bends to the right. */
  curveAt(z: number): number {
    const s = z / SEG_M;
    const i = Math.floor(s);
    const f = s - i;
    const a = this.curve[((i % this.n) + this.n) % this.n] as number;
    const b = this.curve[(((i + 1) % this.n) + this.n) % this.n] as number;
    return a + (b - a) * f;
  }

  /** Slope (rise / run) at a distance. */
  slopeAt(z: number): number {
    return (this.dElev[this.segIndex(z)] as number) / SEG_M;
  }

  /**
   * Centre-line points around the player, expressed in the player's own frame (player at lateral 0, forward 0,
   * heading 0, ground height 0). Boundaries run from segment (i0 - back) to (i0 + ahead + 1).
   */
  path(z: number, back: number, ahead: number): RoadPath {
    const s0 = z / SEG_M;
    const i0 = Math.floor(s0);
    const f = s0 - i0;
    const first = i0 - back;
    const count = back + ahead + 2;
    const x = new Float64Array(count);
    const zz = new Float64Array(count);
    const y = new Float64Array(count);
    const h = new Float64Array(count);
    const wrap = (i: number) => ((i % this.n) + this.n) % this.n;
    const k0 = back; // index of boundary i0
    // boundary i0 sits f segments behind the player along heading 0
    x[k0] = 0;
    zz[k0] = -f * SEG_M;
    y[k0] = -f * (this.dElev[wrap(i0)] as number);
    h[k0] = 0;
    for (let k = k0; k < count - 1; k++) {
      const c = this.curve[wrap(first + k)] as number;
      const hk = h[k] as number;
      x[k + 1] = (x[k] as number) + SEG_M * Math.sin(hk);
      zz[k + 1] = (zz[k] as number) + SEG_M * Math.cos(hk);
      y[k + 1] = (y[k] as number) + (this.dElev[wrap(first + k)] as number);
      h[k + 1] = hk + c * CURVE_K;
    }
    for (let k = k0 - 1; k >= 0; k--) {
      const c = this.curve[wrap(first + k)] as number;
      h[k] = (h[k + 1] as number) - c * CURVE_K;
      const hk = h[k] as number;
      x[k] = (x[k + 1] as number) - SEG_M * Math.sin(hk);
      zz[k] = (zz[k + 1] as number) - SEG_M * Math.cos(hk);
      y[k] = (y[k + 1] as number) - (this.dElev[wrap(first + k)] as number);
    }
    return { first, count, x, z: zz, y, h };
  }

  /** Position + heading of the centre line at distance zObj (absolute), using a path built for the player. */
  pointOn(path: RoadPath, zObj: number): { x: number; z: number; y: number; h: number } | null {
    const s = zObj / SEG_M;
    const i = Math.floor(s);
    const k = i - path.first;
    if (k < 0 || k >= path.count - 1) return null;
    const f = s - i;
    const h = path.h[k] as number;
    return {
      x: (path.x[k] as number) + f * SEG_M * Math.sin(h),
      z: (path.z[k] as number) + f * SEG_M * Math.cos(h),
      y: (path.y[k] as number) + f * ((path.y[k + 1] as number) - (path.y[k] as number)),
      h,
    };
  }
}
