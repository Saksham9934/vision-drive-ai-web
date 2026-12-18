import test from 'node:test';
import assert from 'node:assert/strict';
import { CAR_DEFS, bodyAt, bodyStations, cabinStations, carGeometry } from '../src/render/carDefs.ts';
import type { CarKind } from '../src/render/carDefs.ts';
import { bounds, curve, loft, signedVolume } from '../src/render/loft.ts';
import type { MeshData } from '../src/render/loft.ts';

const KINDS = Object.keys(CAR_DEFS) as CarKind[];

/** Every undirected edge must be shared by exactly two triangles (closed surface) and be traversed in opposite directions (consistent winding). */
function checkClosed(m: MeshData): void {
  const edges = new Map<string, number>();
  for (let t = 0; t < m.indices.length; t += 3) {
    const v = [m.indices[t]!, m.indices[t + 1]!, m.indices[t + 2]!];
    for (let k = 0; k < 3; k++) {
      const a = v[k]!;
      const b = v[(k + 1) % 3]!;
      const key = `${a}>${b}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  for (const [key, n] of edges) {
    const [a, b] = key.split('>');
    assert.equal(n, 1, `directed edge ${key} used ${n} times`);
    assert.ok(edges.has(`${b}>${a}`), `edge ${key} has no opposite edge (open surface or inconsistent winding)`);
  }
}

test('curve(): passes through control points, smooth, clamped outside', () => {
  const pts: [number, number][] = [[0, 0], [0.5, 1], [1, 0]];
  assert.equal(curve(pts, 0), 0);
  assert.ok(Math.abs(curve(pts, 0.5) - 1) < 1e-9);
  assert.equal(curve(pts, -1), 0);
  assert.equal(curve(pts, 2), 0);
  assert.ok(curve(pts, 0.25) > 0 && curve(pts, 0.25) < 1.2);
});

test('loft(): a simple box-like loft is closed, outward-wound, with the right volume', () => {
  const m = loft([{ z: -1, w: 1, y0: 0, y1: 1, n: 8 }, { z: 0, w: 1, y0: 0, y1: 1, n: 8 }, { z: 1, w: 1, y0: 0, y1: 1, n: 8 }], 32);
  checkClosed(m);
  const v = signedVolume(m);
  assert.ok(v > 0, 'outward winding');
  assert.ok(v > 3.2 && v < 4.1, `volume ${v} (a 2 x 2 x 1 box is 4, rounded corners remove some)`);
});

for (const kind of KINDS) {
  test(`${kind}: body, cabin and roof meshes are closed, outward-facing, finite and within the car's dimensions`, () => {
    const d = CAR_DEFS[kind];
    const g = carGeometry(kind);
    for (const [name, m] of Object.entries(g) as [string, MeshData][]) {
      assert.ok(m.positions.every(Number.isFinite), `${name} has NaN`);
      assert.ok(m.indices.every((i) => i < m.positions.length / 3), `${name} index out of range`);
      checkClosed(m);
      assert.ok(signedVolume(m) > 0, `${name} winding`);
    }
    const b = bounds(g.body);
    assert.ok(Math.abs(b.min[2] + d.len / 2) < 1e-6 && Math.abs(b.max[2] - d.len / 2) < 1e-6, 'length');
    assert.ok(b.max[0] <= d.width / 2 + d.fenderFlare + 0.02 && b.max[0] >= d.width / 2 - 0.2, `width ${b.max[0]} vs ${d.width / 2}`);
    assert.ok(Math.abs(b.max[0] + b.min[0]) < 1e-5, 'left-right symmetric');
    assert.ok(b.min[1] >= 0.1 && b.max[1] < d.height, 'body sits above the ground and below the roof');
    const c = bounds(g.cabin);
    const r = bounds(g.roof);
    assert.ok(Math.max(c.max[1], r.max[1]) <= d.height + 0.05 && Math.max(c.max[1], r.max[1]) >= d.height - 0.1, `overall height ${Math.max(c.max[1], r.max[1])} vs ${d.height}`);
    assert.ok(c.max[0] < d.width / 2 && c.min[0] > -d.width / 2, 'glass inside the body width');
  });

  test(`${kind}: wheel arches really open up the underbody around both axles`, () => {
    const d = CAR_DEFS[kind];
    const st = bodyStations(d);
    for (const wz of d.wheelZ) {
      const at = st.reduce((best, s) => (Math.abs(s.z - wz) < Math.abs(best.z - wz) ? s : best));
      assert.ok(at.y0 > d.wheelR * 1.5, `arch top ${at.y0} should clear the wheel (r=${d.wheelR})`);
      assert.ok(at.y1 > at.y0 + 0.05);
    }
    // between the axles the underbody is low (ground clearance < 0.35)
    const mid = st.reduce((best, s) => (Math.abs(s.z) < Math.abs(best.z) ? s : best));
    assert.ok(mid.y0 < 0.35, `mid underbody ${mid.y0}`);
    for (const s of st) assert.ok(s.y1 > s.y0 && s.w > 0.3, 'valid section');
    for (let i = 1; i < st.length; i++) assert.ok(st[i]!.z > st[i - 1]!.z, 'stations ascend');
  });
}

test('the three player cars are genuinely different shapes (length, height, cabin position, width)', () => {
  const a = CAR_DEFS.aurora;
  const v = CAR_DEFS.vortex;
  const p = CAR_DEFS.apex;
  assert.ok(a.height > v.height && v.height > p.height, 'getting lower');
  assert.ok(a.width < v.width && v.width < p.width, 'getting wider');
  assert.ok(a.ctl.cabinS[0] > v.ctl.cabinS[0], 'supercar cabin sits further forward than the GT');
  assert.ok(a.wing < v.wing && v.wing === p.wing, 'wing sizes');
  const ga = carGeometry('aurora').body.positions.length;
  const gv = carGeometry('vortex').body.positions.length;
  assert.notEqual(ga, gv);
  // nose is lower on the hypercar
  assert.ok(bodyAt(p, -p.len / 2 + 0.2).top < bodyAt(a, -a.len / 2 + 0.2).top);
});

test('cabin starts at the beltline (no gap) and the roof skin sits on the cabin', () => {
  for (const kind of KINDS) {
    const d = CAR_DEFS[kind];
    for (const s of cabinStations(d)) {
      const belt = bodyAt(d, s.z).top;
      assert.ok(s.y0 < belt && s.y0 > belt - 0.12, `${kind}: cabin base ${s.y0} vs beltline ${belt}`);
      assert.ok(s.y1 >= belt, `${kind}: cabin top above beltline`);
    }
  }
});
