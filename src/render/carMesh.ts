// Procedural vehicles built from lofted bodies (carDefs.ts): clear-coat paint, glass greenhouse, five wheel styles with brake discs and
// calipers, lights, intakes, splitters, diffusers and wings. Traffic cars use a lighter variant (merged wheels, fewer parts).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PAINTS, WHEELS } from '../config/constants.ts';
import type { Paint, TrafficKind, WheelDef } from '../config/constants.ts';
import { CAR_DEFS, bodyAt, carGeometry } from './carDefs.ts';
import type { CarDef, CarKind } from './carDefs.ts';
import type { MeshData } from './loft.ts';

export interface VehicleRig {
  group: THREE.Group;
  body: THREE.Group; // tilts (pitch / roll) on top of the wheels
  fronts: THREE.Group[]; // steering pivots
  spinners: THREE.Object3D[]; // rolling wheels
  wheelR: number;
  width: number;
  length: number;
  brakeMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  paintMats: THREE.MeshPhysicalMaterial[];
  sirenA: THREE.MeshStandardMaterial | null;
  sirenB: THREE.MeshStandardMaterial | null;
  frontZ: number; // z of the nose (negative = forward)
  setPaint(hex: number): void;
}

export type VehicleStyle = CarKind | TrafficKind;
export interface BuildOptions { paint?: Paint; wheel?: WheelDef; detail?: 'high' | 'low' }

const matGlass = new THREE.MeshPhysicalMaterial({ color: 0x070b12, metalness: 0.1, roughness: 0.04, clearcoat: 1, envMapIntensity: 1.6 });
const matTire = new THREE.MeshStandardMaterial({ color: 0x0e0e10, roughness: 0.92 });
const matDark = new THREE.MeshStandardMaterial({ color: 0x121418, metalness: 0.4, roughness: 0.55 });
const matDisc = new THREE.MeshStandardMaterial({ color: 0x70757c, metalness: 0.9, roughness: 0.45 });
const matCaliper = new THREE.MeshStandardMaterial({ color: 0xd1141e, metalness: 0.4, roughness: 0.35 });
const matChrome = new THREE.MeshStandardMaterial({ color: 0xd7dbe0, metalness: 1, roughness: 0.18 });

function paintMaterial(p: Paint): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({ color: p.hex, metalness: p.metalness, roughness: p.roughness, clearcoat: p.clearcoat, clearcoatRoughness: 0.06, envMapIntensity: 1.25 });
}

function lamp(color: number, intensity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: 0x1a1a1a, emissive: color, emissiveIntensity: intensity });
}

function geomFrom(m: MeshData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
  g.setIndex(new THREE.BufferAttribute(m.indices, 1));
  g.computeVertexNormals();
  return g;
}

const geomCache = new Map<CarKind, ReturnType<typeof carGeometry>>();
function geometryFor(kind: CarKind) {
  let g = geomCache.get(kind);
  if (!g) {
    g = carGeometry(kind);
    geomCache.set(kind, g);
  }
  return g;
}

// ------------------------------------------------------------------ wheels
/** mergeGeometries returns null when attributes do not match; that never happens for our primitives, so fail loudly instead of silently. */
function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(list, false);
  if (!m) throw new Error('could not merge geometries');
  return m;
}

function box(w: number, h: number, d: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d);
}

/** Spoke geometries for a wheel style, in a frame where the axle is the x axis. Merged into ONE geometry. */
function spokes(style: WheelDef['style'], r: number, w: number): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];
  const addRadial = (count: number, len: number, thick: number, width: number, offset = 0, tilt = 0) => {
    for (let i = 0; i < count; i++) {
      const g = box(width, thick, len);
      g.translate(0, 0, len / 2 + r * 0.1); // from the hub outwards along +z
      if (tilt) g.rotateZ(tilt);
      g.rotateX(((i / count) * Math.PI * 2) + offset);
      parts.push(g);
    }
  };
  switch (style) {
    case 'five': addRadial(5, r * 0.58, r * 0.2, w * 0.5); break;
    case 'mesh': addRadial(14, r * 0.58, r * 0.05, w * 0.4); addRadial(14, r * 0.58, r * 0.05, w * 0.4, Math.PI / 14, 0.5); break;
    case 'turbine': addRadial(9, r * 0.58, r * 0.11, w * 0.55, 0, 0.55); break;
    case 'split': for (let k = 0; k < 10; k++) addRadial(1, r * 0.58, r * 0.07, w * 0.45, (k / 10) * Math.PI * 2 + 0.06); addRadial(10, r * 0.58, r * 0.07, w * 0.45, 0); break;
    case 'disc': {
      const g = new THREE.CylinderGeometry(r * 0.68, r * 0.68, w * 0.35, 28);
      g.rotateZ(Math.PI / 2);
      parts.push(g);
      break;
    }
    default: break;
  }
  if (!parts.length) return null;
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

const wheelGeoCache = new Map<string, { tire: THREE.BufferGeometry; rim: THREE.BufferGeometry; spokes: THREE.BufferGeometry | null; disc: THREE.BufferGeometry; hub: THREE.BufferGeometry }>();
function wheelGeos(style: WheelDef['style'], r: number, w: number) {
  const key = `${style}:${r.toFixed(3)}:${w.toFixed(3)}`;
  let g = wheelGeoCache.get(key);
  if (!g) {
    const tire = new THREE.CylinderGeometry(r, r, w, 32);
    tire.rotateZ(Math.PI / 2);
    const rim = new THREE.CylinderGeometry(r * 0.7, r * 0.7, w + 0.02, 28);
    rim.rotateZ(Math.PI / 2);
    const disc = new THREE.CylinderGeometry(r * 0.58, r * 0.58, w * 0.18, 24);
    disc.rotateZ(Math.PI / 2);
    const hub = new THREE.CylinderGeometry(r * 0.13, r * 0.13, w + 0.03, 14);
    hub.rotateZ(Math.PI / 2);
    g = { tire, rim, spokes: spokes(style, r, w), disc, hub };
    wheelGeoCache.set(key, g);
  }
  return g;
}

/** One detailed wheel (player / garage): tyre, dark rim bowl, spokes in the wheel colour, hub, brake disc and a red caliper. */
function detailedWheel(r: number, w: number, def: WheelDef, side: number): THREE.Group {
  const g = wheelGeos(def.style, r, w);
  const metal = new THREE.MeshStandardMaterial({ color: def.color, metalness: 1, roughness: def.color < 0x303030 ? 0.35 : 0.22 });
  const group = new THREE.Group();
  const spin = new THREE.Group();
  group.add(spin);
  spin.add(new THREE.Mesh(g.tire, matTire));
  const bowl = new THREE.Mesh(g.rim, def.style === 'disc' ? metal : matDark);
  spin.add(bowl);
  if (g.spokes) spin.add(new THREE.Mesh(g.spokes, metal));
  spin.add(new THREE.Mesh(g.hub, matChrome));
  const disc = new THREE.Mesh(g.disc, matDisc);
  disc.position.x = -side * w * 0.12;
  spin.add(disc);
  const caliper = new THREE.Mesh(box(w * 0.3, r * 0.32, r * 0.5), matCaliper);
  caliper.position.set(-side * w * 0.2, r * 0.42, -r * 0.2);
  group.add(caliper); // does not spin with the wheel
  return Object.assign(group, { userData: { spin } });
}

function simpleWheelPair(): void { /* placeholder to keep the API surface obvious */ }
void simpleWheelPair;

// ------------------------------------------------------------------ cars
function addMesh(parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function blobShadow(w: number, l: number): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 32);
    g.addColorStop(0, 'rgba(0,0,0,0.6)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.4, l * 1.25), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.03;
  return m;
}

function buildCar(d: CarDef, opts: BuildOptions, police = false): VehicleRig {
  const detail = opts.detail ?? 'high';
  const paint = opts.paint ?? (PAINTS[0] as Paint);
  const wheelDef = opts.wheel ?? (WHEELS[0] as WheelDef);
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const paintMat = paintMaterial(police ? ({ ...paint, hex: 0xf2f4f7 } as Paint) : paint);
  const geo = geometryFor(d.kind);
  addMesh(body, geomFrom(geo.body), paintMat);
  addMesh(body, geomFrom(geo.cabin), matGlass);
  addMesh(body, geomFrom(geo.roof), paintMat);

  const nose = -d.len / 2;
  const tail = d.len / 2;
  const front = bodyAt(d, nose + 0.12);
  const rear = bodyAt(d, tail - 0.1);
  const headMat = lamp(0xfff4d6, 0.3);
  const brakeMat = lamp(0xff1020, 0.35);
  const headGeo = box(0.36, 0.085, 0.07);
  const tailGeo = box(0.46, 0.08, 0.06);
  for (const s of [-1, 1]) {
    const hl = addMesh(body, headGeo, headMat, s * front.w * 0.66, front.top * 0.86, nose + 0.1);
    hl.rotation.y = s * 0.25;
    addMesh(body, tailGeo, brakeMat, s * rear.w * 0.62, rear.top * 0.88, tail - 0.07).rotation.y = -s * 0.2;
  }
  addMesh(body, box(rear.w * 0.9, 0.05, 0.05), brakeMat, 0, rear.top * 0.9, tail - 0.045); // light bar across the tail
  if (detail === 'high') {
    const sideDark = box(0.012, 0.06, d.len * 0.2);
    for (const s of [-1, 1]) {
      const mid = bodyAt(d, 0);
      addMesh(body, sideDark, matDark, s * (mid.w - 0.004), mid.top * 0.62, -d.len * 0.02); // door shut line
      const mir = addMesh(body, box(0.15, 0.09, 0.09), paintMat, s * (bodyAt(d, nose + d.len * (d.ctl.cabinS[0] + 0.04)).w + 0.1), bodyAt(d, nose + d.len * d.ctl.cabinS[0]).top + 0.1, nose + d.len * (d.ctl.cabinS[0] + 0.07));
      mir.rotation.y = s * 0.2;
      addMesh(body, box(0.12, 0.06, 0.05), matDark, s * rear.w * 0.5, 0.2, tail - 0.04); // exhaust-area insert
      const ex = addMesh(body, new THREE.CylinderGeometry(0.05, 0.05, 0.12, 12), matChrome, s * d.width * 0.2, 0.22, tail + 0.02);
      ex.rotation.x = Math.PI / 2;
      addMesh(body, box(0.01, d.wheelR * 0.5, d.len * 0.5), matDark, s * (bodyAt(d, 0).w + 0.0), 0.28, 0); // side skirt line
      if (d.intakes) addMesh(body, box(0.05, d.height * 0.16, d.len * 0.14), matDark, s * (bodyAt(d, d.len * 0.08).w - 0.02), bodyAt(d, d.len * 0.08).top * 0.58, d.len * 0.08);
    }
    addMesh(body, box(front.w * 1.2, 0.1, 0.05), matDark, 0, front.top * 0.5, nose + 0.05); // front intake
    addMesh(body, box(d.width * 0.98, 0.035, d.splitter), matDark, 0, 0.1, nose + d.splitter / 2 - 0.02); // splitter
    if (d.diffuser) for (let i = -2; i <= 2; i++) addMesh(body, box(0.02, 0.14, 0.45), matDark, i * 0.2, 0.2, tail - 0.18);
    if (d.wing > 0) {
      const tall = d.wing === 2;
      const y = rear.top + (tall ? 0.34 : 0.04);
      addMesh(body, box(d.width * 0.94, 0.035, tall ? 0.36 : 0.18), tall ? matDark : paintMat, 0, y, tail - 0.18);
      if (tall) {
        for (const s of [-1, 1]) {
          addMesh(body, box(0.05, 0.34, 0.2), matDark, s * d.width * 0.28, rear.top + 0.16, tail - 0.18);
          addMesh(body, box(0.03, 0.14, 0.42), matDark, s * d.width * 0.47, y, tail - 0.18); // end plates
        }
      }
    }
  }
  let sirenA: THREE.MeshStandardMaterial | null = null;
  let sirenB: THREE.MeshStandardMaterial | null = null;
  if (police) {
    sirenA = lamp(0xff2020, 0);
    sirenB = lamp(0x2050ff, 0);
    const roofY = Math.max(...d.ctl.roof.map((p) => p[1])) + 0.07;
    addMesh(body, box(0.45, 0.09, 0.2), sirenA, -0.27, roofY, 0.1);
    addMesh(body, box(0.45, 0.09, 0.2), sirenB, 0.27, roofY, 0.1);
    addMesh(body, box(d.width * 0.5, 0.012, d.len * 0.22), new THREE.MeshStandardMaterial({ color: 0x15181e }), 0, bodyAt(d, 0).top * 0.45, 0); // dark door stripe
  }

  // wheels
  const fronts: THREE.Group[] = [];
  const spinners: THREE.Object3D[] = [];
  const x = d.width / 2 - d.tireW / 2 + 0.01;
  if (detail === 'high') {
    for (const [sx, wz, isFront] of [[-1, d.wheelZ[0], true], [1, d.wheelZ[0], true], [-1, d.wheelZ[1], false], [1, d.wheelZ[1], false]] as [number, number, boolean][]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * x, d.wheelR, wz);
      const w = detailedWheel(d.wheelR, d.tireW, wheelDef, sx);
      pivot.add(w);
      group.add(pivot);
      spinners.push((w.userData as { spin: THREE.Object3D }).spin);
      if (isFront) fronts.push(pivot);
    }
  } else {
    const gs = wheelGeos('disc', d.wheelR, d.tireW);
    const tires: THREE.BufferGeometry[] = [];
    const rims: THREE.BufferGeometry[] = [];
    for (const wz of d.wheelZ) for (const sx of [-1, 1]) {
      const t = gs.tire.clone();
      t.translate(sx * x, d.wheelR, wz);
      tires.push(t);
      const rm = gs.rim.clone();
      rm.translate(sx * x, d.wheelR, wz);
      rims.push(rm);
    }
    addMesh(group, merge(tires), matTire);
    addMesh(group, merge(rims), matDark);
  }
  group.add(blobShadow(d.width, d.len));
  return finish({ group, body, fronts, spinners, wheelR: d.wheelR, width: d.width, length: d.len, brakeMat, headMat, paintMats: [paintMat], sirenA, sirenB, frontZ: nose });
}

function finish(r: Omit<VehicleRig, 'setPaint'>): VehicleRig {
  return { ...r, setPaint: (hex: number) => r.paintMats.forEach((m) => m.color.setHex(hex)) };
}

// ------------------------------------------------------------------ box vehicles (truck, ambulance)
function wheelsLow(group: THREE.Group, r: number, w: number, xs: number, zs: number[]): void {
  const gs = wheelGeos('disc', r, w);
  const tires: THREE.BufferGeometry[] = [];
  const rims: THREE.BufferGeometry[] = [];
  for (const z of zs) for (const sx of [-1, 1]) {
    const t = gs.tire.clone();
    t.translate(sx * xs, r, z);
    tires.push(t);
    const rm = gs.rim.clone();
    rm.translate(sx * xs, r, z);
    rims.push(rm);
  }
  addMesh(group, merge(tires), matTire);
  addMesh(group, merge(rims), matDark);
}

function buildTruck(color: number): VehicleRig {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const paintMat = paintMaterial({ name: 'truck', hex: color, metalness: 0.3, roughness: 0.5, clearcoat: 0.4 });
  const trailerMat = new THREE.MeshStandardMaterial({ color: 0xe9ecef, metalness: 0.15, roughness: 0.75 });
  const headMat = lamp(0xfff4d6, 0.3);
  const brakeMat = lamp(0xff1020, 0.35);
  addMesh(body, box(2.4, 2.5, 2.4), paintMat, 0, 1.9, -4.3);
  addMesh(body, box(2.3, 0.9, 0.06), matGlass, 0, 2.3, -5.52);
  addMesh(body, box(2.5, 3.1, 7.6), trailerMat, 0, 2.35, 0.9);
  addMesh(body, box(2.2, 0.35, 10.6), matDark, 0, 0.75, 0);
  addMesh(body, box(2.4, 0.5, 0.3), matDark, 0, 0.62, -5.6); // bumper
  for (const s of [-1, 1]) {
    addMesh(body, box(0.4, 0.2, 0.06), headMat, s * 0.8, 1.2, -5.52);
    addMesh(body, box(0.4, 0.25, 0.06), brakeMat, s * 0.9, 1.1, 4.72);
  }
  wheelsLow(group, 0.5, 0.45, 1.0, [-3.8, 2.2, 3.6]);
  group.add(blobShadow(2.5, 11));
  return finish({ group, body, fronts: [], spinners: [], wheelR: 0.5, width: 2.5, length: 11, brakeMat, headMat, paintMats: [paintMat], sirenA: null, sirenB: null, frontZ: -5.6 });
}

function buildAmbulance(): VehicleRig {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const white = paintMaterial({ name: 'amb', hex: 0xf4f6f8, metalness: 0.3, roughness: 0.4, clearcoat: 0.8 });
  const headMat = lamp(0xfff4d6, 0.3);
  const brakeMat = lamp(0xff1020, 0.35);
  const sirenA = lamp(0xff2020, 0);
  const sirenB = lamp(0x2050ff, 0);
  addMesh(body, box(2.1, 2.1, 5.2), white, 0, 1.4, 0.4);
  addMesh(body, box(2.0, 1.2, 1.2), white, 0, 0.95, -2.7);
  addMesh(body, box(1.9, 0.7, 0.06), matGlass, 0, 1.75, -2.22);
  addMesh(body, box(2.14, 0.3, 5.0), new THREE.MeshStandardMaterial({ color: 0xd8222a, roughness: 0.5 }), 0, 1.25, 0.4);
  addMesh(body, box(0.7, 0.14, 0.2), sirenA, -0.45, 2.52, -1.9);
  addMesh(body, box(0.7, 0.14, 0.2), sirenB, 0.45, 2.52, -1.9);
  for (const s of [-1, 1]) {
    addMesh(body, box(0.4, 0.15, 0.06), headMat, s * 0.7, 0.8, -3.32);
    addMesh(body, box(0.3, 0.3, 0.06), brakeMat, s * 0.9, 1.0, 3.02);
  }
  wheelsLow(group, 0.38, 0.3, 0.95, [-2.2, 2.0]);
  group.add(blobShadow(2.1, 6.2));
  return finish({ group, body, fronts: [], spinners: [], wheelR: 0.38, width: 2.1, length: 6.2, brakeMat, headMat, paintMats: [white], sirenA, sirenB, frontZ: -3.3 });
}

export function buildVehicle(style: VehicleStyle, colorOrOpts: number | BuildOptions): VehicleRig {
  const opts: BuildOptions = typeof colorOrOpts === 'number' ? { paint: { ...(PAINTS[0] as Paint), hex: colorOrOpts }, detail: 'low' } : colorOrOpts;
  switch (style) {
    case 'truck': return buildTruck(opts.paint?.hex ?? 0x2058b8);
    case 'ambulance': return buildAmbulance();
    case 'police': return buildCar(CAR_DEFS.sedan, { ...opts, detail: 'low' }, true);
    case 'sport': return buildCar(CAR_DEFS.aurora, { ...opts, detail: 'low' });
    case 'suv': return buildCar(CAR_DEFS.suv, { ...opts, detail: 'low' });
    case 'sedan': return buildCar(CAR_DEFS.sedan, { ...opts, detail: 'low' });
    default: return buildCar(CAR_DEFS[style as CarKind], opts);
  }
}
