// Three.js presentation of the GameCore state. All gameplay lives in game/; this file only draws it.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PAINTS, ROAD_HALF, SEG_M, V_BASE, WHEELS } from '../config/constants.ts';
import type { Paint, Quality, TrafficKind, WheelDef } from '../config/constants.ts';
import type { GameCore } from '../game/gameCore.ts';
import type { TrafficCar } from '../game/traffic.ts';
import { cloudiness } from '../game/timeOfDay.ts';
import { Lightning, Rain, makeBeams } from './atmosphere.ts';
import { buildVehicle } from './carMesh.ts';
import type { VehicleRig, VehicleStyle } from './carMesh.ts';
import { GarageScene } from './garage.ts';
import { RoadMesh } from './roadMesh.ts';
import { Scenery } from './scenery.ts';
import { Sky } from './sky.ts';
import { GRAPHICS, cameraFov } from './graphics.ts';


const TRAFFIC_COLORS = [0xd9dde3, 0x20242b, 0xb3202a, 0x2058b8, 0x8a929c, 0xe6c229, 0x1f7a4d, 0xe07a1f];
const PLAYER_STYLES: VehicleStyle[] = ['aurora', 'vortex', 'apex'];
const BACK = 8;

export type ViewMode = 'chase' | 'hood' | 'orbit';
export interface PlayerLook { paintIdx: number; wheelIdx: number }

export class Renderer3D {
  canvas: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.2, 2400);
  sky: Sky;
  roadMesh: RoadMesh;
  scenery: Scenery;
  rain: Rain;
  lightning: Lightning;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  headlights: THREE.SpotLight[] = [];
  beamUniforms: Record<string, { value: unknown }> | null = null;
  fog = new THREE.FogExp2(0xb0daff, 0.003);
  envTexture: THREE.Texture;
  garage: GarageScene | null = null;
  quality: Quality;
  scale = 1;
  width = 1;
  height = 1;
  playerRig: VehicleRig | null = null;
  playerKey = '';
  traffic = new Map<number, { rig: VehicleRig; kind: TrafficKind; prevX: number; yaw: number }>();
  freeRigs = new Map<TrafficKind, VehicleRig[]>();
  shakeAmt = 0;
  camX = 0;
  pitchSm = 0;
  rollSm = 0;
  time = 0;
  motionScale = 1; // 1 = normal; lower for prefers-reduced-motion (camera shake, lightning flashes)
  beamGroup: THREE.Object3D | null = null;

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.canvas = canvas;
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: GRAPHICS[quality].antialias, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    pmrem.dispose();
    this.scene.fog = this.fog;
    this.sky = new Sky(this.scene);
    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x405040, 1);
    this.sun = new THREE.DirectionalLight(0xfff1d6, 2);
    this.sun.position.set(-60, 90, 40);
    this.scene.add(this.hemi, this.sun);
    for (let i = 0; i < 2; i++) {
      const sl = new THREE.SpotLight(0xfff2d8, 0, 90, 0.45, 0.7, 1.4);
      this.headlights.push(sl);
      this.scene.add(sl, sl.target);
    }
    this.roadMesh = new RoadMesh(this.scene, BACK + GRAPHICS.ultra.ahead + 2);
    this.scenery = new Scenery(this.scene);
    this.rain = new Rain(this.scene);
    this.lightning = new Lightning(this.scene);
    this.applyPixelRatio();
  }

  /** Draw calls / triangles of the last frame (for the F3 readout). */
  info(): { calls: number; triangles: number; pixelRatio: number } {
    const i = this.renderer.info.render;
    return { calls: i.calls, triangles: i.triangles, pixelRatio: this.renderer.getPixelRatio() };
  }

  setQuality(q: Quality): void {
    this.quality = q;
    this.applyPixelRatio();
  }

  setScale(s: number): void {
    this.scale = Math.max(0.4, Math.min(1, s));
    this.applyPixelRatio();
  }

  private applyPixelRatio(): void {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    this.renderer.setPixelRatio(Math.min(dpr, GRAPHICS[this.quality].maxPixelRatio) * this.scale);
    this.renderer.setSize(this.width, this.height, false);
  }

  resize(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.garage?.resize(this.width / this.height);
  }

  addShake(a: number): void {
    this.shakeAmt = Math.min(1.2, this.shakeAmt + a);
  }

  private ensurePlayer(carIndex: number, look: PlayerLook): void {
    const key = `${carIndex}:${look.paintIdx}:${look.wheelIdx}`;
    if (this.playerKey === key && this.playerRig) return;
    if (this.playerRig) this.scene.remove(this.playerRig.group);
    const paint = PAINTS[look.paintIdx % PAINTS.length] as Paint;
    const wheel = WHEELS[look.wheelIdx % WHEELS.length] as WheelDef;
    const rig = buildVehicle(PLAYER_STYLES[carIndex % 3] as VehicleStyle, { paint, wheel, detail: 'high' });
    const beams = makeBeams(rig.frontZ, rig.width * 0.31, 0.62);
    rig.group.add(beams.group);
    this.beamGroup = beams.group;
    this.beamUniforms = beams.uniforms;
    this.playerRig = rig;
    this.scene.add(rig.group);
    this.playerKey = key;
  }

  private takeRig(car: TrafficCar): VehicleRig {
    const free = this.freeRigs.get(car.kind);
    let rig = free?.pop();
    if (!rig) {
      rig = buildVehicle(car.kind, TRAFFIC_COLORS[car.colorIdx % 8] as number);
      this.scene.add(rig.group);
    }
    rig.setPaint(TRAFFIC_COLORS[car.colorIdx % 8] as number);
    rig.group.visible = true;
    return rig;
  }

  private releaseRig(kind: TrafficKind, rig: VehicleRig): void {
    rig.group.visible = false;
    const list = this.freeRigs.get(kind) ?? [];
    list.push(rig);
    this.freeRigs.set(kind, list);
  }

  private animateRig(rig: VehicleRig, speed: number, steer: number, dt: number): void {
    const spin = (speed * dt) / rig.wheelR;
    for (const s of rig.spinners) s.rotation.x -= spin;
    for (const f of rig.fronts) f.rotation.y = -steer * 0.45;
  }

  /** Garage view (turntable + orbit camera). */
  getGarage(): GarageScene {
    if (!this.garage) {
      this.garage = new GarageScene(this.envTexture);
      this.garage.resize(this.width / this.height);
    }
    return this.garage;
  }

  renderGarage(dt: number): void {
    const g = this.getGarage();
    g.update(dt);
    this.renderer.toneMappingExposure = 1;
    this.renderer.render(g.scene, g.camera);
  }

  render(core: GameCore, dt: number, view: ViewMode, look: PlayerLook, braking: boolean): void {
    this.time += dt;
    const p = core.player;
    const env = core.environment;
    const q = GRAPHICS[this.quality];
    const flash = env.flash * this.motionScale;
    const road = core.road;
    const path = road.path(p.z, BACK, q.ahead);
    const cloud = cloudiness(env);

    // --- environment: weather + time of day
    this.fog.color.setRGB(env.fog[0] / 255, env.fog[1] / 255, env.fog[2] / 255, THREE.SRGBColorSpace);
    this.fog.density = env.fogDensity * 0.00192;
    this.scene.background = this.fog.color;
    this.hemi.color.setRGB(env.skyBot[0] / 255, env.skyBot[1] / 255, env.skyBot[2] / 255, THREE.SRGBColorSpace);
    this.hemi.groundColor.setRGB((env.grassA[0] / 255) * 0.6, (env.grassA[1] / 255) * 0.6, (env.grassA[2] / 255) * 0.6, THREE.SRGBColorSpace);
    this.hemi.intensity = 0.35 + 1.1 * env.light + flash * 2;
    const useSun = env.sunVisible > 0.05;
    const dir = useSun ? env.sunDir : env.moonDir;
    this.sun.position.set(dir[0] * 120, Math.max(dir[1], 0.2) * 120, dir[2] * 120);
    if (useSun) {
      this.sun.color.setRGB(env.sunColor[0] / 255, env.sunColor[1] / 255, env.sunColor[2] / 255, THREE.SRGBColorSpace);
      this.sun.intensity = 2.4 * env.sunVisible * Math.max(0.35, env.light) + flash * 1.5;
    } else {
      this.sun.color.setRGB(0.55, 0.65, 1.0, THREE.SRGBColorSpace);
      this.sun.intensity = 0.75 * env.night * (1 - cloud) + flash * 1.5;
    }
    this.scene.environmentIntensity = 0.12 + 0.88 * env.light;
    this.renderer.toneMappingExposure = 1 + flash * 0.6 + 0.12 * env.night;
    const dark = Math.min(1, env.dim * 2.5);
    const beam = 900 * dark;
    for (const hl of this.headlights) {
      hl.visible = q.spotlights;
      hl.intensity = q.spotlights ? beam : 0;
    }
    if (this.beamGroup) this.beamGroup.visible = q.beams;
    if (this.beamUniforms) {
      const hazy = Math.min(1, env.fogDensity / 4 + env.rain);
      this.beamUniforms.uOpacity!.value = 0.5 * dark * (0.25 + 0.75 * hazy) + 0.12 * env.night;
    }

    // --- road + scenery + sky + weather effects
    this.roadMesh.update(path, env);
    this.scenery.update(road, path, env, Math.min(path.count - 1, BACK + q.scenery));
    this.sky.update(env, this.camera.position, this.time);
    this.rain.update(dt, env.rain, q.rain, p.speed, env.night, this.camera);
    this.lightning.update(dt, core.weather.strikes, core.weather.strike);

    // --- player
    this.ensurePlayer(core.carIndex, look);
    const rig = this.playerRig as VehicleRig;
    const px = p.x * ROAD_HALF;
    const slope = road.slopeAt(p.z);
    const pitchTarget = Math.atan(slope) + Math.max(-0.05, Math.min(0.05, p.accel * 0.0018));
    const rollTarget = -p.steer * Math.min(1, p.speed / V_BASE) * 0.045;
    this.pitchSm += (pitchTarget - this.pitchSm) * Math.min(1, dt * 8);
    this.rollSm += (rollTarget - this.rollSm) * Math.min(1, dt * 8);
    rig.group.position.set(px, 0, 0);
    rig.group.rotation.set(0, -p.steer * Math.min(1, p.speed / V_BASE) * 0.08, 0);
    rig.body.rotation.set(this.pitchSm, 0, this.rollSm);
    rig.body.visible = view !== 'hood';
    rig.brakeMat.emissiveIntensity = braking ? 2.4 : 0.35 + 0.5 * env.night;
    rig.headMat.emissiveIntensity = 0.3 + 2.4 * dark;
    this.animateRig(rig, p.speed, p.steer, dt);
    this.headlights[0]?.position.set(px - 0.7, 0.8, rig.frontZ);
    this.headlights[1]?.position.set(px + 0.7, 0.8, rig.frontZ);
    this.headlights[0]?.target.position.set(px - 0.7, 0, -40);
    this.headlights[1]?.target.position.set(px + 0.7, 0, -40);

    // --- traffic
    const seen = new Set<number>();
    for (const c of core.traffic.cars) {
      const pt = road.pointOn(path, c.z);
      if (!pt || c.z - p.z > q.ahead * SEG_M - 10) continue;
      seen.add(c.id);
      let rec = this.traffic.get(c.id);
      if (!rec) {
        rec = { rig: this.takeRig(c), kind: c.kind, prevX: c.x, yaw: 0 };
        this.traffic.set(c.id, rec);
      }
      const off = c.x * ROAD_HALF;
      const rx = Math.cos(pt.h);
      const rz = Math.sin(pt.h);
      const lateralV = ((c.x - rec.prevX) * ROAD_HALF) / Math.max(dt, 1e-3);
      rec.prevX = c.x;
      rec.yaw += (Math.atan2(lateralV, Math.max(c.speed, 5)) - rec.yaw) * Math.min(1, dt * 10);
      const g = rec.rig.group;
      g.position.set(pt.x + rx * off, pt.y, -pt.z + rz * off);
      g.rotation.set(0, -pt.h - rec.yaw, 0);
      rec.rig.brakeMat.emissiveIntensity = c.braking ? 2.4 : 0.35 + 0.5 * env.night;
      rec.rig.headMat.emissiveIntensity = 0.3 + 2.2 * dark;
      this.animateRig(rec.rig, c.speed, 0, dt);
      if (rec.rig.sirenA && rec.rig.sirenB) {
        const on = (c.kind === 'police' || c.kind === 'ambulance') && Math.sin(this.time * 14) > 0;
        rec.rig.sirenA.emissiveIntensity = on ? 4 : 0;
        rec.rig.sirenB.emissiveIntensity = on ? 0 : 4;
      }
      g.rotation.z = c.hit > 0 ? Math.sin(this.time * 40) * 0.03 * c.hit : 0;
    }
    for (const [id, rec] of this.traffic) {
      if (!seen.has(id)) {
        this.releaseRig(rec.kind, rec.rig);
        this.traffic.delete(id);
      }
    }

    // --- camera
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2.2);
    const sh = this.shakeAmt * 0.18 * this.motionScale;
    const speedPct = Math.min(1.4, p.speed / V_BASE);
    const fov = cameraFov(62 + 16 * Math.min(1, speedPct) + (p.nitroActive ? 8 : 0), this.camera.aspect);
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 4);
      this.camera.updateProjectionMatrix();
    }
    this.camX += (px - this.camX) * Math.min(1, dt * 6);
    const jx = (Math.random() - 0.5) * sh;
    const jy = (Math.random() - 0.5) * sh;
    if (view === 'hood') {
      this.camera.position.set(px + jx, 1.15 + jy, -0.5);
      this.camera.lookAt(px, 1.1 + slope * 20, -30);
    } else if (view === 'orbit') {
      const a = this.time * 0.25;
      this.camera.position.set(px + Math.sin(a) * 8, 2.1 + Math.sin(a * 0.7) * 0.6, Math.cos(a) * 8);
      this.camera.lookAt(px, 0.8, 0);
    } else {
      this.camera.position.set(this.camX * 0.85 + jx, 3.0 + jy, 8.6);
      this.camera.lookAt(this.camX * 0.45, 1.3 + slope * 12, -26);
    }
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.renderer.dispose();
  }
}
