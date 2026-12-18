// Dynamic weather: presets, smooth transitions, lightning and thunder (port of game/weather.py).
import { Rng } from './rng.ts';

export type WeatherName = 'SUNNY' | 'NIGHT' | 'RAIN' | 'FOG' | 'STORM';
export type WeatherMode = 'AUTO' | WeatherName;
export type RGB = [number, number, number];

export interface WeatherEnv {
  skyTop: RGB; skyBot: RGB; fog: RGB; fogDensity: number;
  light: number; rain: number; wet: number; grip: number; sun: number; stars: number; neon: number; storm: number;
  grassA: RGB; grassB: RGB; roadA: RGB; roadB: RGB; rumbleA: RGB; rumbleB: RGB; lane: RGB; dim: number; flash: number;
}

export const ORDER: WeatherName[] = ['SUNNY', 'NIGHT', 'RAIN', 'FOG', 'STORM'];

export const PRESETS: Record<WeatherName, WeatherEnv> = {
  SUNNY: { skyTop: [64, 132, 226], skyBot: [176, 218, 255], fog: [176, 218, 255], fogDensity: 1.6, light: 1.0, rain: 0, wet: 0, grip: 1.0, sun: 1, stars: 0, neon: 0.05, storm: 0,
    grassA: [66, 168, 78], grassB: [58, 154, 70], roadA: [104, 107, 114], roadB: [97, 100, 107], rumbleA: [225, 225, 225], rumbleB: [210, 40, 40], lane: [236, 236, 236], dim: 0, flash: 0 },
  NIGHT: { skyTop: [4, 5, 24], skyBot: [48, 16, 84], fog: [34, 14, 62], fogDensity: 2.2, light: 0.2, rain: 0, wet: 0.15, grip: 1.0, sun: 0, stars: 1, neon: 1, storm: 0,
    grassA: [10, 18, 30], grassB: [8, 14, 26], roadA: [40, 42, 62], roadB: [35, 37, 56], rumbleA: [120, 120, 150], rumbleB: [150, 30, 90], lane: [200, 200, 230], dim: 0.35, flash: 0 },
  RAIN: { skyTop: [46, 54, 68], skyBot: [98, 108, 124], fog: [88, 98, 114], fogDensity: 3.2, light: 0.55, rain: 0.8, wet: 0.85, grip: 0.82, sun: 0, stars: 0, neon: 0.45, storm: 0,
    grassA: [40, 84, 60], grassB: [36, 76, 55], roadA: [62, 66, 78], roadB: [56, 60, 72], rumbleA: [170, 170, 176], rumbleB: [150, 40, 46], lane: [210, 214, 222], dim: 0.2, flash: 0 },
  FOG: { skyTop: [150, 160, 172], skyBot: [190, 195, 200], fog: [188, 193, 199], fogDensity: 8.0, light: 0.75, rain: 0, wet: 0.2, grip: 0.95, sun: 0, stars: 0, neon: 0.3, storm: 0,
    grassA: [96, 124, 100], grassB: [90, 116, 94], roadA: [100, 104, 110], roadB: [94, 98, 104], rumbleA: [210, 210, 210], rumbleB: [190, 60, 60], lane: [235, 235, 235], dim: 0.1, flash: 0 },
  STORM: { skyTop: [14, 16, 28], skyBot: [58, 64, 84], fog: [50, 56, 72], fogDensity: 4.0, light: 0.3, rain: 1, wet: 1, grip: 0.7, sun: 0, stars: 0, neon: 0.6, storm: 1,
    grassA: [20, 38, 36], grassB: [18, 34, 32], roadA: [42, 46, 60], roadB: [37, 41, 55], rumbleA: [130, 130, 140], rumbleB: [120, 30, 40], lane: [190, 194, 205], dim: 0.4, flash: 0 },
};

const RGB_KEYS = ['skyTop', 'skyBot', 'fog', 'grassA', 'grassB', 'roadA', 'roadB', 'rumbleA', 'rumbleB', 'lane'] as const;
const NUM_KEYS = ['fogDensity', 'light', 'rain', 'wet', 'grip', 'sun', 'stars', 'neon', 'storm', 'dim', 'flash'] as const;

export function cloneEnv(e: WeatherEnv): WeatherEnv {
  const o = { ...e } as WeatherEnv;
  for (const k of RGB_KEYS) o[k] = [...e[k]] as RGB;
  return o;
}

export function lerpEnv(a: WeatherEnv, b: WeatherEnv, t: number, out: WeatherEnv): WeatherEnv {
  for (const k of NUM_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  for (const k of RGB_KEYS) {
    const o = out[k];
    o[0] = a[k][0] + (b[k][0] - a[k][0]) * t;
    o[1] = a[k][1] + (b[k][1] - a[k][1]) * t;
    o[2] = a[k][2] + (b[k][2] - a[k][2]) * t;
  }
  return out;
}

export class WeatherSystem {
  mode: WeatherMode;
  target: WeatherName;
  src: WeatherEnv;
  dst: WeatherEnv;
  env: WeatherEnv;
  t = 1;
  duration = 5;
  timer = 0;
  interval = 55;
  flashV = 0;
  lightningTimer: number;
  thunder: number[] = [];
  /** Number of lightning strikes so far, with the latest strike's look (for the renderer's bolt). */
  strikes = 0;
  strike = { seed: 0, bearing: 0, distance: 500 };
  rng: Rng;

  constructor(rng: Rng, mode: WeatherMode = 'AUTO', start: WeatherName = 'SUNNY') {
    this.rng = rng;
    this.mode = mode;
    this.target = mode === 'AUTO' ? start : mode;
    this.src = cloneEnv(PRESETS[this.target]);
    this.dst = cloneEnv(this.src);
    this.env = cloneEnv(this.src);
    this.lightningTimer = rng.range(3, 6);
  }

  get name(): WeatherName {
    return this.target;
  }

  setMode(mode: WeatherMode): void {
    this.mode = mode;
    if (mode !== 'AUTO') this.go(mode);
  }

  go(name: WeatherName): void {
    if (name === this.target && this.t >= 1) return;
    this.src = cloneEnv(this.env);
    this.dst = cloneEnv(PRESETS[name]);
    this.target = name;
    this.t = 0;
  }

  /** Returns the number of thunder claps that should be heard this step. */
  update(dt: number): number {
    let claps = 0;
    if (this.mode === 'AUTO') {
      this.timer += dt;
      if (this.timer > this.interval) {
        this.timer = 0;
        this.go(this.rng.pick(ORDER.filter((w) => w !== this.target)));
      }
    }
    if (this.t < 1) this.t = Math.min(1, this.t + dt / this.duration);
    const e = this.t * this.t * (3 - 2 * this.t);
    lerpEnv(this.src, this.dst, e, this.env);
    if (this.env.storm > 0.5) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = this.rng.range(4, 10);
        this.flashV = 1;
        this.strikes += 1;
        this.strike = { seed: this.rng.int(1 << 30), bearing: this.rng.range(-0.9, 0.9), distance: this.rng.range(250, 800) };
        this.thunder.push(this.rng.range(0.4, 2.2));
      }
    }
    this.flashV = Math.max(0, this.flashV - dt * 3.5);
    this.env.flash = this.flashV * (0.6 + 0.4 * this.rng.next());
    for (let i = this.thunder.length - 1; i >= 0; i--) {
      this.thunder[i] = (this.thunder[i] as number) - dt;
      if ((this.thunder[i] as number) <= 0) {
        this.thunder.splice(i, 1);
        claps++;
      }
    }
    return claps;
  }
}
