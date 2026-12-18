// Traffic AI (port of game/traffic.py): sedans, sports cars, trucks, SUVs, police and ambulances with lane changes.
import { KIND_ORDER, KINDS, LANES, LANE_X, V_BASE } from '../config/constants.ts';
import type { TrafficKind } from '../config/constants.ts';
import type { PlayerState } from './player.ts';
import { kmh } from './player.ts';
import { Rng } from './rng.ts';

export interface TrafficCar {
  id: number;
  kind: TrafficKind;
  w: number; // normalised width
  len: number; // m
  lane: number;
  targetLane: number;
  x: number;
  z: number;
  baseSpeed: number;
  speed: number;
  colorIdx: number;
  timer: number;
  signal: number;
  blink: number; // -1 left, +1 right, 0 none
  prevRel: number | null;
  passed: boolean;
  minDx: number;
  hit: number;
  braking: boolean;
}

export type TrafficEvent = { type: 'overtake' | 'nearmiss'; car: TrafficCar };

export class TrafficManager {
  cars: TrafficCar[] = [];
  level = 1;
  rng: Rng;
  nextId = 1;
  constructor(rng: Rng) {
    this.rng = rng;
  }

  reset(playerZ: number, level = 1): void {
    this.level = level;
    this.cars = [];
    const target = this.targetCount();
    for (let i = 0; i < target; i++) this.spawn(playerZ, true);
  }

  targetCount(): number {
    return Math.min(30, 14 + 2 * this.level);
  }

  private pickKind(): TrafficKind {
    return KIND_ORDER[this.rng.weighted(KIND_ORDER.map((k) => KINDS[k].weight))] as TrafficKind;
  }

  spawn(playerZ: number, first = false): void {
    const rng = this.rng;
    for (let attempt = 0; attempt < 12; attempt++) {
      const kind = this.pickKind();
      const lane = rng.int(LANES);
      const rel = first ? rng.range(39, 500) : rng.range(200, 500);
      const z = playerZ + rel;
      if (this.cars.some((c) => Math.abs(c.z - z) < 13.9 && c.lane === lane)) continue;
      if (this.cars.filter((c) => Math.abs(c.z - z) < 33.3).length >= LANES - 1) continue;
      const spec = KINDS[kind];
      const boost = 1 + 0.035 * (this.level - 1);
      const base = rng.range(spec.speed[0], spec.speed[1]) * V_BASE * boost;
      this.cars.push({
        id: this.nextId++, kind, w: spec.w, len: spec.len, lane, targetLane: lane, x: LANE_X[lane] as number, z,
        baseSpeed: base, speed: base, colorIdx: rng.int(8), timer: rng.range(3, 8), signal: 0, blink: 0,
        prevRel: null, passed: false, minDx: 9, hit: 0, braking: false,
      });
      return;
    }
  }

  update(dt: number, p: PlayerState): TrafficEvent[] {
    const events: TrafficEvent[] = [];
    this.level = Math.min(10, 1 + Math.floor(p.distanceM / 2000));
    const rng = this.rng;
    for (const c of this.cars.slice()) {
      // car following: slow down behind a slower car in the same lane (within 27.8 m)
      let ahead: TrafficCar | null = null;
      let aheadD = 1e9;
      for (const o of this.cars) {
        if (o !== c && Math.abs(o.x - c.x) < 0.3) {
          const d = o.z - c.z;
          if (d > 0 && d < 27.8 && d < aheadD) {
            aheadD = d;
            ahead = o;
          }
        }
      }
      let tgt = c.baseSpeed;
      if (ahead && ahead.speed < c.speed) {
        tgt = Math.min(tgt, ahead.speed * 0.95);
        if (c.signal <= 0) c.timer = Math.min(c.timer, 0.6);
      }
      c.braking = tgt < c.speed * 0.985;
      c.speed += (tgt - c.speed) * Math.min(1, dt * 2);
      c.z += c.speed * dt;
      c.timer -= dt;
      if (c.signal > 0) {
        c.signal -= dt;
        if (c.signal <= 0) {
          c.lane = c.targetLane;
          c.blink = 0;
        }
      } else if (c.timer <= 0) {
        c.timer = rng.range(Math.max(2, 8 - this.level * 0.5), 9);
        const rel = c.z - p.z;
        if (!(rel > 0 && rel < 15.6)) {
          const opts = [c.lane - 1, c.lane + 1].filter(
            (l) => l >= 0 && l < LANES && !this.cars.some((o) => o !== c && o.lane === l && o.z - c.z > -19.4 && o.z - c.z < 25),
          );
          if (opts.length) {
            c.targetLane = rng.pick(opts);
            c.blink = c.targetLane < c.lane ? -1 : 1;
            c.signal = 0.8;
          }
        }
      }
      const xt = c.signal <= 0 ? (LANE_X[c.targetLane] as number) : (LANE_X[c.lane] as number);
      c.x += Math.max(-0.9 * dt, Math.min(0.9 * dt, xt - c.x));
      if (c.hit > 0) c.hit -= dt;
      const rel = c.z - p.z;
      if (Math.abs(rel) < 5) c.minDx = Math.min(c.minDx, Math.abs(c.x - p.x));
      if (rel <= 0 && !c.passed && c.prevRel !== null && c.prevRel > 0) {
        c.passed = true;
        if (Math.abs(c.x - p.x) >= (c.w + 0.3) * 0.45) {
          events.push({ type: 'overtake', car: c });
          if (c.minDx < 0.5 && kmh(p) > 140) events.push({ type: 'nearmiss', car: c });
        }
      }
      c.prevRel = rel;
      if (rel < -111 || rel > 611) {
        this.cars.splice(this.cars.indexOf(c), 1);
        this.spawn(p.z);
      }
    }
    while (this.cars.length < this.targetCount()) {
      const n = this.cars.length;
      this.spawn(p.z);
      if (this.cars.length === n) break;
    }
    return events;
  }

  /** The nearest police car / ambulance: dz = metres ahead (+) or behind (-), dx = lateral offset in road widths (+ = to the right). */
  nearestEmergencyInfo(p: PlayerState): { dz: number; dx: number; id: number } | null {
    let best: { dz: number; dx: number; id: number } | null = null;
    for (const c of this.cars) {
      if (c.kind !== 'police' && c.kind !== 'ambulance') continue;
      const dz = c.z - p.z;
      if (best === null || Math.abs(dz) < Math.abs(best.dz)) best = { dz, dx: c.x - p.x, id: c.id };
    }
    return best;
  }

  /** Distance (m) to the nearest police car / ambulance, or null. */
  nearestEmergency(p: PlayerState): number | null {
    let best: number | null = null;
    for (const c of this.cars) {
      if (c.kind === 'police' || c.kind === 'ambulance') {
        const d = Math.abs(c.z - p.z);
        best = best === null ? d : Math.min(best, d);
      }
    }
    return best;
  }
}
