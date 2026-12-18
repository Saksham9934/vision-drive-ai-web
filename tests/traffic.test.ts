import test from 'node:test';
import assert from 'node:assert/strict';
import { TrafficManager } from '../src/game/traffic.ts';
import type { TrafficCar } from '../src/game/traffic.ts';
import { newPlayer } from '../src/game/player.ts';
import { Rng } from '../src/game/rng.ts';
import { CARS, KINDS, LANES, LANE_X, V_BASE } from '../src/config/constants.ts';

const mk = (seed = 5) => new TrafficManager(new Rng(seed));

test('reset spawns 16 cars at level 1, ahead of the player, in valid lanes, respecting spacing', () => {
  const t = mk();
  t.reset(1000, 1);
  assert.equal(t.cars.length, 16);
  for (const c of t.cars) {
    assert.ok(c.z > 1000 + 38 && c.z < 1000 + 501);
    assert.ok(c.lane >= 0 && c.lane < LANES);
    assert.equal(c.x, LANE_X[c.lane]);
    const [lo, hi] = KINDS[c.kind].speed;
    assert.ok(c.baseSpeed >= lo * V_BASE - 1e-9 && c.baseSpeed <= hi * V_BASE + 1e-9);
  }
  for (const a of t.cars) {
    for (const b of t.cars) {
      if (a !== b && a.lane === b.lane) assert.ok(Math.abs(a.z - b.z) >= 13.9, 'same-lane spacing');
    }
  }
});

test('population is topped up and cars behind the player are recycled ahead', () => {
  const t = mk();
  const p = newPlayer(CARS[0]!);
  t.reset(p.z, 1);
  for (let i = 0; i < 60 * 30; i++) {
    p.z += 60 / 60; // 60 m/s
    p.distanceM += 1;
    t.update(1 / 60, p);
  }
  assert.ok(t.cars.length >= 14);
  for (const c of t.cars) assert.ok(c.z - p.z > -112 && c.z - p.z < 612);
});

test('traffic level rises with distance and enlarges the target population', () => {
  const t = mk();
  const p = newPlayer(CARS[0]!);
  p.distanceM = 6500;
  t.update(1 / 60, p);
  assert.equal(t.level, 4);
  assert.equal(t.targetCount(), 22);
  p.distanceM = 99999;
  t.update(1 / 60, p);
  assert.equal(t.level, 10);
  assert.equal(t.targetCount(), 30);
});

test('a car slows down behind a slower car in its lane', () => {
  const t = mk();
  const p = newPlayer(CARS[0]!);
  p.z = 0;
  const proto = { w: 0.3, len: 4.6, lane: 1, targetLane: 1, x: LANE_X[1]!, colorIdx: 0, timer: 99, signal: 0, blink: 0, prevRel: null, passed: false, minDx: 9, hit: 0, braking: false };
  const slow: TrafficCar = { ...proto, id: 1, kind: 'truck', z: 120, baseSpeed: 12, speed: 12 };
  const fast: TrafficCar = { ...proto, id: 2, kind: 'sport', z: 100, baseSpeed: 45, speed: 45 };
  t.cars = [slow, fast];
  let minSpeed = 99;
  let sawLaneChange = false;
  for (let i = 0; i < 60 * 3; i++) {
    t.update(1 / 60, p);
    minSpeed = Math.min(minSpeed, fast.speed);
    if (fast.signal > 0) sawLaneChange = true;
  }
  // it brakes behind the truck (and then, like the desktop AI, signals and pulls out to overtake)
  assert.ok(minSpeed < 25, `follower min speed ${minSpeed}`);
  assert.ok(sawLaneChange, 'follower should look for a gap to overtake');
});

test('overtake is awarded when a car is passed cleanly; no award when we hit it', () => {
  const t = mk();
  const p = newPlayer(CARS[0]!);
  p.z = 0;
  p.x = LANE_X[3]!;
  const base = { w: 0.3, len: 4.6, lane: 0, targetLane: 0, x: LANE_X[0]!, colorIdx: 0, timer: 99, signal: 0, blink: 0, prevRel: null, passed: false, minDx: 9, hit: 0, braking: false, kind: 'sedan' as const };
  const clean: TrafficCar = { ...base, id: 1, z: 30, baseSpeed: 20, speed: 20 };
  const crash: TrafficCar = { ...base, id: 2, lane: 3, targetLane: 3, x: LANE_X[3]!, z: 30, baseSpeed: 20, speed: 20 };
  t.cars = [clean, crash];
  const kinds: string[] = [];
  for (let i = 0; i < 60 * 2; i++) {
    p.z += 40 / 60;
    for (const e of t.update(1 / 60, p)) kinds.push(`${e.type}:${e.car.id}`);
  }
  assert.ok(kinds.includes('overtake:1'));
  assert.ok(!kinds.includes('overtake:2'), 'same-lane car is not a clean pass');
});

test('near miss needs speed over 140 km/h and a lateral gap under 0.5', () => {
  const run = (speed: number) => {
    const t = mk();
    const p = newPlayer(CARS[0]!);
    p.x = 0.2; // 0.45 from the car: a near miss, not a collision
    p.speed = speed;
    const c: TrafficCar = { id: 1, kind: 'sedan', w: 0.3, len: 4.6, lane: 1, targetLane: 1, x: LANE_X[1]!, z: 20, baseSpeed: 15, speed: 15,
      colorIdx: 0, timer: 99, signal: 0, blink: 0, prevRel: null, passed: false, minDx: 9, hit: 0, braking: false };
    t.cars = [c];
    const got: string[] = [];
    for (let i = 0; i < 60 * 2; i++) {
      p.z += speed / 60;
      for (const e of t.update(1 / 60, p)) got.push(e.type);
    }
    return got;
  };
  assert.ok(run(50).includes('nearmiss')); // 180 km/h
  assert.ok(!run(30).includes('nearmiss')); // 108 km/h
  assert.ok(run(30).includes('overtake'));
});

test('lane changes only ever target adjacent free lanes and finish in a lane centre', () => {
  const t = mk(9);
  const p = newPlayer(CARS[0]!);
  t.reset(0, 3);
  let changes = 0;
  const lanes = new Map<number, number>();
  for (let i = 0; i < 60 * 60; i++) {
    p.z += 30 / 60;
    t.update(1 / 60, p);
    for (const c of t.cars) {
      assert.ok(c.lane >= 0 && c.lane < LANES);
      assert.ok(Math.abs(c.targetLane - c.lane) <= 1);
      assert.ok(c.x > -1.05 && c.x < 1.05);
      const prev = lanes.get(c.id);
      if (prev !== undefined && prev !== c.lane) changes++;
      lanes.set(c.id, c.lane);
    }
  }
  assert.ok(changes > 3, `only ${changes} lane changes in a minute`);
});

test('same seed => identical traffic; nearestEmergency finds police / ambulances', () => {
  const a = mk(21);
  const b = mk(21);
  a.reset(0, 1);
  b.reset(0, 1);
  assert.deepEqual(a.cars.map((c) => [c.kind, c.lane, c.z.toFixed(3)]), b.cars.map((c) => [c.kind, c.lane, c.z.toFixed(3)]));
  const p = newPlayer(CARS[0]!);
  a.cars = a.cars.filter((c) => c.kind !== 'police' && c.kind !== 'ambulance');
  assert.equal(a.nearestEmergency(p), null);
  const first = a.cars[0]!;
  first.kind = 'police';
  first.z = 80;
  assert.equal(a.nearestEmergency(p), 80);
});

test('nearestEmergencyInfo reports signed distance and lateral offset of the closest siren', () => {
  const t = mk(21);
  t.reset(100, 1);
  const p = newPlayer(CARS[0]!);
  p.z = 100;
  p.x = 0;
  t.cars = t.cars.filter((c) => c.kind !== 'police' && c.kind !== 'ambulance');
  assert.equal(t.nearestEmergencyInfo(p), null);
  const [a, b] = t.cars as [TrafficCar, TrafficCar];
  a.kind = 'police'; a.z = 160; a.x = 0.5;
  b.kind = 'ambulance'; b.z = 70; b.x = -0.25;
  const i = t.nearestEmergencyInfo(p)!;
  assert.equal(i.dz, -30);
  assert.equal(i.dx, -0.25);
  assert.equal(i.id, b.id);
});
