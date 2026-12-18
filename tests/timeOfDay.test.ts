import test from 'node:test';
import assert from 'node:assert/strict';
import { CYCLE_SECONDS, MODE_HOUR, TimeOfDay, composeEnv, cloudiness, nightFactor, sunDirection, sunElevationDeg, twilightFactor } from '../src/game/timeOfDay.ts';
import { PRESETS, WeatherSystem, cloneEnv } from '../src/game/weather.ts';
import { Rng } from '../src/game/rng.ts';

const near = (a: number, b: number, t: number, m = '') => assert.ok(Math.abs(a - b) <= t, `${m} ${a} vs ${b}`);
const env = (name: keyof typeof PRESETS, hour: number) => composeEnv(cloneEnv(PRESETS[name]), { hour, night: nightFactor(hour) });

test('sun elevation: +70 at noon, horizon at 06:00 and 18:00, below at night', () => {
  near(sunElevationDeg(12), 70, 1e-9);
  near(sunElevationDeg(6), 0, 1e-9);
  near(sunElevationDeg(18), 0, 1e-9);
  assert.ok(sunElevationDeg(0) < -60);
  assert.ok(sunElevationDeg(23) < 0);
});

test('night factor: day 0, night 1, smooth and symmetric around the horizon', () => {
  assert.equal(nightFactor(12.5), 0);
  assert.equal(nightFactor(0), 1);
  assert.equal(nightFactor(23.5), 1);
  const dusk = nightFactor(MODE_HOUR.DUSK);
  assert.ok(dusk > 0.2 && dusk < 0.7, `dusk ${dusk}`);
  near(nightFactor(5.5), nightFactor(18.5), 1e-9, 'symmetric');
  let prev = 0;
  for (let h = 15; h <= 21; h += 0.25) {
    const n = nightFactor(h);
    assert.ok(n >= prev - 1e-12, 'monotonic through the evening');
    prev = n;
  }
  assert.ok(twilightFactor(18) > 0.9 && twilightFactor(12) < 0.01 && twilightFactor(0) < 0.01);
});

test('sun direction is a unit vector, rises on the left, is high at noon, sets on the right', () => {
  for (const h of [0, 6, 9, 12, 15, 18, 21]) {
    const d = sunDirection(h);
    near(Math.hypot(...d), 1, 1e-9);
  }
  assert.ok(sunDirection(7)[0] < 0);
  assert.ok(sunDirection(17)[0] > 0);
  assert.ok(sunDirection(12)[1] > 0.9);
  assert.ok(sunDirection(0)[1] < -0.9);
});

test('clock: fixed modes pin the hour, CYCLE runs a full day in CYCLE_SECONDS and wraps', () => {
  assert.equal(new TimeOfDay('DAY').hour, MODE_HOUR.DAY);
  assert.equal(new TimeOfDay('NIGHT').hour, MODE_HOUR.NIGHT);
  const t = new TimeOfDay('DAY');
  t.update(1000);
  assert.equal(t.hour, MODE_HOUR.DAY);
  const c = new TimeOfDay('CYCLE', 9);
  for (let i = 0; i < CYCLE_SECONDS * 60 / 2; i++) c.update(1 / 60);
  near(c.hour, 21, 0.01, 'half a day later');
  for (let i = 0; i < CYCLE_SECONDS * 60 / 2; i++) c.update(1 / 60);
  near(c.hour, 9, 0.01, 'full day');
  c.setMode('DUSK');
  assert.equal(c.hour, MODE_HOUR.DUSK);
  assert.equal(new TimeOfDay('CYCLE', 13.5).label, '13:30');
});

test('midday + SUNNY equals the plain weather preset (Stage-1 look is unchanged)', () => {
  const e = env('SUNNY', 12.5);
  const p = PRESETS.SUNNY;
  for (const k of ['light', 'sun', 'stars', 'neon', 'dim', 'fogDensity', 'grip', 'rain', 'wet'] as const) near(e[k], p[k], 1e-9, k);
  assert.deepEqual(e.skyTop, p.skyTop);
  assert.deepEqual(e.skyBot, p.skyBot);
  assert.deepEqual(e.roadA, p.roadA);
  near(e.night, 0, 1e-9);
  near(e.sunVisible, 1, 1e-9);
});

test('SUNNY at night: dark sky and ground, stars, lamps/neon on, no sun, moon opposite the sun', () => {
  const day = env('SUNNY', 12.5);
  const night = env('SUNNY', 0);
  assert.ok(night.light < day.light * 0.3);
  assert.equal(night.sun, 0);
  assert.equal(night.sunVisible, 0);
  assert.ok(night.stars > 0.95);
  assert.ok(night.neon > 0.9 && night.dim >= 0.35);
  assert.ok(night.skyTop[2] < 60 && night.skyTop[0] < 20);
  assert.ok(night.grassA[1] < day.grassA[1] * 0.4);
  assert.ok(night.roadA[0] < day.roadA[0]);
  near(night.moonDir[1], -night.sunDir[1], 1e-9);
  assert.ok(night.moonDir[1] > 0.9);
  assert.equal(night.grip, day.grip, 'time of day does not change grip');
});

test('clouds hide stars and the sun; storms stay grey at night; weather grip/wetness are untouched', () => {
  assert.ok(cloudiness(PRESETS.SUNNY) < 0.01 && cloudiness(PRESETS.STORM) > 0.95 && cloudiness(PRESETS.RAIN) > 0.6);
  const sn = env('SUNNY', 0);
  const st = env('STORM', 0);
  assert.ok(st.stars < 0.1 && sn.stars > 0.9);
  assert.equal(env('RAIN', 12.5).sunVisible, 0);
  assert.equal(st.grip, PRESETS.STORM.grip);
  assert.equal(st.wet, PRESETS.STORM.wet);
  assert.ok(st.skyTop[2] - st.skyTop[0] < sn.skyTop[2] - sn.skyTop[0], 'a stormy night sky is greyer (less saturated blue) than a clear one');
  const fogDay = env('FOG', 12.5);
  const fogNight = env('FOG', 0);
  assert.ok(fogNight.light < fogDay.light);
  assert.ok(fogNight.fogDensity >= fogDay.fogDensity);
});

test('the NIGHT weather preset is a night at any time of day (no sun in the sky, no double darkening)', () => {
  const noon = env('NIGHT', 12.5);
  const mid = env('NIGHT', 0);
  assert.equal(noon.night, 1);
  assert.equal(noon.sunVisible, 0);
  assert.deepEqual(noon.skyTop, PRESETS.NIGHT.skyTop);
  assert.deepEqual(mid.skyTop, PRESETS.NIGHT.skyTop, 'already dark: not darkened twice');
  assert.equal(noon.light, PRESETS.NIGHT.light);
});

test('dusk: warm horizon, between day and night', () => {
  const day = env('SUNNY', 12.5);
  const dusk = env('SUNNY', MODE_HOUR.DUSK);
  const night = env('SUNNY', 0);
  assert.ok(dusk.twilight > 0.5);
  assert.ok(dusk.skyBot[0] > dusk.skyBot[2], 'orange-ish horizon (more red than blue)');
  assert.ok(dusk.light < day.light && dusk.light > night.light);
  assert.ok(dusk.sunColor[2] < 200 && day.sunColor[2] > 200, 'sun gets warmer at dusk');
  assert.ok(dusk.night > 0 && dusk.night < 1);
});

test('composeEnv does not mutate the weather environment and can reuse an output object', () => {
  const w = cloneEnv(PRESETS.RAIN);
  const before = JSON.stringify(w);
  const out = composeEnv(w, { hour: 0, night: 1 });
  composeEnv(w, { hour: 12.5, night: 0 }, out);
  assert.equal(JSON.stringify(w), before);
  near(out.night, 0, 1e-9);
});

test('weather transitions stay smooth through composeEnv (no jumps in the sky colour)', () => {
  const ws = new WeatherSystem(new Rng(1), 'SUNNY');
  ws.setMode('STORM');
  let prev = composeEnv(ws.env, { hour: 20, night: nightFactor(20) }).skyTop[2];
  for (let i = 0; i < 60 * 6; i++) {
    ws.update(1 / 60);
    const cur = composeEnv(ws.env, { hour: 20, night: nightFactor(20) }).skyTop[2];
    assert.ok(Math.abs(cur - prev) < 6, `jump ${cur - prev}`);
    prev = cur;
  }
});

test('lightning strikes are counted with a look (seed / bearing / distance) for the bolt renderer', () => {
  const ws = new WeatherSystem(new Rng(3), 'STORM');
  assert.equal(ws.strikes, 0);
  let seen = 0;
  let last = -1;
  const seeds = new Set<number>();
  for (let i = 0; i < 60 * 60; i++) {
    ws.update(1 / 60);
    if (ws.strikes !== last) {
      last = ws.strikes;
      seen++;
      seeds.add(ws.strike.seed);
      assert.ok(Math.abs(ws.strike.bearing) <= 0.9 && ws.strike.distance >= 250 && ws.strike.distance <= 800);
    }
  }
  assert.ok(ws.strikes >= 4);
  assert.ok(seeds.size >= 3, 'each strike looks different');
  const dry = new WeatherSystem(new Rng(3), 'SUNNY');
  for (let i = 0; i < 60 * 30; i++) dry.update(1 / 60);
  assert.equal(dry.strikes, 0);
});
