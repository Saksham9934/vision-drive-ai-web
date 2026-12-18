import test from 'node:test';
import assert from 'node:assert/strict';
import { GameCore } from '../src/game/gameCore.ts';
import type { GameEvent } from '../src/game/gameCore.ts';
import { CHECKPOINT_M, V_BASE } from '../src/config/constants.ts';
import { COAST, FULL_GAS, autopilot } from './helpers.ts';

const drive = (g: GameCore, secs: number, ctrl?: typeof FULL_GAS): GameEvent[] => {
  const out: GameEvent[] = [];
  for (let i = 0; i < secs * 60 && !g.over; i++) out.push(...g.update(1 / 60, ctrl ?? autopilot(g)));
  return out;
};

test('a fresh game: full health, 60 s on the clock, traffic ahead', () => {
  const g = new GameCore({ seed: 7, car: 1, weather: 'SUNNY' });
  assert.equal(g.player.health, 100);
  assert.equal(g.player.timeLeft, 60);
  assert.equal(g.traffic.cars.length, 16);
  assert.equal(g.car.name, 'VORTEX SV');
});

test('time runs out when standing still: game over "Time ran out", never negative score', () => {
  const g = new GameCore({ seed: 1, weather: 'SUNNY' });
  const ev = drive(g, 65, COAST);
  assert.ok(g.over);
  assert.equal(g.over.reason, 'Time ran out');
  assert.ok(ev.some((e) => e.type === 'gameover'));
  assert.ok(g.over.score >= 0);
});

test('checkpoint at 1500 m adds 25 s, 500 points and nitro', () => {
  const g = new GameCore({ seed: 3, weather: 'SUNNY' });
  g.godMode = true; // ignore traffic: this test is about the rules
  g.player.nitro = 10;
  const ev = drive(g, 45);
  const cp = ev.filter((e) => e.type === 'checkpoint');
  assert.ok(cp.length >= 1);
  assert.ok(g.nextCpM >= CHECKPOINT_M * 2);
  assert.ok(g.player.nitro > 40);
});

test('colliding costs health, triggers invulnerability and a collision event; emergency vehicles cost 5 s', () => {
  const g = new GameCore({ seed: 2, weather: 'SUNNY' });
  g.traffic.cars = [];
  g.traffic.spawn = () => {};
  g.player.speed = V_BASE * 0.8;
  g.traffic.cars.push({ id: 99, kind: 'police', w: 0.3, len: 4.7, lane: 1, targetLane: 1, x: g.player.x, z: g.player.z + 3, baseSpeed: 10, speed: 10,
    colorIdx: 0, timer: 99, signal: 0, blink: 0, prevRel: null, passed: false, minDx: 9, hit: 0, braking: false });
  const t0 = g.player.timeLeft;
  const ev = g.update(1 / 60, FULL_GAS);
  const col = ev.find((e) => e.type === 'collision');
  assert.ok(col && col.type === 'collision' && col.emergency);
  assert.ok(g.player.health < 90);
  assert.ok(g.player.invuln > 1.2);
  assert.ok(t0 - g.player.timeLeft > 4.9);
  const again = g.update(1 / 60, FULL_GAS);
  assert.ok(!again.some((e) => e.type === 'collision'), 'no double hit while invulnerable');
});

test('repeated crashes eventually wreck the car (game over "Your car was wrecked")', () => {
  const g = new GameCore({ seed: 4, weather: 'SUNNY' });
  g.traffic.spawn = () => {};
  let reason = '';
  for (let i = 0; i < 12 && !g.over; i++) {
    g.player.speed = V_BASE * 0.9;
    g.player.invuln = 0;
    g.traffic.cars = [{ id: i, kind: 'sedan', w: 0.3, len: 4.6, lane: 1, targetLane: 1, x: g.player.x, z: g.player.z + 2, baseSpeed: 5, speed: 5,
      colorIdx: 0, timer: 99, signal: 0, blink: 0, prevRel: null, passed: false, minDx: 9, hit: 0, braking: false }];
    g.update(1 / 60, FULL_GAS);
  }
  assert.ok(g.over);
  reason = g.over.reason;
  assert.equal(reason, 'Your car was wrecked');
});

test('god mode (menu attract) cannot be hurt and never ends', () => {
  const g = new GameCore({ seed: 8, weather: 'NIGHT' });
  g.godMode = true;
  drive(g, 90, undefined);
  assert.equal(g.over, null);
  assert.equal(g.player.health, 100);
});

test('long autopilot run stays numerically sane and deterministic', () => {
  const run = () => {
    const g = new GameCore({ seed: 99, car: 2, weather: 'AUTO' });
    g.godMode = true;
    const kinds = new Map<string, number>();
    for (let i = 0; i < 60 * 120; i++) {
      // weave a bit so overtakes / near misses happen
      const ctrl = autopilot(g, 1 + (Math.floor(i / 400) % 3), 1, i % 600 < 120);
      for (const e of g.update(1 / 60, ctrl)) kinds.set(e.type, (kinds.get(e.type) ?? 0) + 1);
      const p = g.player;
      assert.ok(Number.isFinite(p.speed) && Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.rpm), `NaN at ${i}`);
      assert.ok(p.x >= -2.4 - 1e-9 && p.x <= 2.4 + 1e-9);
    }
    return { z: g.player.z, score: g.player.score, overtaken: g.player.overtaken, kinds: [...kinds.entries()].sort() };
  };
  const a = run();
  const b = run();
  assert.deepEqual(a, b);
  assert.ok(a.overtaken > 5, `overtaken ${a.overtaken}`);
  assert.ok(a.score > 1000);
});

test('shift events fire on gear changes and weather events on transitions', () => {
  const g = new GameCore({ seed: 5, weather: 'AUTO' });
  g.godMode = true;
  const ev = drive(g, 70);
  assert.ok(ev.some((e) => e.type === 'shift' && e.up));
  assert.ok(ev.some((e) => e.type === 'weather'), 'AUTO weather changes inside a minute');
});

test('reset restores the starting state with a chosen car', () => {
  const g = new GameCore({ seed: 5, weather: 'SUNNY' });
  drive(g, 10);
  g.reset({ car: 2 });
  assert.equal(g.car.name, 'APEX ONE');
  assert.equal(g.player.z, 0);
  assert.equal(g.player.timeLeft, 60);
  assert.equal(g.over, null);
  assert.equal(g.nextCpM, CHECKPOINT_M);
});

import { TimeOfDay } from '../src/game/timeOfDay.ts';

test('environment = weather preset + time of day; gameplay grip only depends on the weather', () => {
  const day = new GameCore({ seed: 1, weather: 'SUNNY', timeMode: 'DAY' });
  const night = new GameCore({ seed: 1, weather: 'SUNNY', timeMode: 'NIGHT' });
  day.update(1 / 60, FULL_GAS);
  night.update(1 / 60, FULL_GAS);
  assert.equal(day.environment.night, 0);
  assert.ok(night.environment.night > 0.95 && night.environment.stars > 0.9);
  assert.ok(night.environment.light < day.environment.light * 0.3);
  assert.equal(day.weather.env.grip, night.weather.env.grip);
  assert.equal(day.weather.env.light, 1, 'the weather env itself is not modified');
});

test('a cycling day advances while driving and starts in the morning / afternoon', () => {
  const g = new GameCore({ seed: 5, weather: 'SUNNY', timeMode: 'CYCLE' });
  g.godMode = true;
  const h0 = g.tod.hour;
  assert.ok(h0 >= 7 && h0 <= 15, `start hour ${h0}`);
  drive(g, 30);
  const adv = (g.tod.hour - h0 + 24) % 24;
  assert.ok(Math.abs(adv - 1) < 0.02, `30 s = 1 hour, got ${adv}`);
  const fixed = new GameCore({ seed: 5, weather: 'SUNNY', timeMode: 'DUSK' });
  const hh = fixed.tod.hour;
  fixed.godMode = true;
  drive(fixed, 20);
  assert.equal(fixed.tod.hour, hh);
  assert.ok(fixed.environment.twilight > 0.5);
  const same = new GameCore({ seed: 5, weather: 'SUNNY', timeMode: 'CYCLE' });
  assert.equal(same.tod.hour, h0, 'deterministic for a seed');
});

test('changing the time of day does not change traffic or weather sequences (separate random generators)', () => {
  const a = new GameCore({ seed: 11, weather: 'AUTO', timeMode: 'DAY' });
  const b = new GameCore({ seed: 11, weather: 'AUTO', timeMode: 'CYCLE' });
  assert.deepEqual(a.traffic.cars.map((c) => [c.kind, c.lane, c.z.toFixed(3)]), b.traffic.cars.map((c) => [c.kind, c.lane, c.z.toFixed(3)]));
});

test('switching the clock mode on the fly', () => {
  const g = new GameCore({ seed: 2, weather: 'SUNNY', timeMode: 'DAY' });
  g.tod.setMode('NIGHT');
  g.update(1 / 60, FULL_GAS);
  assert.ok(g.environment.night > 0.95);
  assert.equal(new TimeOfDay('NIGHT').night, 1);
});
