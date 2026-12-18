// Day / night cycle and the final environment the renderer uses = weather preset + time of day.
import type { TimeMode } from '../config/constants.ts';
import { cloneEnv } from './weather.ts';
import type { RGB, WeatherEnv } from './weather.ts';

export const CYCLE_SECONDS = 720; // one in-game day = 12 real minutes (30 s per hour)
export const MODE_HOUR: Record<Exclude<TimeMode, 'CYCLE'>, number> = { DAY: 12.5, DUSK: 17.9, NIGHT: 23.5 };

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixRgb = (a: RGB, b: RGB, t: number, out: RGB): RGB => {
  out[0] = mix(a[0], b[0], t);
  out[1] = mix(a[1], b[1], t);
  out[2] = mix(a[2], b[2], t);
  return out;
};

/** Sun elevation in degrees for an hour of the day: +70 at 12:00, 0 at 06:00 and 18:00, negative at night. */
export const sunElevationDeg = (hour: number): number => 70 * Math.sin(((hour - 6) / 12) * Math.PI);
/** 0 = full day, 1 = full night (smooth around the horizon). */
export const nightFactor = (hour: number): number => 1 - smooth(-6, 8, sunElevationDeg(hour));
/** Horizon glow: strongest when the sun is at the horizon (sunrise / sunset). */
export const twilightFactor = (hour: number): number => Math.exp(-(((sunElevationDeg(hour) + 1) / 9) ** 2));

export type V3 = [number, number, number];
/** Direction towards the sun in the renderer's frame (x right, y up, -z forward): rises on the left, sets on the right, mostly ahead. */
export function sunDirection(hour: number): V3 {
  const el = (sunElevationDeg(hour) * Math.PI) / 180;
  const az = ((hour - 6) / 12) * Math.PI - Math.PI / 2; // -90deg (left) at 06:00 .. +90deg (right) at 18:00
  return [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
}

export class TimeOfDay {
  mode: TimeMode;
  hour: number;
  constructor(mode: TimeMode = 'DAY', startHour = 9) {
    this.mode = mode;
    this.hour = mode === 'CYCLE' ? startHour : MODE_HOUR[mode];
  }
  setMode(mode: TimeMode): void {
    this.mode = mode;
    if (mode !== 'CYCLE') this.hour = MODE_HOUR[mode];
  }
  update(dt: number): void {
    if (this.mode !== 'CYCLE') return;
    this.hour = (this.hour + (dt * 24) / CYCLE_SECONDS) % 24;
  }
  get night(): number {
    return nightFactor(this.hour);
  }
  get label(): string {
    const h = Math.floor(this.hour);
    const m = Math.floor((this.hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}

export interface FinalEnv extends WeatherEnv {
  sunDir: V3;
  moonDir: V3;
  sunColor: RGB;
  night: number; // effective darkness 0..1 (time of day or a night weather preset)
  twilight: number;
  hour: number;
  sunVisible: number; // 0..1 sun disc visibility (clouds / night hide it)
}

const NIGHT_TOP: RGB = [5, 8, 30];
const NIGHT_BOT: RGB = [30, 18, 72];
const DUSK_GLOW: RGB = [255, 138, 64];
const tmp: RGB = [0, 0, 0];

/** Weather "cloudiness" 0..1 derived from the preset values (rain, fog, storm hide sun, moon and stars). */
export const cloudiness = (e: WeatherEnv): number => clamp(Math.max(e.rain * 0.85, (e.fogDensity - 1.6) / 6, e.storm));

/**
 * Combine a weather environment with the time of day. At full day with SUNNY weather the result equals the weather preset (so the
 * Stage-1 look is unchanged); at night it darkens sky / ground / light, lights up neon + lamps; at dusk it adds a warm horizon.
 */
export function composeEnv(weather: WeatherEnv, tod: { hour: number; night: number }, out: FinalEnv = cloneEnv(weather) as FinalEnv): FinalEnv {
  const w = weather;
  const cloud = cloudiness(w);
  const todNight = tod.night;
  const effNight = Math.max(todNight, w.stars); // the NIGHT weather preset is already a night
  const extra = clamp(todNight - w.stars); // how much darker than the preset we still have to go
  const twilight = twilightFactor(tod.hour) * (1 - cloud * 0.7) * (1 - w.stars);

  // start from the weather values
  for (const k of ['fogDensity', 'light', 'rain', 'wet', 'grip', 'sun', 'stars', 'neon', 'storm', 'dim', 'flash'] as const) out[k] = w[k];
  for (const k of ['skyTop', 'skyBot', 'fog', 'grassA', 'grassB', 'roadA', 'roadB', 'rumbleA', 'rumbleB', 'lane'] as const) {
    out[k][0] = w[k][0]; out[k][1] = w[k][1]; out[k][2] = w[k][2];
  }
  if (extra > 0) {
    const dark = (c: RGB, f: number) => { c[0] *= f; c[1] *= f; c[2] *= f; };
    // sky: towards a deep blue night, keeping some of the weather's grey when it is cloudy
    const nt: RGB = [mix(NIGHT_TOP[0], w.skyTop[0] * 0.22, cloud), mix(NIGHT_TOP[1], w.skyTop[1] * 0.22, cloud), mix(NIGHT_TOP[2], w.skyTop[2] * 0.26, cloud)];
    const nb: RGB = [mix(NIGHT_BOT[0], w.skyBot[0] * 0.3, cloud), mix(NIGHT_BOT[1], w.skyBot[1] * 0.3, cloud), mix(NIGHT_BOT[2], w.skyBot[2] * 0.34, cloud)];
    mixRgb(out.skyTop, nt, extra, out.skyTop);
    mixRgb(out.skyBot, nb, extra, out.skyBot);
    mixRgb(out.fog, [nb[0] * 0.8, nb[1] * 0.8, nb[2] * 0.85], extra, out.fog);
    for (const k of ['grassA', 'grassB'] as const) mixRgb(out[k], [out[k][0] * 0.25, out[k][1] * 0.25, out[k][2] * 0.3], extra, out[k]);
    for (const k of ['roadA', 'roadB'] as const) mixRgb(out[k], [out[k][0] * 0.55, out[k][1] * 0.55, out[k][2] * 0.65], extra, out[k]);
    for (const k of ['rumbleA', 'rumbleB'] as const) mixRgb(out[k], [out[k][0] * 0.55, out[k][1] * 0.55, out[k][2] * 0.6], extra, out[k]);
    dark(out.lane, mix(1, 0.85, extra));
    out.light = mix(w.light, w.light * 0.22, extra);
    out.sun = mix(w.sun, 0, extra);
    out.neon = Math.max(w.neon, 0.95 * extra);
    out.dim = Math.max(w.dim, 0.35 * extra);
    out.stars = extra * (1 - cloud) + w.stars * (1 - extra);
    out.fogDensity = w.fogDensity * mix(1, 1.25, extra);
  }
  if (twilight > 0.02) {
    // warm horizon + slightly warmer light around sunrise / sunset
    const g = twilight * (1 - effNight * 0.55);
    mixRgb(out.skyBot, DUSK_GLOW, g * 0.65, out.skyBot);
    mixRgb(out.fog, mixRgb(out.skyBot, out.fog, 0.4, tmp), g * 0.5, out.fog);
    mixRgb(out.skyTop, [out.skyTop[0] * 0.8 + 40, out.skyTop[1] * 0.65 + 20, out.skyTop[2] * 0.9 + 25], g * 0.35, out.skyTop);
    out.light = out.light * (1 - 0.25 * g);
  }
  out.sunDir = sunDirection(tod.hour);
  out.moonDir = [-out.sunDir[0], -out.sunDir[1], out.sunDir[2]];
  out.night = effNight;
  out.twilight = twilight;
  out.hour = tod.hour;
  out.sunVisible = clamp(w.sun * (1 - effNight) * (1 - cloud));
  const warm = clamp(twilight * 1.2);
  out.sunColor = [255, mix(244, 150, warm), mix(224, 90, warm)];
  return out;
}
