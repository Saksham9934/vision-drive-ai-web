// Road surface (textured) + verges (vertex coloured grass / shoulder / rumble strips), rebuilt around the player every frame.
import * as THREE from 'three';
import { ROAD_HALF, SEG_M } from '../config/constants.ts';
import type { RoadPath } from '../game/road.ts';
import type { RGB, WeatherEnv } from '../game/weather.ts';

const SIDE_COLS = [-150, -9.2, -8.2, -ROAD_HALF, ROAD_HALF, 8.2, 9.2, 150];
const QUADS = [0, 1, 2, 4, 5, 6]; // skip quad 3 (the road itself)

function roadTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#6d7078';
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 5000; i++) {
      const v = 90 + Math.random() * 50;
      g.fillStyle = `rgba(${v},${v},${v + 4},0.25)`;
      g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
    }
    // lane lines: u = 1/4, 1/2, 3/4 dashed (3 m of a 12 m period); edge lines solid
    g.fillStyle = '#ececec';
    for (const u of [0.25, 0.5, 0.75]) g.fillRect(u * 512 - 3, 0, 6, 128);
    g.fillRect(0.018 * 512, 0, 7, 512);
    g.fillRect(0.982 * 512 - 7, 0, 7, 512);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const tmp = new THREE.Color();
function col(rgb: RGB, dim: number, out: Float32Array, o: number): void {
  tmp.setRGB((rgb[0] / 255) * (1 - dim * 0.4), (rgb[1] / 255) * (1 - dim * 0.4), (rgb[2] / 255) * (1 - dim * 0.4), THREE.SRGBColorSpace);
  out[o] = tmp.r;
  out[o + 1] = tmp.g;
  out[o + 2] = tmp.b;
}

export class RoadMesh {
  road: THREE.Mesh;
  sides: THREE.Mesh;
  rows: number;
  roadPos: Float32Array;
  roadUv: Float32Array;
  sidePos: Float32Array;
  sideCol: Float32Array;
  roadMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene, rows: number) {
    this.rows = rows;
    // road
    this.roadPos = new Float32Array(rows * 2 * 3);
    this.roadUv = new Float32Array(rows * 2 * 2);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(this.roadPos, 3).setUsage(THREE.DynamicDrawUsage));
    rg.setAttribute('uv', new THREE.BufferAttribute(this.roadUv, 2).setUsage(THREE.DynamicDrawUsage));
    const ri: number[] = [];
    for (let r = 0; r < rows - 1; r++) {
      const a = r * 2;
      ri.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    rg.setIndex(ri);
    this.roadMat = new THREE.MeshStandardMaterial({ map: roadTexture(), roughness: 0.92, metalness: 0.0, side: THREE.DoubleSide });
    this.road = new THREE.Mesh(rg, this.roadMat);
    this.road.frustumCulled = false;
    scene.add(this.road);
    // verges
    this.sidePos = new Float32Array(rows * 8 * 3);
    this.sideCol = new Float32Array(rows * 8 * 3);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.sidePos, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('color', new THREE.BufferAttribute(this.sideCol, 3).setUsage(THREE.DynamicDrawUsage));
    const si: number[] = [];
    for (let r = 0; r < rows - 1; r++) {
      for (const q of QUADS) {
        const a = r * 8 + q;
        const b = a + 1;
        const c = a + 8;
        const d = c + 1;
        si.push(a, b, d, a, d, c);
      }
    }
    sg.setIndex(si);
    this.sides = new THREE.Mesh(sg, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    this.sides.frustumCulled = false;
    scene.add(this.sides);
  }

  update(path: RoadPath, env: WeatherEnv): void {
    const rows = Math.min(this.rows, path.count);
    const rp = this.roadPos;
    const sp = this.sidePos;
    for (let k = 0; k < rows; k++) {
      const h = k > 0 ? ((path.h[k - 1] as number) + (path.h[k] as number)) / 2 : (path.h[0] as number);
      const rx = Math.cos(h);
      const rz = Math.sin(h);
      const cx = path.x[k] as number;
      const cy = path.y[k] as number;
      const cz = -(path.z[k] as number);
      // road: two columns
      const o = k * 6;
      rp[o] = cx - rx * ROAD_HALF; rp[o + 1] = cy + 0.02; rp[o + 2] = cz - rz * ROAD_HALF;
      rp[o + 3] = cx + rx * ROAD_HALF; rp[o + 4] = cy + 0.02; rp[o + 5] = cz + rz * ROAD_HALF;
      const v = ((path.first + k) * SEG_M) / 12;
      this.roadUv[k * 4] = 0; this.roadUv[k * 4 + 1] = v;
      this.roadUv[k * 4 + 2] = 1; this.roadUv[k * 4 + 3] = v;
      // verges: eight columns
      for (let c = 0; c < 8; c++) {
        const off = SIDE_COLS[c] as number;
        const i = (k * 8 + c) * 3;
        sp[i] = cx + rx * off;
        sp[i + 1] = cy + (c === 0 || c === 7 ? -0.25 : c === 3 || c === 4 ? 0.0 : -0.04);
        sp[i + 2] = cz + rz * off;
      }
      const abs = path.first + k;
      const grass = (abs >> 2) & 1 ? env.grassA : env.grassB;
      const rumble = (abs >> 1) & 1 ? env.rumbleA : env.rumbleB;
      const shoulder: RGB = [env.roadB[0] * 0.8, env.roadB[1] * 0.8, env.roadB[2] * 0.8];
      const colsRgb: RGB[] = [grass, shoulder, rumble, rumble, rumble, rumble, shoulder, grass];
      colsRgb[3] = rumble;
      colsRgb[4] = rumble;
      for (let c = 0; c < 8; c++) col(colsRgb[c] as RGB, env.dim, this.sideCol, (k * 8 + c) * 3);
    }
    const rg = this.road.geometry;
    const sg = this.sides.geometry;
    rg.setDrawRange(0, (rows - 1) * 6);
    sg.setDrawRange(0, (rows - 1) * QUADS.length * 6);
    for (const g of [rg, sg]) {
      (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }
    (rg.getAttribute('uv') as THREE.BufferAttribute).needsUpdate = true;
    (sg.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    rg.computeVertexNormals();
    sg.computeVertexNormals();
    this.roadMat.roughness = 0.92 - 0.6 * env.wet;
    this.roadMat.envMapIntensity = 0.3 + 1.2 * env.wet;
    this.roadMat.color.setScalar(1 - env.dim * 0.35);
  }
}
