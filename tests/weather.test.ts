import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, WeatherSystem } from '../src/game/weather.ts';
import { Rng } from '../src/game/rng.ts';

test('fixed mode starts in that preset; grip ordering matches the desktop game', () => {
  const w = new WeatherSystem(new Rng(1), 'STORM');
  assert.equal(w.name, 'STORM');
  assert.equal(w.env.grip, 0.7);
  assert.ok(PRESETS.STORM.grip < PRESETS.RAIN.grip && PRESETS.RAIN.grip < PRESETS.FOG.grip && PRESETS.FOG.grip < PRESETS.SUNNY.grip);
});

test('switching mode blends smoothly over five seconds', () => {
  const w = new WeatherSystem(new Rng(1), 'SUNNY');
  w.setMode('RAIN');
  w.update(2.5);
  assert.ok(w.env.grip < 1 && w.env.grip > PRESETS.RAIN.grip);
  assert.ok(w.env.rain > 0 && w.env.rain < PRESETS.RAIN.rain);
  w.update(3);
  assert.ok(Math.abs(w.env.grip - PRESETS.RAIN.grip) < 1e-9);
  assert.deepEqual(w.env.fog, PRESETS.RAIN.fog);
});

test('AUTO changes weather after 55 s; thunderstorm produces lightning and delayed thunder', () => {
  const a = new WeatherSystem(new Rng(2), 'AUTO');
  const first = a.name;
  for (let i = 0; i < 60 * 56; i++) a.update(1 / 60);
  assert.notEqual(a.name, first);
  const s = new WeatherSystem(new Rng(3), 'STORM');
  let claps = 0;
  let flashes = 0;
  for (let i = 0; i < 60 * 60; i++) {
    claps += s.update(1 / 60);
    if (s.env.flash > 0.3) flashes++;
  }
  assert.ok(claps >= 4, `claps ${claps}`);
  assert.ok(flashes > 10);
  const dry = new WeatherSystem(new Rng(3), 'SUNNY');
  let none = 0;
  for (let i = 0; i < 60 * 60; i++) none += dry.update(1 / 60);
  assert.equal(none, 0);
});
