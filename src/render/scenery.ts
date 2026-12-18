// Roadside scenery as instanced meshes: lamp posts, buildings, palms, bushes, signs, billboards, neon.
import * as THREE from 'three';
import { ROAD_HALF } from '../config/constants.ts';
import type { Road, RoadPath } from '../game/road.ts';
import type { WeatherEnv } from '../game/weather.ts';

interface Pool {
  mesh: THREE.InstancedMesh;
  n: number;
  max: number;
}

const BUILDING_COLORS = [0x8b97a8, 0xb9a99a, 0x7b8794, 0xa7b4c2, 0x9a8f86, 0x6f7f95, 0xc2b8a8, 0x7d8a8f, 0x90a0b0, 0xa89c92, 0x74808c, 0xb3bcc6];
const SIGN_COLORS = [0x1b6fd1, 0x1f8f4e, 0xd18a1b, 0xd13a3a, 0x7a3fd1, 0x1fa8b0];
const NEON_COLORS = [0xff2d95, 0x28e0ff, 0xffd32d, 0x7dff4d, 0xb06bff, 0xff7a2d];

const dummy = new THREE.Object3D();
const color = new THREE.Color();

function pool(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material, max: number, colored = false): Pool {
  const mesh = new THREE.InstancedMesh(geo, mat, max);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (colored) mesh.setColorAt(0, color.setHex(0xffffff)); // allocates instanceColor; uncoloured pools keep the material colour
  scene.add(mesh);
  return { mesh, n: 0, max };
}

export class Scenery {
  poles: Pool;
  lamps: Pool;
  buildings: Pool;
  trunks: Pool;
  crowns: Pool;
  bushes: Pool;
  signPoles: Pool;
  panels: Pool;
  neon: Pool;
  all: Pool[];

  constructor(scene: THREE.Scene) {
    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    const cyl = (r0: number, r1: number, h: number, seg: number) => {
      const g = new THREE.CylinderGeometry(r0, r1, h, seg);
      g.translate(0, h / 2, 0);
      return g;
    };
    const lambert = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.poles = pool(scene, cyl(0.07, 0.1, 7.5, 6), new THREE.MeshLambertMaterial({ color: 0x9aa0a8 }), 128);
    this.lamps = pool(scene, new THREE.BoxGeometry(1.5, 0.16, 0.5), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 128, true);
    this.buildings = pool(scene, box, lambert, 256, true);
    this.trunks = pool(scene, cyl(0.16, 0.26, 6, 6), new THREE.MeshLambertMaterial({ color: 0x7a5a3a }), 128);
    this.crowns = pool(scene, new THREE.IcosahedronGeometry(2.1, 0), new THREE.MeshLambertMaterial({ color: 0x2f8a3c, flatShading: true }), 128);
    this.bushes = pool(scene, new THREE.IcosahedronGeometry(0.9, 0), new THREE.MeshLambertMaterial({ color: 0x3d9a48, flatShading: true }), 128);
    this.signPoles = pool(scene, cyl(0.06, 0.06, 4.2, 6), new THREE.MeshLambertMaterial({ color: 0x8a9096 }), 96);
    this.panels = pool(scene, box, lambert, 96, true);
    this.neon = pool(scene, new THREE.BoxGeometry(0.35, 4.2, 0.35), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 64, true);
    this.all = [this.poles, this.lamps, this.buildings, this.trunks, this.crowns, this.bushes, this.signPoles, this.panels, this.neon];
  }

  private put(p: Pool, x: number, y: number, z: number, yaw: number, sx = 1, sy = 1, sz = 1, hex?: number, mul = 1): void {
    if (p.n >= p.max) return;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    p.mesh.setMatrixAt(p.n, dummy.matrix);
    if (hex !== undefined) p.mesh.setColorAt(p.n, color.setHex(hex).multiplyScalar(mul));
    p.n++;
  }

  update(road: Road, path: RoadPath, env: WeatherEnv, maxK: number): void {
    for (const p of this.all) p.n = 0;
    const last = Math.min(path.count - 1, maxK);
    const lampGlow = 0.35 + 0.65 * Math.min(1, env.dim * 3);
    const dark = 1 - env.dim * 0.55;
    for (let k = 1; k < last; k++) {
      const abs = path.first + k;
      const list = road.decor[((abs % road.n) + road.n) % road.n];
      if (!list || list.length === 0) continue;
      const h = path.h[k] as number;
      const rx = Math.cos(h);
      const rz = Math.sin(h);
      const bx = path.x[k] as number;
      const by = path.y[k] as number;
      const bz = -(path.z[k] as number);
      const yaw = -h;
      for (const d of list) {
        const off = d.off * ROAD_HALF;
        const sgn = d.off < 0 ? -1 : 1;
        const x = bx + rx * off;
        const z = bz + rz * off;
        switch (d.kind) {
          case 'light':
            this.put(this.poles, x, by, z, yaw);
            this.put(this.lamps, x - rx * sgn * 0.7, by + 7.4, z - rz * sgn * 0.7, yaw, 1, 1, 1, 0xfff0c8, lampGlow);
            break;
          case 'building': {
            const v = d.variant;
            const w = 12 + (v % 4) * 3;
            const dep = 12 + (v % 3) * 3;
            const hgt = 18 + ((v * 37) % 11) * 9;
            const push = dep / 2;
            this.put(this.buildings, bx + rx * (off + sgn * push), by - 0.5, bz + rz * (off + sgn * push), yaw, w, hgt, dep, BUILDING_COLORS[v % 12], dark);
            break;
          }
          case 'shop':
            this.put(this.buildings, bx + rx * (off + sgn * 5), by - 0.5, bz + rz * (off + sgn * 5), yaw, 12, 5 + (d.variant % 3), 10, BUILDING_COLORS[(d.variant + 3) % 12], dark);
            break;
          case 'palm':
            this.put(this.trunks, x, by, z, yaw, 1, 1 + (d.variant % 3) * 0.12, 1);
            this.put(this.crowns, x, by + 6.2, z, yaw, 1.3, 0.55, 1.3);
            break;
          case 'bush':
            this.put(this.bushes, x, by + 0.5, z, yaw, 1.2, 0.8, 1.2);
            break;
          case 'sign':
            this.put(this.signPoles, x, by, z, yaw);
            this.put(this.panels, x, by + 3.4, z, yaw, 2.6, 1.4, 0.12, SIGN_COLORS[d.variant % 6], dark);
            break;
          case 'board':
            this.put(this.signPoles, x - rx * 2, by, z - rz * 2, yaw, 1.4, 1.4, 1.4);
            this.put(this.signPoles, x + rx * 2, by, z + rz * 2, yaw, 1.4, 1.4, 1.4);
            this.put(this.panels, x, by + 5.2, z, yaw, 9, 4, 0.3, SIGN_COLORS[(d.variant + 2) % 6], dark);
            break;
          case 'neon':
            this.put(this.neon, x, by, z, yaw, 1, 1, 1, NEON_COLORS[d.variant % 6], 0.35 + 0.65 * env.neon);
            break;
          default:
            break;
        }
      }
    }
    for (const p of this.all) {
      p.mesh.count = p.n;
      p.mesh.instanceMatrix.needsUpdate = true;
      if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
    }
  }
}
