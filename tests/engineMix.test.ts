import test from 'node:test';
import assert from 'node:assert/strict';
import { distanceGain, dopplerRate, engineMix } from '../src/audio/engineMix.ts';
import { ANCHOR_RPM } from '../src/audio/profiles.ts';

const eff = ANCHOR_RPM.map((r) => r * 0.99); // loops are slightly off their target RPM

test('engineMix: exactly two neighbouring anchors play, pitched to the requested RPM', () => {
  for (const rpm of [900, 1500, 3200, 5200, 7000, 8200]) {
    const m = engineMix(rpm, 1, eff);
    const act = m.map((a, i) => (a.active ? i : -1)).filter((i) => i >= 0);
    assert.equal(act.length, 2, `rpm ${rpm}`);
    assert.equal(act[1]! - act[0]!, 1);
    for (const i of act) assert.ok(Math.abs(m[i]!.rate * eff[i]! - rpm) < 1e-6, 'rate * loop rpm = requested rpm');
    for (const i of act) if (m[i]!.on > 0.2) assert.ok(m[i]!.rate > 0.8 && m[i]!.rate < 1.25, `rate ${m[i]!.rate} stays near 1 while the anchor is audible`);
  }
});

test('equal-power crossfade: total power is constant while the RPM sweeps (no loudness dips between anchors)', () => {
  for (let rpm = 900; rpm <= 8200; rpm += 37) {
    const m = engineMix(rpm, 1, eff);
    const power = m.reduce((s, a) => s + a.on * a.on, 0);
    assert.ok(Math.abs(power - 1) < 1e-9, `rpm ${rpm}: power ${power}`);
  }
});

test('the RPM sweep is continuous: gains and rates change smoothly (no jumps)', () => {
  let prev = engineMix(900, 0.6, eff);
  for (let rpm = 901; rpm <= 8200; rpm += 1) {
    const cur = engineMix(rpm, 0.6, eff);
    for (let i = 0; i < cur.length; i++) {
      assert.ok(Math.abs(cur[i]!.on - prev[i]!.on) < 0.02, `gain jump at ${rpm} anchor ${i}`);
      if (cur[i]!.active && prev[i]!.active) assert.ok(Math.abs(cur[i]!.rate - prev[i]!.rate) < 0.01, `rate jump at ${rpm}`);
    }
    prev = cur;
  }
});

test('throttle blends the on / off layers (coherent: on + off stays near 1) and never mutes the engine', () => {
  const idle = engineMix(3000, 0, eff).find((a) => a.active)!;
  const full = engineMix(3000, 1, eff).find((a) => a.active)!;
  assert.ok(idle.off > idle.on * 5);
  assert.ok(full.on > full.off * 5);
  for (let t = 0; t <= 1; t += 0.1) {
    const a = engineMix(3000, t, eff).filter((x) => x.active);
    const level = a.reduce((s, x) => s + x.on + x.off, 0);
    assert.ok(level > 0.9 && level < 1.6, `throttle ${t}: ${level}`);
  }
});

test('RPM outside the loop range is clamped to the end anchors (and the rate carries the rest)', () => {
  const low = engineMix(500, 1, eff);
  assert.ok(low[0]!.active && low[0]!.rate < 1 && Math.abs(low[0]!.on - 1) < 1e-9);
  const high = engineMix(9500, 1, eff);
  assert.ok(high[8]!.active && high[8]!.rate > 1);
  assert.equal(engineMix(3000, 1, []).length, 0);
  assert.equal(engineMix(3000, 1, [3000]).length, 1);
});

test('doppler: approaching raises pitch, receding lowers it, bounded; distance gain falls to zero', () => {
  assert.equal(dopplerRate(0), 1);
  assert.ok(dopplerRate(30) > 1 && dopplerRate(-30) < 1);
  assert.ok(dopplerRate(1000) <= 1.15 && dopplerRate(-1000) >= 0.88);
  assert.ok(Math.abs(dopplerRate(30) - 343 / 313) < 1e-9);
  assert.equal(distanceGain(0, 100), 1);
  assert.equal(distanceGain(100, 100), 0);
  assert.equal(distanceGain(250, 100), 0);
  assert.ok(distanceGain(50, 100) < distanceGain(20, 100));
  assert.equal(distanceGain(-30, 100), distanceGain(30, 100));
});
