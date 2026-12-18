// Pure geometry: lofted car bodies (smooth cross-sections along the length). No Three.js here, so it is unit-tested in Node and
// the same arrays are uploaded to a BufferGeometry by carMesh.ts.
export type Pt2 = [number, number];

export interface Station {
  z: number; // along the car, -L/2 = nose ... +L/2 = tail (forward is -z)
  w: number; // half width
  y0: number; // bottom
  y1: number; // top
  n?: number; // superellipse exponent (2 = ellipse, higher = boxier corners)
  tumble?: number; // 0..1: how much narrower the top is than the bottom
}

export interface MeshData { positions: Float32Array; indices: Uint32Array }

const sgnPow = (v: number, p: number) => Math.sign(v) * Math.abs(v) ** p;

/** Catmull-Rom interpolation of a 1-D control polyline (x ascending). Flat extrapolation outside the range. */
export function curve(points: Pt2[], x: number): number {
  const n = points.length;
  const first = points[0] as Pt2;
  const last = points[n - 1] as Pt2;
  if (x <= first[0]) return first[1];
  if (x >= last[0]) return last[1];
  let i = 0;
  while (i < n - 2 && x > (points[i + 1] as Pt2)[0]) i++;
  const p0 = points[Math.max(0, i - 1)] as Pt2;
  const p1 = points[i] as Pt2;
  const p2 = points[i + 1] as Pt2;
  const p3 = points[Math.min(n - 1, i + 2)] as Pt2;
  const t = (x - p1[0]) / (p2[0] - p1[0]);
  const m1 = (p2[1] - p0[1]) / Math.max(1e-9, p2[0] - p0[0]) * (p2[0] - p1[0]);
  const m2 = (p3[1] - p1[1]) / Math.max(1e-9, p3[0] - p1[0]) * (p2[0] - p1[0]);
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2;
}

/** Closed mesh from stations: `ring` points per cross-section, end caps as triangle fans. Winding is outward. */
export function loft(stations: Station[], ring = 24, nDefault = 3.2): MeshData {
  const S = stations.length;
  const verts: number[] = [];
  for (const st of stations) {
    const n = st.n ?? nDefault;
    const yc = (st.y0 + st.y1) / 2;
    const hy = (st.y1 - st.y0) / 2;
    for (let j = 0; j < ring; j++) {
      const th = (j / ring) * Math.PI * 2;
      const ex = sgnPow(Math.cos(th), 2 / n);
      const ey = sgnPow(Math.sin(th), 2 / n);
      const taper = 1 - (st.tumble ?? 0) * (ey + 1) * 0.5;
      verts.push(ex * st.w * taper, yc + ey * hy, st.z);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < S - 1; i++) {
    for (let j = 0; j < ring; j++) {
      const j2 = (j + 1) % ring;
      const a = i * ring + j;
      const b = i * ring + j2;
      const c = (i + 1) * ring + j2;
      const d = (i + 1) * ring + j;
      idx.push(a, b, c, a, c, d);
    }
  }
  const cap = (i: number, outwardNose: boolean) => {
    let cx = 0;
    let cy = 0;
    for (let j = 0; j < ring; j++) {
      cx += verts[(i * ring + j) * 3] as number;
      cy += verts[(i * ring + j) * 3 + 1] as number;
    }
    const centre = verts.length / 3;
    verts.push(cx / ring, cy / ring, (stations[i] as Station).z);
    for (let j = 0; j < ring; j++) {
      const p = i * ring + j;
      const q = i * ring + ((j + 1) % ring);
      if (outwardNose) idx.push(centre, q, p);
      else idx.push(centre, p, q);
    }
  };
  cap(0, true);
  cap(S - 1, false);
  return { positions: new Float32Array(verts), indices: new Uint32Array(idx) };
}

/** Signed volume (positive when triangles wind outward) - used by tests to prove closed, outward-facing meshes. */
export function signedVolume(m: MeshData): number {
  let v = 0;
  const p = m.positions;
  for (let t = 0; t < m.indices.length; t += 3) {
    const a = (m.indices[t] as number) * 3;
    const b = (m.indices[t + 1] as number) * 3;
    const c = (m.indices[t + 2] as number) * 3;
    v += (
      (p[a] as number) * ((p[b + 1] as number) * (p[c + 2] as number) - (p[b + 2] as number) * (p[c + 1] as number)) -
      (p[a + 1] as number) * ((p[b] as number) * (p[c + 2] as number) - (p[b + 2] as number) * (p[c] as number)) +
      (p[a + 2] as number) * ((p[b] as number) * (p[c + 1] as number) - (p[b + 1] as number) * (p[c] as number))
    ) / 6;
  }
  return v;
}

export function bounds(m: MeshData): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k] as number, m.positions[i + k] as number);
      max[k] = Math.max(max[k] as number, m.positions[i + k] as number);
    }
  }
  return { min, max };
}
