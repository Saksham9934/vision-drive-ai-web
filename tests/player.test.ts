import test from 'node:test';
import assert from 'node:assert/strict';
import { crashPlayer, kmh, newPlayer, stepPlayer } from '../src/game/player.ts';
import type { Controls } from '../src/game/player.ts';
import { CARS, V_BASE } from '../src/config/constants.ts';
import { COAST, FULL_GAS } from './helpers.ts';

const run = (p: ReturnType<typeof newPlayer>, car = CARS[0]!, ctrl: Controls = FULL_GAS, secs = 1, curve = 0, grip = 1) => {
  for (let t = 0; t < secs * 60; t++) stepPlayer(p, car, ctrl, 1 / 60, curve, grip);
};

test('full throttle: roughly 0-100 km/h in about two seconds and approaches the top speed', () => {
  const car = CARS[0]!;
  const p = newPlayer(car);
  let t100 = -1;
  for (let i = 0; i < 60 * 12; i++) {
    stepPlayer(p, car, FULL_GAS, 1 / 60, 0, 1);
    if (t100 < 0 && kmh(p) >= 100) t100 = i / 60;
  }
  assert.ok(t100 > 1.5 && t100 < 3.5, `0-100 in ${t100}s`);
  assert.ok(Math.abs(p.speed - V_BASE * car.top) < 0.01);
});

test('top speed ordering follows the car specs and nitro raises it', () => {
  const tops = CARS.map((car) => {
    const p = newPlayer(car);
    run(p, car, FULL_GAS, 15);
    return p.speed;
  });
  assert.ok(tops[0]! < tops[1]! && tops[1]! < tops[2]!);
  const car = CARS[2]!;
  const p = newPlayer(car);
  run(p, car, FULL_GAS, 10);
  const before = p.speed;
  run(p, car, { ...FULL_GAS, nitro: true }, 2);
  assert.ok(p.speed > before * 1.1);
  assert.ok(p.nitro < car.nitro);
  assert.equal(p.nitroActive, true);
});

test('nitro runs dry, refills while off, and needs speed to start', () => {
  const car = CARS[0]!;
  const p = newPlayer(car);
  stepPlayer(p, car, { ...FULL_GAS, nitro: true }, 1 / 60, 0, 1);
  assert.equal(p.nitroActive, false, 'standstill: no nitro');
  run(p, car, FULL_GAS, 5);
  run(p, car, { ...FULL_GAS, nitro: true }, 3.7); // 100 units at 26/s: nearly empty
  assert.ok(p.nitro < 5, `nitro ${p.nitro}`);
  run(p, car, { ...FULL_GAS, nitro: true }, 1); // keeps being refused below 1 unit, only flickers at the threshold
  assert.ok(p.nitro < 5);
  const low = p.nitro;
  run(p, car, FULL_GAS, 4);
  assert.ok(p.nitro > low + 9 && p.nitro < low + 11, `refill ${p.nitro - low}`);
});

test('braking is stronger than coasting, speed never goes negative', () => {
  const car = CARS[0]!;
  const a = newPlayer(car);
  const b = newPlayer(car);
  run(a, car, FULL_GAS, 6);
  run(b, car, FULL_GAS, 6);
  run(a, car, COAST, 0.5);
  run(b, car, { steer: 0, throttle: 0, brake: 1, nitro: false }, 0.5);
  assert.ok(b.speed < a.speed);
  run(b, car, { steer: 0, throttle: 0, brake: 1, nitro: false }, 3);
  assert.equal(b.speed, 0);
});

test('no steering authority at a standstill, full authority at speed; grip scales it', () => {
  const car = CARS[0]!;
  const still = newPlayer(car);
  run(still, car, { steer: 1, throttle: 0, brake: 0, nitro: false }, 1);
  assert.equal(still.x, 0);
  const dry = newPlayer(car);
  const wet = newPlayer(car);
  run(dry, car, FULL_GAS, 5);
  run(wet, car, FULL_GAS, 5);
  const x0 = dry.x;
  run(dry, car, { ...FULL_GAS, steer: 1 }, 0.3, 0, 1);
  run(wet, car, { ...FULL_GAS, steer: 1 }, 0.3, 0, 0.7);
  assert.ok(dry.x - x0 > 0.3);
  assert.ok(wet.x < dry.x);
});

test('road curves push the car outward; position is clamped to the grass limit', () => {
  const car = CARS[0]!;
  const p = newPlayer(car);
  run(p, car, FULL_GAS, 5);
  run(p, car, FULL_GAS, 1, 5);
  assert.ok(p.x < 0, 'right-hand curve pushes the car left');
  run(p, car, { ...FULL_GAS, steer: 1 }, 20);
  assert.ok(p.x <= 2.4 + 1e-9);
});

test('driving on the grass bleeds speed', () => {
  const car = CARS[0]!;
  const a = newPlayer(car);
  const b = newPlayer(car);
  run(a, car, FULL_GAS, 6);
  run(b, car, FULL_GAS, 6);
  b.x = 1.8;
  run(a, car, FULL_GAS, 1);
  run(b, car, FULL_GAS, 1);
  assert.equal(b.offroad, true);
  assert.ok(b.speed < a.speed * 0.8);
});

test('gears climb with speed, rpm stays within limits, score and clock advance', () => {
  const car = CARS[1]!;
  const p = newPlayer(car);
  const gears = new Set<number>();
  for (let i = 0; i < 60 * 15; i++) {
    stepPlayer(p, car, FULL_GAS, 1 / 60, 0, 1);
    gears.add(p.gear);
    assert.ok(p.rpm >= 800 && p.rpm <= 8201, `rpm ${p.rpm}`);
  }
  assert.ok(gears.size >= 5);
  assert.ok(p.gear >= 5);
  assert.ok(p.score > 100);
  assert.ok(Math.abs(p.timeLeft - (60 - 15)) < 0.05);
  assert.ok(p.distanceM > 500);
});

test('crash: damage grows with speed, speed drops to 38 %, brief invulnerability', () => {
  const car = CARS[0]!;
  const slow = newPlayer(car);
  slow.speed = V_BASE * 0.2;
  crashPlayer(slow);
  const fast = newPlayer(car);
  fast.speed = V_BASE * 0.9;
  const pct = crashPlayer(fast);
  assert.ok(100 - fast.health > 100 - slow.health);
  assert.ok(Math.abs(pct - 0.9) < 1e-9);
  assert.ok(Math.abs(fast.speed - V_BASE * 0.9 * 0.38) < 1e-9);
  assert.equal(fast.invuln, 1.3);
});
