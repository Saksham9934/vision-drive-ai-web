// Garage camera: smooth orbit / zoom / preset views around the car. Pure maths (no Three.js) so it is unit-tested.
export type ViewPreset = 'three-quarter' | 'front' | 'side' | 'rear' | 'top' | 'wheel';

export interface OrbitView { yaw: number; pitch: number; dist: number; target: [number, number, number] }

export const PRESETS: Record<ViewPreset, OrbitView> = {
  'three-quarter': { yaw: 0.65, pitch: 0.2, dist: 7.2, target: [0, 0.6, 0] },
  front: { yaw: 0, pitch: 0.1, dist: 7.0, target: [0, 0.6, 0] },
  side: { yaw: Math.PI / 2, pitch: 0.06, dist: 8.2, target: [0, 0.6, 0] },
  rear: { yaw: Math.PI, pitch: 0.12, dist: 7.0, target: [0, 0.6, 0] },
  top: { yaw: 0.0, pitch: 1.35, dist: 8.6, target: [0, 0.2, 0] },
  wheel: { yaw: 1.15, pitch: 0.08, dist: 3.1, target: [0.9, 0.38, -1.5] },
};

export const MIN_PITCH = -0.05;
export const MAX_PITCH = 1.4;
export const MIN_DIST = 2.4;
export const MAX_DIST = 11;

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Orbit {
  yaw: number;
  pitch: number;
  dist: number;
  target: [number, number, number];
  goal: OrbitView;
  idle = 0;
  autoRotate = true;
  preset: ViewPreset | null = 'three-quarter';

  constructor(view: OrbitView = PRESETS['three-quarter']) {
    this.yaw = view.yaw;
    this.pitch = view.pitch;
    this.dist = view.dist;
    this.target = [...view.target];
    this.goal = { ...view, target: [...view.target] };
  }

  /** Dragging rotates directly (no lag) and pauses the auto turntable. */
  drag(dx: number, dy: number): void {
    this.goal.yaw = wrapAngle(this.goal.yaw - dx * 0.008);
    this.goal.pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, this.goal.pitch + dy * 0.006));
    this.idle = 0;
    this.preset = null;
  }

  zoom(delta: number): void {
    this.goal.dist = Math.max(MIN_DIST, Math.min(MAX_DIST, this.goal.dist * Math.exp(delta * 0.0012)));
    this.idle = 0;
  }

  go(name: ViewPreset): void {
    const p = PRESETS[name];
    this.goal = { yaw: p.yaw, pitch: p.pitch, dist: p.dist, target: [...p.target] };
    this.preset = name;
    this.idle = 0;
  }

  update(dt: number): void {
    this.idle += dt;
    if (this.autoRotate && this.idle > 2.5 && this.preset !== 'wheel' && this.preset !== 'top') this.goal.yaw = wrapAngle(this.goal.yaw + dt * 0.35);
    const k = 1 - Math.exp(-dt * 7);
    this.yaw = wrapAngle(this.yaw + wrapAngle(this.goal.yaw - this.yaw) * k); // shortest way round
    this.pitch += (this.goal.pitch - this.pitch) * k;
    this.dist += (this.goal.dist - this.dist) * k;
    for (let i = 0; i < 3; i++) this.target[i] = (this.target[i] as number) + ((this.goal.target[i] as number) - (this.target[i] as number)) * k;
  }

  /** Camera position (renderer frame: the car faces -z). */
  position(): [number, number, number] {
    const cp = Math.cos(this.pitch);
    return [
      this.target[0] + Math.sin(this.yaw) * cp * this.dist,
      this.target[1] + Math.sin(this.pitch) * this.dist,
      this.target[2] - Math.cos(this.yaw) * cp * this.dist,
    ];
  }
}
