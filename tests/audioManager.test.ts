import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioManager } from '../src/audio/AudioManager.ts';
import type { AudioFrame } from '../src/audio/AudioManager.ts';
import { ANCHORS, PROFILES } from '../src/audio/profiles.ts';
import { FakeContext, FakeSynth } from './audioFakes.ts';
import type { FakeGain, FakeParam, FakeSource } from './audioFakes.ts';

const FRAME: AudioFrame = {
  dt: 1 / 60, active: true, carIndex: 0, rpm: 3000, throttle: 1, speedPct: 0.5, brake: 0, skid: 0, rain: 0, wet: 0, nitro: false, offroad: false,
  steerPan: 0, siren: null, traffic: [],
};

async function setup(car = 0, rand = () => 0.5) {
  const ctx = new FakeContext();
  const synth = new FakeSynth();
  let created = 0;
  const m = new AudioManager({ createContext: () => { created++; return ctx as unknown as AudioContext; }, synth, random: rand });
  m.unlock();
  await m.loadCar(car);
  await m.whenReady();
  return { m, ctx, synth, created: () => created };
}
const run = (m: AudioManager, n: number, f: Partial<AudioFrame> = {}) => { for (let i = 0; i < n; i++) m.update({ ...FRAME, ...f }); };
const val = (p: unknown) => (p as FakeParam).value;
const g = (l: { gain: unknown }) => val((l.gain as FakeGain).gain);
const played = (ctx: FakeContext, m: AudioManager, name: Parameters<AudioManager['playBuffer']>[0]) => ctx.sources.filter((s) => s.started && s.buffer === (m.buffers.get(name) as unknown));

test('nothing happens before the first user gesture; unlock creates ONE context and starts building sounds', async () => {
  const ctx = new FakeContext();
  const synth = new FakeSynth();
  let created = 0;
  const m = new AudioManager({ createContext: () => { created++; return ctx as unknown as AudioContext; }, synth });
  assert.equal(m.status, 'off');
  assert.doesNotThrow(() => m.update(FRAME));
  assert.doesNotThrow(() => m.playUi('click'));
  assert.equal(created, 0);
  m.unlock();
  m.unlock();
  assert.equal(created, 1);
  assert.equal(m.status, 'loading');
  await m.whenReady();
  assert.deepEqual(synth.requests.slice(0, 5), ['sfx:click', 'sfx:back', 'sfx:alert', 'sfx:chime', 'sfx:move'], 'UI sounds first');
  await m.loadCar(0);
  assert.equal(m.status, 'ready');
  assert.equal(synth.requests.filter((r) => r.startsWith('engine:0')).length, ANCHORS * 2);
  assert.ok(synth.requests.includes('start:0'));
});

test('a suspended context (autoplay policy) is resumed on unlock', () => {
  const ctx = new FakeContext();
  ctx.state = 'suspended';
  const m = new AudioManager({ createContext: () => ctx as unknown as AudioContext, synth: new FakeSynth() });
  m.unlock();
  assert.equal(ctx.resumed, 1);
});

test('UI sounds and one-shots play through their buffers', async () => {
  const { m, ctx } = await setup();
  m.playUi('click');
  assert.equal(played(ctx, m, 'click').length, 1);
  m.onEvent({ type: 'checkpoint', bonusTime: 25 });
  assert.equal(played(ctx, m, 'chime').length, 1);
  m.onEvent({ type: 'nearmiss', bonus: 50 });
  assert.equal(played(ctx, m, 'near').length, 1);
  m.onEvent({ type: 'pothole' });
  assert.equal(played(ctx, m, 'thud').length, 1);
  const before = ctx.sources.length;
  m.onEvent({ type: 'weather', name: 'RAIN' });
  assert.equal(ctx.sources.length, before, 'events without a sound do nothing');
});

test('collisions play a crash scaled by speed; roadside hits play crash + creak', async () => {
  const { m, ctx } = await setup();
  m.onEvent({ type: 'collision', car: {} as never, speedPct: 1, emergency: false });
  const crash = ctx.sources.filter((s) => s.started && [...m.buffers].some(([n, b]) => n.startsWith('crash') && b === (s.buffer as unknown)));
  assert.equal(crash.length, 1);
  m.onEvent({ type: 'roadside', speedPct: 0.5 });
  assert.equal(played(ctx, m, 'creak').length, 1);
});

test('thunder volume falls with the strike distance; picks one of the thunder buffers', async () => {
  const { m, ctx } = await setup();
  const gains = (before: number) => ctx.gains.slice(before).map((x) => x.gain.value);
  let n = ctx.gains.length;
  m.onEvent({ type: 'thunder' }, { strikeDistance: 250 });
  const near = gains(n).find((v) => v > 0)!;
  n = ctx.gains.length;
  m.onEvent({ type: 'thunder' }, { strikeDistance: 1200 });
  const far = gains(n).find((v) => v > 0)!;
  assert.ok(near > far && far >= 0.35, `${near} vs ${far}`);
  assert.equal(ctx.sources.filter((s) => s.started && [...m.buffers].some(([k, b]) => k.startsWith('thunder') && b === (s.buffer as unknown))).length, 2);
});

test('engine: 9 on + 9 off loops start looping; two neighbours audible, pitched by playbackRate to the requested RPM', async () => {
  const { m } = await setup();
  run(m, 40);
  assert.equal(m.onLoops.length, ANCHORS);
  assert.equal(m.offLoops.length, ANCHORS);
  assert.ok(m.onLoops.every((l) => (l.src as unknown as FakeSource).loop && (l.src as unknown as FakeSource).started));
  const audible = m.onLoops.map((l, i) => ({ i, gain: g(l), rate: val(l.src.playbackRate) })).filter((x) => x.gain > 0.01);
  assert.equal(audible.length, 2);
  for (const a of audible) assert.ok(Math.abs(a.rate * m.eff[a.i]! - 3000) < 1, `rate ${a.rate}`);
  // full throttle: on-layers are loud, off-layers nearly silent
  const offLevel = m.offLoops.reduce((s, l) => s + g(l), 0);
  const onLevel = m.onLoops.reduce((s, l) => s + g(l), 0);
  assert.ok(onLevel > offLevel * 5);
});

test('lifting off swaps to the off-throttle layers; revving up raises every playbackRate', async () => {
  const { m } = await setup();
  run(m, 60, { throttle: 0 });
  assert.ok(m.offLoops.reduce((s, l) => s + g(l), 0) > m.onLoops.reduce((s, l) => s + g(l), 0) * 5);
  const rate = (rpm: number) => { run(m, 3, { rpm, throttle: 1 }); return m.onLoops.map((l, i) => val(l.src.playbackRate) * m.eff[i]!).filter((_, i) => g(m.onLoops[i]!) > 0.01); };
  for (const r of rate(2000)) assert.ok(Math.abs(r - 2000) < 1);
  for (const r of rate(6500)) assert.ok(Math.abs(r - 6500) < 1);
});

test('inactive (menu / pause / game over): all loops fade to silence', async () => {
  const { m } = await setup();
  run(m, 30, { rain: 1, speedPct: 1 });
  assert.ok(m.onLoops.some((l) => g(l) > 0.1));
  run(m, 5, { active: false });
  for (const l of [...m.onLoops, ...m.offLoops, ...Object.values(m.ambience)]) if (l) assert.equal(g(l), 0);
});

test('gear shifts cut the engine for 0.12 s, play a clunk (and sometimes a pop under load)', async () => {
  const { m, ctx } = await setup(0, () => 0.1);
  run(m, 40);
  const level = () => m.onLoops.reduce((s, l) => s + g(l) ** 2, 0);
  const before = level();
  m.onEvent({ type: 'shift', up: true, gear: 3 });
  run(m, 1);
  assert.ok(level() < before * 0.2, 'cut');
  assert.equal(played(ctx, m, 'clunkUp').length, 1);
  assert.ok(ctx.sources.some((s) => s.started && [...m.buffers].some(([k, b]) => k.startsWith('pop') && b === (s.buffer as unknown))), 'upshift pop under load');
  run(m, 15);
  assert.ok(level() > before * 0.9, 'recovered');
  m.onEvent({ type: 'shift', up: false, gear: 2 });
  assert.equal(played(ctx, m, 'clunkDown').length, 1);
});

test('engine start: the start-up sound plays once and the loops fade in after the catch', async () => {
  const { m, ctx } = await setup();
  m.startEngine(0);
  await m.whenReady();
  await new Promise((r) => setTimeout(r, 0));
  const startBuf = (m as unknown as { cars: Map<number, { start: unknown }> }).cars.get(0)!.start;
  assert.equal(ctx.sources.filter((s) => s.started && s.buffer === startBuf).length, 1);
  run(m, 30);
  assert.equal(m.onLoops.reduce((s, l) => s + g(l), 0), 0, 'still silent right after the start (starter running)');
  run(m, 90);
  assert.ok(m.onLoops.reduce((s, l) => s + g(l), 0) > 0.3, 'loops fade in');
});

test('turbo exists only on the hybrid: whistle follows boost, blow-off on lift-off', async () => {
  const v8 = await setup(0);
  run(v8.m, 120);
  assert.equal(v8.m.turbo, null);
  const hy = await setup(2);
  run(hy.m, 5, { carIndex: 2 });
  assert.ok(hy.m.turbo, 'hybrid has a turbo');
  run(hy.m, 150, { carIndex: 2, rpm: 6000, throttle: 1 });
  const hi = val(hy.m.turbo!.osc.frequency);
  assert.ok(hi > 4500 && g(hy.m.turbo!) !== undefined);
  assert.ok(val(hy.m.turbo!.gain.gain) > 0.02);
  const n = hy.ctx.sources.length;
  run(hy.m, 1, { carIndex: 2, rpm: 6000, throttle: 0 });
  assert.ok(hy.ctx.sources.length > n && played(hy.ctx, hy.m, 'blowoff').length === 1, 'blow-off');
  run(hy.m, 200, { carIndex: 2, rpm: 2000, throttle: 0 });
  assert.ok(val(hy.m.turbo!.osc.frequency) < hi, 'spools down');
});

test('exhaust pops on lift-off at high revs and speed (rate depends on the profile)', async () => {
  const { m, ctx } = await setup(2, () => 0);
  run(m, 20, { carIndex: 2 });
  const n = ctx.sources.filter((s) => s.started && [...m.buffers].some(([k, b]) => k.startsWith('pop') && b === (s.buffer as unknown))).length;
  run(m, 2, { carIndex: 2, throttle: 0, rpm: 7000, speedPct: 0.8 });
  const after = ctx.sources.filter((s) => s.started && [...m.buffers].some(([k, b]) => k.startsWith('pop') && b === (s.buffer as unknown))).length;
  assert.ok(after > n, 'pop played');
  const quiet = await setup(0, () => 0);
  run(quiet.m, 20);
  const b0 = quiet.ctx.sources.length;
  run(quiet.m, 2, { throttle: 0, rpm: 2000, speedPct: 0.8 });
  assert.equal(quiet.ctx.sources.length, b0, 'no pops at low revs');
  assert.ok(PROFILES[2]!.pops > PROFILES[0]!.pops);
});

test('wind, road, gravel, rain, screech and nitro follow the driving state', async () => {
  const { m, ctx } = await setup();
  run(m, 80, { speedPct: 1, rain: 0, wet: 0 });
  const A = m.ambience;
  assert.ok(g(A.wind!) > 0.4 && g(A.road!) > 0.3 && g(A.gravel!) === 0 && g(A.rain!) === 0);
  const wind1 = val(m.windFilter!.frequency);
  run(m, 80, { speedPct: 0.2 });
  assert.ok(g(A.wind!) < 0.05 && val(m.windFilter!.frequency) < wind1);
  run(m, 80, { speedPct: 0.8, rain: 1, wet: 1 });
  assert.ok(g(A.rain!) > 0.5 && g(A.road!) > 0.3 * 1.3);
  run(m, 80, { speedPct: 0.8, offroad: true });
  assert.ok(g(A.gravel!) > 0.3 && g(A.road!) === 0);
  run(m, 80, { speedPct: 0.8, skid: 1, steerPan: 1 });
  assert.ok(g(A.screech!) > 0.3);
  assert.ok(val(m.screechPan!.pan) > 0.3);
  const n = played(ctx, m, 'nitroStart').length;
  run(m, 3, { nitro: true });
  assert.equal(played(ctx, m, 'nitroStart').length, n + 1, 'whoosh only on the rising edge');
  assert.ok(g(A.nitro!) > 0.3);
  run(m, 30, { nitro: false });
  assert.ok(g(A.nitro!) === 0);
});

test('siren: louder when close, panned to its side, Doppler up while approaching and down while receding, silent when absent', async () => {
  const { m } = await setup();
  const S = () => m.siren!;
  run(m, 5, { siren: null });
  assert.equal(g(S().loop), 0);
  run(m, 5, { siren: { dz: 150, dx: -0.5 } });
  const far = g(S().loop);
  run(m, 5, { siren: { dz: 20, dx: -0.5 } });
  const near = g(S().loop);
  assert.ok(near > far * 3 && far > 0);
  assert.ok(val(S().pan.pan) < -0.3, 'police on the left');
  // approach at 40 m/s for 1 s
  let dz = 120;
  for (let i = 0; i < 60; i++) { dz -= 40 / 60; m.update({ ...FRAME, siren: { dz, dx: 0.3 } }); }
  const up = val(S().loop.src.playbackRate);
  assert.ok(up > 1.05, `approaching ${up}`);
  assert.ok(val(S().pan.pan) > 0.2);
  for (let i = 0; i < 90; i++) { dz -= -40 / 60; m.update({ ...FRAME, siren: { dz, dx: 0.3 } }); }
  assert.ok(val(S().loop.src.playbackRate) < 0.97, 'receding');
  run(m, 5, { siren: null });
  assert.equal(g(S().loop), 0);
});

test('passing traffic: up to three nearest cars get a voice, with Doppler, panning and distance gain; slots are reused', async () => {
  const { m } = await setup();
  const cars = [
    { id: 1, dz: 20, dx: 0.6, speed: 20 },
    { id: 2, dz: -30, dx: -0.4, speed: 50 },
    { id: 3, dz: 100, dx: 0, speed: 30 },
    { id: 4, dz: 130, dx: 0.2, speed: 30 },
    { id: 5, dz: 400, dx: 0, speed: 30 },
  ];
  run(m, 10, { traffic: cars, speedPct: 0.9 });
  const slots = m.traffic.filter((t) => t.id >= 0);
  assert.deepEqual(slots.map((s) => s.id).sort(), [1, 2, 3], 'the three nearest');
  const s1 = m.traffic.find((t) => t.id === 1)!;
  const s3 = m.traffic.find((t) => t.id === 3)!;
  assert.ok(g(s1.loop) > g(s3.loop), 'nearer = louder');
  assert.ok(val(s1.pan.pan) > 0.3 && val(m.traffic.find((t) => t.id === 2)!.pan.pan) < -0.2);
  assert.ok(val(s1.loop.src.playbackRate) > 0, 'finite pitch');
  const closing = val(s1.loop.src.playbackRate);
  run(m, 10, { traffic: cars.map((c) => (c.id === 1 ? { ...c, dz: -20 } : c)), speedPct: 0.9 });
  assert.ok(val(m.traffic.find((t) => t.id === 1)!.loop.src.playbackRate) < closing, 'pitch drops once it is behind and pulling away');
  run(m, 10, { traffic: [], speedPct: 0.9 });
  assert.ok(m.traffic.every((t) => t.id === -1 && g(t.loop) === 0));
});

test('volumes: master, engine and effects levels drive the buses', async () => {
  const { m } = await setup();
  m.setVolumes({ master: 0.4, engine: 0.2, sfx: 0.9 });
  assert.equal(val(m.master.gain), 0.4);
  assert.equal(val(m.engineBus.gain), 0.2);
  assert.equal(val(m.sfxBus.gain), 0.9);
});

test('switching car rebuilds the loops; a car whose sounds are not built yet stays silent and is built on demand', async () => {
  const { m, synth } = await setup(0);
  run(m, 5);
  const first = m.onLoops.map((l) => l.src);
  run(m, 3, { carIndex: 1 });
  assert.ok(synth.requests.some((r) => r.startsWith('engine:1')), 'builds the V10 set on demand');
  assert.equal(m.activeCar, 0, 'still the old car until the new one is ready');
  await m.whenReady();
  run(m, 3, { carIndex: 1 });
  assert.equal(m.activeCar, 1);
  assert.ok(first.every((s) => (s as unknown as FakeSource).stopped), 'old loops stopped');
});

test('synthesis errors are reported (status error) and never throw into the game loop', async () => {
  const ctx = new FakeContext();
  const synth = new FakeSynth();
  synth.failOn = 'engine';
  const m = new AudioManager({ createContext: () => ctx as unknown as AudioContext, synth });
  m.unlock();
  await m.loadCar(0);
  assert.equal(m.status, 'error');
  assert.match(m.message, /failed/);
  assert.doesNotThrow(() => run(m, 10));
  assert.equal(m.onLoops.length, 0);
});

test('a failing context factory (no Web Audio) leaves the game silent but working', () => {
  const m = new AudioManager({ createContext: () => { throw new Error('no audio'); }, synth: new FakeSynth() });
  m.unlock();
  assert.equal(m.status, 'error');
  assert.doesNotThrow(() => { m.update(FRAME); m.onEvent({ type: 'pothole' }); m.playUi('click'); });
});

test('dispose stops everything and closes the context', async () => {
  const { m, ctx, synth } = await setup();
  run(m, 10);
  const loops = m.onLoops.map((l) => l.src);
  m.dispose();
  assert.ok(loops.every((s) => (s as unknown as FakeSource).stopped));
  assert.equal(ctx.closed, true);
  assert.equal(synth.disposed, true);
  assert.equal(m.status, 'off');
});
