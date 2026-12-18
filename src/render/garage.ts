// The garage: a dark studio with a turntable, reflective floor, neon backdrop and an orbit camera around the selected car.
import * as THREE from 'three';
import { PAINTS, WHEELS } from '../config/constants.ts';
import type { Paint, WheelDef } from '../config/constants.ts';
import { buildVehicle } from './carMesh.ts';
import type { VehicleRig, VehicleStyle } from './carMesh.ts';
import { Orbit } from './orbit.ts';

const STYLES: VehicleStyle[] = ['aurora', 'vortex', 'apex'];

export class GarageScene {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);
  orbit = new Orbit();
  rig: VehicleRig | null = null;
  key = '';
  time = 0;

  constructor(envMap: THREE.Texture | null) {
    this.scene.background = new THREE.Color(0x06070c);
    this.scene.fog = new THREE.Fog(0x06070c, 18, 42);
    if (envMap) {
      this.scene.environment = envMap;
      this.scene.environmentIntensity = 0.55;
    }
    const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64), new THREE.MeshStandardMaterial({ color: 0x0a0c12, metalness: 0.9, roughness: 0.22 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.01;
    this.scene.add(floor);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.2, 0.08, 64), new THREE.MeshStandardMaterial({ color: 0x15181f, metalness: 0.8, roughness: 0.3 }));
    plate.position.y = -0.04;
    this.scene.add(plate);
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.12, 3.24, 96), new THREE.MeshBasicMaterial({ color: 0x19e3ff, side: THREE.DoubleSide, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.006;
    this.scene.add(ring);
    // neon backdrop: vertical light bars on an arc behind the car
    const colors = [0x19e3ff, 0xff3d8b, 0x19e3ff, 0x7a46f0, 0xff3d8b, 0x19e3ff, 0x7a46f0];
    colors.forEach((c, i) => {
      const a = -Math.PI * 0.95 + (i / (colors.length - 1)) * Math.PI * 0.9 - Math.PI * 0.05;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 5.5, 0.16), new THREE.MeshBasicMaterial({ color: c, toneMapped: false }));
      bar.position.set(Math.sin(a) * 11, 2.75, Math.cos(a) * 11);
      this.scene.add(bar);
    });
    this.scene.add(new THREE.HemisphereLight(0x8fa6d8, 0x07080e, 0.55));
    const key = new THREE.SpotLight(0xffffff, 520, 40, 0.6, 0.6, 2);
    key.position.set(-6, 8, -7);
    key.target.position.set(0, 0.5, 0);
    const rim = new THREE.SpotLight(0x58c8ff, 380, 40, 0.7, 0.7, 2);
    rim.position.set(7, 4.5, 7);
    rim.target.position.set(0, 0.6, 0);
    const fill = new THREE.SpotLight(0xff8fc8, 160, 40, 0.8, 0.8, 2);
    fill.position.set(8, 3, -6);
    fill.target.position.set(0, 0.6, 0);
    this.scene.add(key, key.target, rim, rim.target, fill, fill.target);
  }

  setCar(carIndex: number, paintIdx: number, wheelIdx: number): void {
    const key = `${carIndex}:${paintIdx}:${wheelIdx}`;
    if (key === this.key && this.rig) return;
    if (this.rig) {
      this.scene.remove(this.rig.group);
      this.rig.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.geometry && !(m.userData as { shared?: boolean }).shared) m.geometry.dispose?.();
      });
    }
    const paint = PAINTS[paintIdx % PAINTS.length] as Paint;
    const wheel = WHEELS[wheelIdx % WHEELS.length] as WheelDef;
    this.rig = buildVehicle(STYLES[carIndex % STYLES.length] as VehicleStyle, { paint, wheel, detail: 'high' });
    this.rig.headMat.emissiveIntensity = 2.2;
    this.rig.brakeMat.emissiveIntensity = 0.8;
    this.scene.add(this.rig.group);
    this.key = key;
  }

  resize(aspect: number): void {
    this.camera.aspect = Math.max(0.2, aspect);
    // keep the car fully in view on narrow (portrait) screens
    this.camera.fov = aspect < 1 ? 52 : 38;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number): void {
    this.time += dt;
    this.orbit.update(dt);
    const p = this.orbit.position();
    this.camera.position.set(p[0], p[1], p[2]);
    this.camera.lookAt(this.orbit.target[0], this.orbit.target[1], this.orbit.target[2]);
    if (this.rig) for (const f of this.rig.fronts) f.rotation.y = Math.sin(this.time * 0.6) * 0.12;
  }
}
