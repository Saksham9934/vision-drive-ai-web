import test from 'node:test';
import assert from 'node:assert/strict';
import { KeyboardInput, TouchInput, approach, mergeControls, wheelAngle } from '../src/input/controls.ts';

test('approach never overshoots', () => {
  assert.equal(approach(0, 1, 0.3), 0.3);
  assert.equal(approach(0.9, 1, 0.3), 1);
  assert.equal(approach(0, -1, 5), -1);
});

test('keyboard: steering builds up smoothly, returns to centre, opposite keys cancel', () => {
  const k = new KeyboardInput();
  k.press('ArrowRight');
  const s1 = k.update(1 / 60).steer;
  assert.ok(s1 > 0 && s1 < 0.2);
  for (let i = 0; i < 60; i++) k.update(1 / 60);
  assert.equal(k.state.steer, 1);
  k.release('ArrowRight');
  for (let i = 0; i < 60; i++) k.update(1 / 60);
  assert.equal(k.state.steer, 0);
  k.press('KeyA');
  k.press('KeyD');
  for (let i = 0; i < 60; i++) k.update(1 / 60);
  assert.equal(k.state.steer, 0);
});

test('keyboard: WASD / arrows, nitro on shift or space, sensitivity scales the steering', () => {
  const k = new KeyboardInput();
  k.press('KeyW');
  k.press('ShiftLeft');
  for (let i = 0; i < 120; i++) k.update(1 / 60);
  assert.equal(k.state.throttle, 1);
  assert.equal(k.state.nitro, true);
  k.release('KeyW');
  k.press('ArrowDown');
  for (let i = 0; i < 120; i++) k.update(1 / 60);
  assert.equal(k.state.throttle, 0);
  assert.equal(k.state.brake, 1);
  const low = new KeyboardInput();
  low.sensitivity = 0.5;
  low.press('KeyD');
  for (let i = 0; i < 120; i++) low.update(1 / 60);
  assert.equal(low.state.steer, 0.5);
});

test('keyboard attach: pause key, preventDefault on game keys, blur clears held keys', () => {
  const k = new KeyboardInput();
  const handlers = new Map<string, (e: Event) => void>();
  const target = {
    addEventListener: (n: string, f: (e: Event) => void) => void handlers.set(n, f),
    removeEventListener: (n: string) => void handlers.delete(n),
  };
  let paused = 0;
  const off = k.attach(target, () => paused++);
  let prevented = 0;
  handlers.get('keydown')!({ code: 'ArrowUp', preventDefault: () => prevented++ } as unknown as Event);
  handlers.get('keydown')!({ code: 'Escape', repeat: false } as unknown as Event);
  handlers.get('keydown')!({ code: 'Escape', repeat: true } as unknown as Event);
  assert.equal(prevented, 1);
  assert.equal(paused, 1);
  assert.ok(k.down.has('ArrowUp'));
  handlers.get('blur')!({} as Event);
  assert.equal(k.down.size, 0);
  off();
  assert.equal(handlers.size, 0);
});

test('wheel angle: up = 0, right = +90, left = -90', () => {
  assert.equal(Math.round(wheelAngle(100, 100, 100, 50)), 0);
  assert.equal(Math.round(wheelAngle(100, 100, 150, 100)), 90);
  assert.equal(Math.round(wheelAngle(100, 100, 50, 100)), -90);
});

test('touch wheel steers while dragged and recentres on release; pedals ramp', () => {
  const t = new TouchInput();
  t.setWheelFromPointer(100, 100, 150, 100);
  for (let i = 0; i < 30; i++) t.update(1 / 60);
  assert.ok(t.state.steer > 0.85 && t.state.steer <= 1);
  t.releaseWheel();
  for (let i = 0; i < 60; i++) t.update(1 / 60);
  assert.equal(t.state.steer, 0);
  t.gas = true;
  t.nitroOn = true;
  for (let i = 0; i < 60; i++) t.update(1 / 60);
  assert.equal(t.state.throttle, 1);
  assert.equal(t.state.nitro, true);
});

test('mergeControls combines sources sensibly', () => {
  const m = mergeControls({ steer: 0.8, throttle: 0.2, brake: 0, nitro: false }, { steer: 0.7, throttle: 1, brake: 0.5, nitro: true });
  assert.deepEqual(m, { steer: 1, throttle: 1, brake: 0.5, nitro: true });
});

import { combineInputs } from '../src/input/controls.ts';

test('combineInputs: no AI = manual controls; keys override the camera per axis; nitro from either', () => {
  const manual = { steer: 0.5, throttle: 1, brake: 0, nitro: false };
  const ai = { steer: -0.7, throttle: 0.4, brake: 0.2, nitro: true };
  assert.deepEqual(combineInputs(null, manual, { steer: true, gas: true, brake: false }), manual);
  const none = combineInputs(ai, manual, { steer: false, gas: false, brake: false });
  assert.deepEqual(none, ai);
  const steerKey = combineInputs(ai, manual, { steer: true, gas: false, brake: false });
  assert.equal(steerKey.steer, 0.5);
  assert.equal(steerKey.throttle, 0.4);
  const gasKey = combineInputs(ai, manual, { steer: false, gas: true, brake: false });
  assert.equal(gasKey.throttle, 1);
  assert.equal(gasKey.brake, 0, 'gas key cancels the camera brake');
  const brakeKey = combineInputs(ai, { ...manual, brake: 1, throttle: 0 }, { steer: false, gas: false, brake: true });
  assert.equal(brakeKey.brake, 1);
  assert.equal(brakeKey.throttle, 0.4);
  assert.equal(combineInputs({ ...ai, nitro: false }, { ...manual, nitro: true }, { steer: false, gas: false, brake: false }).nitro, true);
});

test('keyboard hotkeys: C calibrates (once), helpers report held keys', () => {
  const k = new KeyboardInput();
  const handlers = new Map<string, (e: Event) => void>();
  const target = { addEventListener: (n: string, f: (e: Event) => void) => void handlers.set(n, f), removeEventListener: () => {} };
  let cal = 0;
  k.attach(target, () => {}, () => cal++);
  handlers.get('keydown')!({ code: 'KeyC', repeat: false } as unknown as Event);
  handlers.get('keydown')!({ code: 'KeyC', repeat: true } as unknown as Event);
  assert.equal(cal, 1);
  k.press('KeyA');
  k.press('KeyW');
  assert.equal(k.steerKeys, true);
  assert.equal(k.gasKey, true);
  assert.equal(k.brakeKey, false);
});
