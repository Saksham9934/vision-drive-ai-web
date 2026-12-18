import * as THREE from 'three';
import { cloudiness } from '../game/timeOfDay.ts';
import type { FinalEnv } from '../game/timeOfDay.ts';

const FRAG = `
uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 moonDir; uniform vec3 sunColor;
uniform float sunVis; uniform float moonVis; uniform float stars; uniform float uTime;
varying vec3 vDir;
float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main(){
  vec3 dir = normalize(vDir);
  float t = smoothstep(-0.02, 0.55, dir.y);
  vec3 col = mix(bottom, top, t);
  float sd = max(dot(dir, normalize(sunDir)), 0.0);
  col += sunColor / 255.0 * (pow(sd, 700.0) * 3.0 + pow(sd, 10.0) * 0.28) * sunVis;
  float md = dot(dir, normalize(moonDir));
  col += vec3(0.86, 0.9, 1.0) * smoothstep(0.9992, 0.9995, md) * moonVis;
  col += vec3(0.35, 0.45, 0.8) * pow(max(md, 0.0), 40.0) * 0.14 * moonVis;
  vec3 sp = floor(dir * 240.0);
  float h = hash(sp);
  float star = step(0.9962, h) * smoothstep(0.03, 0.4, dir.y) * stars;
  col += vec3(star) * (0.65 + 0.35 * sin(uTime * 2.0 + h * 60.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  mesh: THREE.Mesh;
  top = new THREE.Color();
  bottom = new THREE.Color();
  u: Record<string, { value: unknown }>;

  constructor(scene: THREE.Scene) {
    this.u = {
      top: { value: this.top }, bottom: { value: this.bottom },
      sunDir: { value: new THREE.Vector3(0, 1, 0) }, moonDir: { value: new THREE.Vector3(0, -1, 0) }, sunColor: { value: new THREE.Vector3(255, 244, 224) },
      sunVis: { value: 1 }, moonVis: { value: 0 }, stars: { value: 0 }, uTime: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.u,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: FRAG,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), mat);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  update(env: FinalEnv, cameraPos: THREE.Vector3, time: number): void {
    const f = env.flash;
    const white = new THREE.Color(1, 1, 1);
    this.top.setRGB(env.skyTop[0] / 255, env.skyTop[1] / 255, env.skyTop[2] / 255, THREE.SRGBColorSpace).lerp(white, f * 0.6);
    this.bottom.setRGB(env.skyBot[0] / 255, env.skyBot[1] / 255, env.skyBot[2] / 255, THREE.SRGBColorSpace).lerp(white, f * 0.5);
    (this.u.sunDir!.value as THREE.Vector3).set(env.sunDir[0], env.sunDir[1], env.sunDir[2]);
    (this.u.moonDir!.value as THREE.Vector3).set(env.moonDir[0], env.moonDir[1], env.moonDir[2]);
    (this.u.sunColor!.value as THREE.Vector3).set(env.sunColor[0], env.sunColor[1], env.sunColor[2]);
    this.u.sunVis!.value = env.sunVisible;
    const cloud = cloudiness(env);
    this.u.moonVis!.value = env.night * (1 - cloud) * (1 - f);
    this.u.stars!.value = env.stars * (1 - f);
    this.u.uTime!.value = time;
    this.mesh.position.copy(cameraPos);
  }
}
