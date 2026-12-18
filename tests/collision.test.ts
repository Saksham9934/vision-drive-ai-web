import test from 'node:test';
import assert from 'node:assert/strict';
import { carOverlap, staticHit } from '../src/game/collision.ts';
import { newPlayer } from '../src/game/player.ts';
import type { TrafficCar } from '../src/game/traffic.ts';
import { Road } from '../src/game/road.ts';
import { CARS } from '../src/config/constants.ts';

const car = (over: Partial<TrafficCar> = {}): TrafficCar => ({ id: 1, kind: 'sedan', w: 0.3, len: 4.6, lane: 1, targetLane: 1, x: 0, z: 100,
  baseSpeed: 20, speed: 20, colorIdx: 0, timer: 9, signal: 0, blink: 0, prevRel: null, passed: false, minDx: 9, hit: 0, braking: false, ...over });

test('no overlap when apart in depth or sideways', () => {
  const p = newPlayer(CARS[0]!);
  p.z = 100;
  assert.equal(carOverlap({ ...p, z: 120 }, car()), null);
  assert.equal(carOverlap({ ...p, x: 0.5 }, car()), null);
});

test('rear-end overlap resolves along z behind the car; side swipe resolves along x', () => {
  const p = newPlayer(CARS[0]!);
  const rear = carOverlap({ ...p, z: 96.5, x: 0.02 }, car());
  assert.ok(rear && rear.axis === 'z' && rear.push < 0);
  const side = carOverlap({ ...p, z: 100, x: 0.2 }, car());
  assert.ok(side && side.axis === 'x' && side.push > 0);
  const left = carOverlap({ ...p, z: 100, x: -0.2 }, car());
  assert.ok(left && left.axis === 'x' && left.push < 0);
});

test('applying the push removes the overlap (no repeated hits)', () => {
  for (const [z, x] of [[96.5, 0.02], [100, 0.2], [103, -0.1], [101, 0.0]] as const) {
    const p = { ...newPlayer(CARS[0]!), z, x };
    const ov = carOverlap(p, car());
    assert.ok(ov);
    if (ov.axis === 'x') p.x += ov.push;
    else p.z += ov.push;
    assert.equal(carOverlap(p, car()), null, `still overlapping for ${z},${x}`);
  }
});

test('a truck is longer and wider than a sedan', () => {
  const p = { ...newPlayer(CARS[0]!), z: 100 - 7, x: 0 };
  assert.equal(carOverlap(p, car()), null);
  assert.ok(carOverlap(p, car({ kind: 'truck', len: 11, w: 0.42 })));
});

test('roadside poles only hurt off the tarmac', () => {
  const road = new Road(11);
  const p = newPlayer(CARS[0]!);
  const seg = road.decor.findIndex((d) => d.some((o) => o.kind === 'light' && o.off > 0));
  p.z = seg * 4 + 1;
  p.x = 0.5;
  assert.equal(staticHit(p, road), null);
  p.x = 1.18;
  assert.equal(staticHit(p, road), 1.18);
  p.x = 1.6;
  assert.equal(staticHit(p, road), null);
});
