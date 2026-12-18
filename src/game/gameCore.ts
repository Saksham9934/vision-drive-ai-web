// Framework-free game logic: ties road, player, traffic, weather, scoring, checkpoints and game over together.
import { CHECKPOINT_BONUS, CHECKPOINT_M, V_BASE } from '../config/constants.ts';
import type { CarSpec, TimeMode } from '../config/constants.ts';
import { carOverlap, staticHit } from './collision.ts';
import { carFor, crashPlayer, newPlayer, stepPlayer } from './player.ts';
import type { Controls, PlayerState } from './player.ts';
import { Rng } from './rng.ts';
import { Road } from './road.ts';
import { TimeOfDay, composeEnv } from './timeOfDay.ts';
import type { FinalEnv } from './timeOfDay.ts';
import { TrafficManager } from './traffic.ts';
import type { TrafficCar } from './traffic.ts';
import { WeatherSystem, cloneEnv } from './weather.ts';
import type { WeatherMode, WeatherName } from './weather.ts';

export type GameEvent =
  | { type: 'overtake'; bonus: number }
  | { type: 'nearmiss'; bonus: number }
  | { type: 'collision'; car: TrafficCar; speedPct: number; emergency: boolean }
  | { type: 'roadside'; speedPct: number }
  | { type: 'pothole' }
  | { type: 'checkpoint'; bonusTime: number }
  | { type: 'shift'; up: boolean; gear: number }
  | { type: 'thunder' }
  | { type: 'weather'; name: WeatherName }
  | { type: 'gameover'; reason: string };

export interface GameOptions {
  seed?: number;
  car?: number;
  weather?: WeatherMode;
  timeMode?: TimeMode;
}

export interface GameResult {
  reason: string;
  score: number;
  distanceM: number;
  maxKmh: number;
  overtaken: number;
}

export class GameCore {
  seed: number;
  road: Road;
  rng: Rng;
  car: CarSpec;
  carIndex = 0;
  player: PlayerState;
  traffic: TrafficManager;
  weather: WeatherSystem;
  tod: TimeOfDay;
  /** What the renderer shows: the weather preset combined with the time of day. Gameplay (grip etc.) only uses `weather.env`. */
  environment: FinalEnv;
  nextCpM = CHECKPOINT_M;
  lastPothole = -1;
  over: GameResult | null = null;
  /** Attract mode (menu background): nothing can hurt the player. */
  godMode = false;
  elapsed = 0;
  prevGear = 1;
  lastWeather: WeatherName;

  constructor(opts: GameOptions = {}) {
    this.seed = opts.seed ?? 1234;
    this.road = new Road(11);
    this.rng = new Rng(this.seed);
    this.carIndex = opts.car ?? 0;
    this.car = carFor(this.carIndex);
    this.player = newPlayer(this.car);
    this.traffic = new TrafficManager(this.rng);
    this.weather = new WeatherSystem(this.rng, opts.weather ?? 'AUTO');
    this.tod = new TimeOfDay(opts.timeMode ?? 'DAY');
    this.environment = composeEnv(cloneEnv(this.weather.env), { hour: this.tod.hour, night: this.tod.night });
    this.lastWeather = this.weather.name;
    this.reset(opts);
  }

  reset(opts: GameOptions = {}): void {
    if (opts.seed !== undefined) this.seed = opts.seed;
    this.rng = new Rng(this.seed);
    if (opts.car !== undefined) this.carIndex = opts.car;
    this.car = carFor(this.carIndex);
    this.player = newPlayer(this.car);
    this.traffic = new TrafficManager(this.rng);
    this.weather = new WeatherSystem(this.rng, opts.weather ?? this.weather.mode);
    // a cycling day starts somewhere between 07:00 and 15:00 (separate generator: traffic / weather sequences are unchanged)
    this.tod = new TimeOfDay(opts.timeMode ?? this.tod.mode, new Rng((this.seed ^ 0x9e3779b9) >>> 0).range(7, 15));
    this.lastWeather = this.weather.name;
    this.refreshEnvironment();
    this.traffic.reset(this.player.z, 1);
    this.nextCpM = CHECKPOINT_M;
    this.lastPothole = -1;
    this.over = null;
    this.elapsed = 0;
    this.prevGear = 1;
  }

  private refreshEnvironment(): void {
    composeEnv(this.weather.env, { hour: this.tod.hour, night: this.tod.night }, this.environment);
  }

  /** One simulation step. Returns events for UI / audio. */
  update(dt: number, ctrl: Controls): GameEvent[] {
    const events: GameEvent[] = [];
    if (this.over) return events;
    const p = this.player;
    this.elapsed += dt;

    this.tod.update(dt);
    const claps = this.weather.update(dt);
    this.refreshEnvironment();
    for (let i = 0; i < claps; i++) events.push({ type: 'thunder' });
    if (this.weather.name !== this.lastWeather) {
      this.lastWeather = this.weather.name;
      events.push({ type: 'weather', name: this.weather.name });
    }

    stepPlayer(p, this.car, ctrl, dt, this.road.curveAt(p.z), this.weather.env.grip);
    if (p.gear !== this.prevGear) {
      events.push({ type: 'shift', up: p.gear > this.prevGear, gear: p.gear });
      this.prevGear = p.gear;
    }

    // potholes
    const seg = this.road.segIndex(p.z);
    const pot = this.road.pothole[seg];
    if (pot !== null && pot !== undefined && seg !== this.lastPothole && Math.abs(p.x - pot) < 0.14 && p.speed > V_BASE * 0.15) {
      this.lastPothole = seg;
      p.speed *= 0.985;
      events.push({ type: 'pothole' });
    }

    // traffic + scoring
    for (const ev of this.traffic.update(dt, p)) {
      if (ev.type === 'overtake') {
        p.overtaken += 1;
        const bonus = 100 * (1 + 0.1 * (this.traffic.level - 1));
        p.score += bonus;
        events.push({ type: 'overtake', bonus });
      } else {
        p.score += 50;
        events.push({ type: 'nearmiss', bonus: 50 });
      }
    }

    // collisions
    if (p.invuln <= 0 && !this.godMode) {
      let hit: TrafficCar | null = null;
      for (const c of this.traffic.cars) {
        const ov = carOverlap(p, c, this.car.len);
        if (ov) {
          hit = c;
          if (ov.axis === 'x') p.x += ov.push;
          else {
            p.z += ov.push;
            // separate the speeds along the road so we do not immediately re-collide
            if (ov.push < 0) p.speed = Math.min(p.speed, c.speed * 0.9);
            else p.speed = Math.max(p.speed, c.speed * 1.05);
          }
          break;
        }
      }
      if (hit) {
        const pct = crashPlayer(p);
        hit.hit = 1;
        hit.baseSpeed *= 0.85;
        const emergency = hit.kind === 'police' || hit.kind === 'ambulance';
        if (emergency) p.timeLeft -= 5;
        events.push({ type: 'collision', car: hit, speedPct: pct, emergency });
      } else if (staticHit(p, this.road) !== null) {
        const pct = crashPlayer(p, 0.7);
        p.x *= 0.85;
        events.push({ type: 'roadside', speedPct: pct });
      }
    }

    // checkpoints
    if (p.distanceM >= this.nextCpM) {
      this.nextCpM += CHECKPOINT_M;
      p.timeLeft += CHECKPOINT_BONUS;
      p.nitro = Math.min(this.car.nitro, p.nitro + 40);
      p.score += 500;
      events.push({ type: 'checkpoint', bonusTime: CHECKPOINT_BONUS });
    }

    if (this.godMode) {
      p.health = 100;
      p.timeLeft = Math.max(p.timeLeft, 30);
    } else if (p.health <= 0) this.finish('Your car was wrecked', events);
    else if (p.timeLeft <= 0) this.finish('Time ran out', events);
    return events;
  }

  private finish(reason: string, events: GameEvent[]): void {
    const p = this.player;
    this.over = { reason, score: Math.floor(p.score), distanceM: p.distanceM, maxKmh: p.maxKmh, overtaken: p.overtaken };
    events.push({ type: 'gameover', reason });
  }

  /** Distance in metres to the next checkpoint. */
  toCheckpoint(): number {
    return Math.max(0, this.nextCpM - this.player.distanceM);
  }

  /** Siren loudness 0..1 from the nearest emergency vehicle. */
  siren(): number {
    const d = this.traffic.nearestEmergency(this.player);
    return d === null ? 0 : Math.max(0, 1 - d / 166.7);
  }
}
