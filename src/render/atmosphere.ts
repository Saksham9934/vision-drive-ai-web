// Weather visuals: rain streaks (GPU animated), lightning bolts and headlight beams.
import * as THREE from 'three';
import { makeBolt, makeRainStreaks } from './effects.ts';

export const RAIN_MAX = 5000;
export const RAIN_BOX = { w: 38, h: 22, d: 70 };

export class Rain {
  mesh: THREE.LineSegments;
  uniforms: Record<string, { value: unknown }>;
  time = 0;

  constructor(scene: THREE.Scene) {
    const s = makeRainStreaks(RAIN_MAX, RAIN_BOX, 7);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(s.base, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(s.end, 1));
    g.setAttribute('aRand', new THREE.BufferAttribute(s.rand, 1));
    this.uniforms = {
      uTime: { value: 0 }, uVel: { value: new THREE.Vector3(1, -20, 8) }, uBox: { value: new THREE.Vector3(RAIN_BOX.w, RAIN_BOX.h, RAIN_BOX.d) },
      uIntensity: { value: 0 }, uLen: { value: 0.9 }, uColor: { value: new THREE.Vector3(0.75, 0.82, 0.95) }, uAlpha: { value: 0.5 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, fog: false,
      vertexShader: `
        attribute float aEnd; attribute float aRand;
        uniform float uTime; uniform vec3 uVel; uniform vec3 uBox; uniform float uIntensity; uniform float uLen; uniform float uAlpha;
        varying float vA;
        void main(){
          vec3 p = position + uVel * uTime;
          p.x = mod(p.x + uBox.x * 0.5, uBox.x) - uBox.x * 0.5;
          p.y = mod(p.y, uBox.y);
          p.z = mod(p.z + uBox.z, uBox.z * 1.1) - uBox.z;
          p -= normalize(uVel) * uLen * aEnd;
          vA = (aRand < uIntensity ? 1.0 : 0.0) * mix(uAlpha, 0.04, aEnd);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: 'uniform vec3 uColor; varying float vA; void main(){ if (vA < 0.01) discard; gl_FragColor = vec4(uColor, vA); }',
    });
    this.mesh = new THREE.LineSegments(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }

  /** count: streaks drawn at full intensity (quality); amount 0..1: current rain from the weather; speed in m/s; night 0..1 dims the colour. */
  update(dt: number, amount: number, count: number, speed: number, night: number, camera: THREE.Camera): void {
    this.mesh.visible = amount > 0.02;
    if (!this.mesh.visible) return;
    this.time = (this.time + dt) % 3000;
    this.uniforms.uTime!.value = this.time;
    this.uniforms.uIntensity!.value = amount;
    (this.uniforms.uVel!.value as THREE.Vector3).set(1.2, -20, Math.min(34, speed * 0.55 + 4));
    const col = this.uniforms.uColor!.value as THREE.Vector3;
    const k = 1 - 0.55 * night;
    col.set(0.75 * k, 0.82 * k, 0.95 * k);
    this.mesh.geometry.setDrawRange(0, Math.min(RAIN_MAX, count) * 2);
    this.mesh.position.set(camera.position.x, 0, camera.position.z);
  }
}

export class Lightning {
  group = new THREE.Group();
  mats: THREE.LineBasicMaterial[] = [];
  lines: THREE.LineSegments[] = [];
  t = 0;
  lastStrikes = 0;

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < 3; i++) {
      const m = new THREE.LineBasicMaterial({ color: 0xd6e4ff, transparent: true, opacity: 0, fog: false, depthWrite: false });
      const l = new THREE.LineSegments(new THREE.BufferGeometry(), m);
      l.frustumCulled = false;
      l.position.x = (i - 1) * 0.35; // three slightly offset copies read as a thicker bolt
      this.mats.push(m);
      this.lines.push(l);
      this.group.add(l);
    }
    this.group.visible = false;
    scene.add(this.group);
  }

  /** Call every frame with the weather's strike counter; spawns a bolt when it changes. */
  update(dt: number, strikes: number, look: { seed: number; bearing: number; distance: number }): void {
    if (strikes !== this.lastStrikes) {
      this.lastStrikes = strikes;
      const pts = makeBolt(look.seed);
      for (const l of this.lines) {
        l.geometry.dispose();
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
        l.geometry = g;
      }
      this.group.position.set(look.bearing * look.distance * 0.55, 0, -look.distance);
      this.group.scale.setScalar(look.distance / 400 + 0.5);
      this.t = 0.4;
    }
    if (this.t > 0) {
      this.t -= dt;
      const flick = this.t > 0.25 ? 1 : (Math.sin(this.t * 90) > 0 ? 1 : 0.25);
      for (const m of this.mats) m.opacity = Math.max(0, this.t / 0.4) * flick;
    }
    this.group.visible = this.t > 0;
  }
}

/** Soft additive light cones in front of the player's headlights (visible in fog, rain and at night). */
export function makeBeams(frontZ: number, spacing: number, y: number): { group: THREE.Group; uniforms: Record<string, { value: unknown }> } {
  const uniforms = { uOpacity: { value: 0 }, uLen: { value: 34 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    vertexShader: `
      uniform float uLen; varying float vFade; varying float vEdge;
      void main(){
        vFade = pow(1.0 - clamp(-position.z / uLen, 0.0, 1.0), 1.6);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vEdge = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: 'uniform float uOpacity; varying float vFade; varying float vEdge; void main(){ gl_FragColor = vec4(1.0, 0.95, 0.8, uOpacity * vFade * pow(vEdge, 1.5)); }',
  });
  const group = new THREE.Group();
  for (const s of [-1, 1]) {
    const g = new THREE.ConeGeometry(3.4, 34, 24, 1, true);
    g.rotateX(Math.PI / 2); // apex now at +z (behind), base forward at -z
    g.translate(0, 0, -17);
    const m = new THREE.Mesh(g, mat);
    m.position.set(s * spacing, y, frontZ + 0.1);
    m.rotation.x = 0.02;
    m.renderOrder = 4;
    group.add(m);
  }
  return { group, uniforms };
}
