// Hand-designed silhouettes for the three player cars and the traffic cars. Control curves are indexed by s (0 = nose ... 1 = tail).
import { curve, loft } from './loft.ts';
import type { MeshData, Pt2, Station } from './loft.ts';

export type CarKind = 'aurora' | 'vortex' | 'apex' | 'sedan' | 'suv';

export interface Controls {
  halfW: Pt2[]; // body half width
  top: Pt2[]; // body top (hood / beltline / deck)
  bottom: Pt2[]; // underbody
  cabinW: Pt2[]; // greenhouse half width
  roof: Pt2[]; // greenhouse top
  cabinS: [number, number]; // where the greenhouse starts / ends
}

export interface CarDef {
  kind: CarKind;
  len: number;
  width: number;
  height: number;
  wheelR: number;
  wheelBase: number;
  wheelZ: [number, number]; // front / rear axle z (forward = -z)
  tireW: number;
  ctl: Controls;
  wing: 0 | 1 | 2; // 0 none, 1 lip, 2 large wing
  intakes: boolean;
  splitter: number; // depth of the front splitter
  diffuser: boolean;
  hoodScoop: boolean;
  fenderFlare: number; // extra half width at the wheel arches
  bodyN: number;
  tumble: number;
}

const L = (len: number, s: number) => -len / 2 + s * len;

export const CAR_DEFS: Record<CarKind, CarDef> = {
  aurora: {
    kind: 'aurora', len: 4.6, width: 1.9, height: 1.28, wheelR: 0.35, wheelBase: 2.75, wheelZ: [L(4.6, 0.185) , L(4.6, 0.815)], tireW: 0.26,
    ctl: {
      halfW: [[0, 0.66], [0.03, 0.78], [0.1, 0.9], [0.22, 0.94], [0.4, 0.95], [0.55, 0.96], [0.75, 0.96], [0.9, 0.93], [0.97, 0.85], [1, 0.72]],
      top: [[0, 0.5], [0.03, 0.6], [0.1, 0.66], [0.25, 0.72], [0.36, 0.77], [0.5, 0.78], [0.7, 0.8], [0.88, 0.8], [0.96, 0.72], [1, 0.62]],
      bottom: [[0, 0.3], [0.05, 0.22], [0.5, 0.2], [0.95, 0.24], [1, 0.34]],
      cabinW: [[0.36, 0.74], [0.45, 0.72], [0.6, 0.7], [0.75, 0.66], [0.82, 0.58]],
      roof: [[0.36, 0.8], [0.42, 1.03], [0.5, 1.22], [0.6, 1.28], [0.7, 1.24], [0.78, 1.04], [0.84, 0.84]],
      cabinS: [0.36, 0.84],
    },
    wing: 1, intakes: false, splitter: 0.3, diffuser: false, hoodScoop: false, fenderFlare: 0.03, bodyN: 3.4, tumble: 0.1,
  },
  vortex: {
    kind: 'vortex', len: 4.5, width: 1.95, height: 1.14, wheelR: 0.34, wheelBase: 2.6, wheelZ: [L(4.5, 0.2), L(4.5, 0.8)], tireW: 0.27,
    ctl: {
      halfW: [[0, 0.6], [0.03, 0.74], [0.1, 0.88], [0.25, 0.93], [0.42, 0.92], [0.55, 0.95], [0.72, 0.99], [0.88, 0.98], [0.97, 0.88], [1, 0.74]],
      top: [[0, 0.4], [0.04, 0.5], [0.12, 0.56], [0.28, 0.62], [0.36, 0.68], [0.5, 0.72], [0.62, 0.8], [0.75, 0.84], [0.9, 0.82], [0.97, 0.72], [1, 0.6]],
      bottom: [[0, 0.24], [0.05, 0.16], [0.5, 0.15], [0.95, 0.2], [1, 0.3]],
      cabinW: [[0.3, 0.72], [0.38, 0.72], [0.5, 0.7], [0.62, 0.64], [0.7, 0.55]],
      roof: [[0.3, 0.68], [0.35, 0.9], [0.42, 1.06], [0.5, 1.13], [0.58, 1.08], [0.65, 0.92], [0.72, 0.8]],
      cabinS: [0.3, 0.72],
    },
    wing: 2, intakes: true, splitter: 0.36, diffuser: true, hoodScoop: false, fenderFlare: 0.04, bodyN: 3.0, tumble: 0.14,
  },
  apex: {
    kind: 'apex', len: 4.7, width: 2.0, height: 1.08, wheelR: 0.35, wheelBase: 2.75, wheelZ: [L(4.7, 0.18), L(4.7, 0.805)], tireW: 0.29,
    ctl: {
      halfW: [[0, 0.52], [0.04, 0.72], [0.12, 0.88], [0.25, 0.95], [0.42, 0.9], [0.55, 0.94], [0.72, 1.0], [0.88, 0.99], [0.97, 0.84], [1, 0.68]],
      top: [[0, 0.36], [0.04, 0.46], [0.12, 0.52], [0.28, 0.58], [0.38, 0.66], [0.5, 0.7], [0.62, 0.78], [0.78, 0.82], [0.92, 0.8], [0.98, 0.7], [1, 0.58]],
      bottom: [[0, 0.22], [0.05, 0.14], [0.5, 0.13], [0.95, 0.2], [1, 0.3]],
      cabinW: [[0.34, 0.66], [0.42, 0.68], [0.52, 0.66], [0.62, 0.58], [0.7, 0.46]],
      roof: [[0.34, 0.66], [0.39, 0.86], [0.46, 1.01], [0.53, 1.07], [0.6, 1.0], [0.67, 0.85], [0.74, 0.74]],
      cabinS: [0.34, 0.74],
    },
    wing: 2, intakes: true, splitter: 0.42, diffuser: true, hoodScoop: false, fenderFlare: 0.05, bodyN: 2.9, tumble: 0.16,
  },
  sedan: {
    kind: 'sedan', len: 4.6, width: 1.85, height: 1.45, wheelR: 0.33, wheelBase: 2.7, wheelZ: [L(4.6, 0.19), L(4.6, 0.81)], tireW: 0.24,
    ctl: {
      halfW: [[0, 0.7], [0.03, 0.8], [0.1, 0.89], [0.3, 0.92], [0.7, 0.92], [0.92, 0.9], [1, 0.8]],
      top: [[0, 0.56], [0.04, 0.66], [0.12, 0.74], [0.3, 0.78], [0.7, 0.8], [0.9, 0.82], [0.97, 0.78], [1, 0.7]],
      bottom: [[0, 0.3], [0.05, 0.24], [0.5, 0.22], [0.95, 0.26], [1, 0.34]],
      cabinW: [[0.3, 0.76], [0.36, 0.76], [0.7, 0.74], [0.78, 0.7]],
      roof: [[0.3, 0.8], [0.35, 1.1], [0.42, 1.4], [0.55, 1.45], [0.68, 1.42], [0.76, 1.16], [0.8, 0.9]],
      cabinS: [0.3, 0.8],
    },
    wing: 0, intakes: false, splitter: 0.12, diffuser: false, hoodScoop: false, fenderFlare: 0.0, bodyN: 3.0, tumble: 0.08,
  },
  suv: {
    kind: 'suv', len: 4.8, width: 2.0, height: 1.75, wheelR: 0.38, wheelBase: 2.85, wheelZ: [L(4.8, 0.2), L(4.8, 0.8)], tireW: 0.27,
    ctl: {
      halfW: [[0, 0.78], [0.03, 0.9], [0.1, 0.96], [0.5, 0.98], [0.92, 0.97], [1, 0.9]],
      top: [[0, 0.7], [0.04, 0.82], [0.12, 0.92], [0.28, 0.96], [0.5, 0.98], [0.95, 1.0], [1, 0.92]],
      bottom: [[0, 0.4], [0.05, 0.34], [0.5, 0.32], [0.95, 0.36], [1, 0.42]],
      cabinW: [[0.24, 0.86], [0.3, 0.88], [0.9, 0.88], [0.95, 0.84]],
      roof: [[0.24, 0.96], [0.3, 1.5], [0.38, 1.72], [0.6, 1.76], [0.88, 1.72], [0.94, 1.4], [0.97, 1.05]],
      cabinS: [0.24, 0.97],
    },
    wing: 0, intakes: false, splitter: 0.08, diffuser: false, hoodScoop: false, fenderFlare: 0.0, bodyN: 3.0, tumble: 0.06,
  },
};

export const STEP = 0.12; // metres between body stations

/** Body shell: dense stations with circular wheel arches cut into the underbody. */
export function bodyStations(d: CarDef): Station[] {
  const zs = new Set<number>();
  for (let z = -d.len / 2; z <= d.len / 2 + 1e-9; z += STEP) zs.add(Math.round(z * 1000) / 1000);
  zs.add(d.len / 2);
  for (const wz of d.wheelZ) for (let dz = -d.wheelR - 0.16; dz <= d.wheelR + 0.16 + 1e-9; dz += 0.08) {
    const z = Math.round((wz + dz) * 1000) / 1000;
    if (z > -d.len / 2 && z < d.len / 2) zs.add(z);
  }
  const sorted = [...zs].sort((a, b) => a - b);
  return sorted.map((z) => {
    const s = (z + d.len / 2) / d.len;
    let y0 = curve(d.ctl.bottom, s);
    let w = curve(d.ctl.halfW, s);
    for (const wz of d.wheelZ) {
      const dz = Math.abs(z - wz);
      const R = d.wheelR + 0.045; // arch radius: a small gap around the tyre
      if (dz < R + 0.1) {
        const arch = d.wheelR + Math.sqrt(Math.max(0, R * R - Math.min(dz, R) ** 2));
        y0 = Math.max(y0, Math.min(arch, d.wheelR * 2 + 0.06));
        w += d.fenderFlare * Math.max(0, 1 - dz / (R + 0.1));
      }
    }
    const y1 = Math.max(curve(d.ctl.top, s), y0 + 0.08);
    return { z, w, y0, y1, n: d.bodyN, tumble: d.tumble };
  });
}

/** Greenhouse (glass) stations: starts just inside the beltline, narrower at the top. */
export function cabinStations(d: CarDef, count = 22): Station[] {
  const [a, b] = d.ctl.cabinS;
  const out: Station[] = [];
  for (let i = 0; i < count; i++) {
    const s = a + ((b - a) * i) / (count - 1);
    const beltline = curve(d.ctl.top, s);
    const top = Math.max(curve(d.ctl.roof, s), beltline + 0.04);
    out.push({ z: -d.len / 2 + s * d.len, w: curve(d.ctl.cabinW, s), y0: beltline - 0.05, y1: top, n: 3.4, tumble: 0.3 });
  }
  return out;
}

/** Thin roof skin (painted) on top of the greenhouse. */
export function roofStations(d: CarDef, count = 18): Station[] {
  const [a, b] = d.ctl.cabinS;
  const s0 = a + (b - a) * 0.12;
  const s1 = a + (b - a) * 0.88;
  const out: Station[] = [];
  for (let i = 0; i < count; i++) {
    const s = s0 + ((s1 - s0) * i) / (count - 1);
    const top = Math.max(curve(d.ctl.roof, s), curve(d.ctl.top, s) + 0.04);
    out.push({ z: -d.len / 2 + s * d.len, w: curve(d.ctl.cabinW, s) * 0.8, y0: top - 0.07, y1: top + 0.015, n: 3, tumble: 0.25 });
  }
  return out;
}

export interface CarGeometry { body: MeshData; cabin: MeshData; roof: MeshData }

export function carGeometry(kind: CarKind): CarGeometry {
  const d = CAR_DEFS[kind];
  return { body: loft(bodyStations(d), 26), cabin: loft(cabinStations(d), 22), roof: loft(roofStations(d), 16) };
}

/** Body height / half width / underbody at a z position (for placing lights, intakes, mirrors ...). */
export function bodyAt(d: CarDef, z: number): { w: number; top: number; bottom: number } {
  const s = (z + d.len / 2) / d.len;
  return { w: curve(d.ctl.halfW, s), top: curve(d.ctl.top, s), bottom: curve(d.ctl.bottom, s) };
}
