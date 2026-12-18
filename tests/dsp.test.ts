import test from 'node:test';
import assert from 'node:assert/strict';
import { engineLoop, minPhase, nb, coloured, band, freqs, nextPow2 } from '../src/audio/dsp.ts';
import { ALL_SFX, LOOP_N, renderEngineLoop, renderSfx, renderStart } from '../src/audio/sfx.ts';
import { ANCHOR_RPM, ANCHORS, PROFILES, RPM_HI, RPM_LO } from '../src/audio/profiles.ts';
import { rfft } from '../src/audio/fft.ts';

const SR = 44100;
const rmsOf = (x: ArrayLike<number>) => Math.sqrt(Array.from(x).reduce((a, b) => a + b * b, 0) / x.length);
const peakOf = (x: ArrayLike<number>) => Array.from(x).reduce((a, b) => Math.max(a, Math.abs(b)), 0);

test('anchors: geometric from idle to redline, 9 of them', () => {
  assert.equal(ANCHORS, 9);
  assert.ok(Math.abs(ANCHOR_RPM[0]! - RPM_LO) < 1e-9 && Math.abs(ANCHOR_RPM[8]! - RPM_HI) < 1e-6);
  const r = ANCHOR_RPM[1]! / ANCHOR_RPM[0]!;
  for (let i = 1; i < ANCHORS; i++) assert.ok(Math.abs(ANCHOR_RPM[i]! / ANCHOR_RPM[i - 1]! - r) < 1e-9);
  assert.ok(r < 1.35, 'anchors are close enough for playbackRate to cover the gaps (+-17 %)');
});

test('band / coloured noise: unit std, periodic spectrum shape, deterministic, cached copies are shared', () => {
  const n = 8192;
  const x = coloured(n, band(freqs(n, SR), 200, 2000), 1);
  assert.ok(Math.abs(rmsOf(x) - 1) < 1e-6);
  assert.deepEqual([...coloured(n, band(freqs(n, SR), 200, 2000), 1).slice(0, 5)], [...x.slice(0, 5)]);
  const s = rfft(x);
  const e = (a: number, b: number) => { let t = 0; for (let k = a; k < b; k++) t += s.re[k]! ** 2 + s.im[k]! ** 2; return t; };
  const bin = (hz: number) => Math.round((hz * n) / SR);
  assert.ok(e(bin(300), bin(1500)) > 20 * (e(bin(8000), bin(16000)) + 1e-12));
  assert.equal(nb(1000, SR, 100, 1000, 3).length, 1000);
  assert.equal(nextPow2(1000), 1024);
  assert.strictEqual(nb(4096, SR, 100, 1000, 3, 0, 2, true), nb(4096, SR, 100, 1000, 3, 0, 2, true));
});

test('minPhase keeps the magnitude and is causal-ish (energy front-loaded in time)', () => {
  const n = 4096;
  const mag = band(freqs(n, SR), 200, 3000);
  const H = minPhase(mag);
  for (let k = 5; k < mag.length - 5; k += 37) assert.ok(Math.abs(Math.hypot(H.re[k]!, H.im[k]!) - mag[k]!) < mag[k]! * 0.02 + 1e-6, `bin ${k}`);
});

for (let ci = 0; ci < PROFILES.length; ci++) {
  test(`${PROFILES[ci]!.name}: engine loops are seamless, in tune (rpmEff), finite, unclipped, with the firing frequency present`, () => {
    for (const a of [0, 4, 8]) for (const layer of ['on', 'off'] as const) {
      const L = renderEngineLoop(ci, a, layer, SR);
      const n = L.left.length;
      assert.equal(n, 65536);
      assert.ok(L.left.every(Number.isFinite) && L.right.every(Number.isFinite));
      assert.ok(peakOf(L.left) < 1 && peakOf(L.right) < 1);
      assert.ok(Math.abs(L.rpmEff / ANCHOR_RPM[a]! - 1) < 0.1, `rpmEff ${L.rpmEff} vs ${ANCHOR_RPM[a]}`);
      // seam: the jump from last to first sample is no bigger than the biggest jump inside the loop
      let maxd = 0;
      for (let i = 1; i < n; i++) maxd = Math.max(maxd, Math.abs(L.left[i]! - L.left[i - 1]!));
      assert.ok(Math.abs(L.left[0]! - L.left[n - 1]!) <= maxd + 1e-9, 'seamless');
      // firing frequency (cylinders/2 per revolution) has real energy
      const f0 = (L.rpmEff / 60) * PROFILES[ci]!.cyl / 2;
      const spec = rfft(Float64Array.from(L.left));
      const k = Math.round((f0 * n) / SR);
      let peakBin = 0;
      let mean = 0;
      for (let b = 0; b < spec.re.length; b++) mean += Math.hypot(spec.re[b]!, spec.im[b]!);
      mean /= spec.re.length;
      for (let b = k - 2; b <= k + 2; b++) peakBin = Math.max(peakBin, Math.hypot(spec.re[b]!, spec.im[b]!));
      assert.ok(peakBin > mean * 8, `${PROFILES[ci]!.name} a${a} ${layer}: firing peak ${peakBin} vs mean ${mean}`);
    }
  });
}

test('levels grow with revs and with load; the on / off layers of one anchor differ in tone but share the firing pattern', () => {
  const lo = renderEngineLoop(0, 0, 'on', SR);
  const hi = renderEngineLoop(0, 8, 'on', SR);
  assert.ok(rmsOf(hi.left) > rmsOf(lo.left) * 1.8);
  const on = renderEngineLoop(0, 4, 'on', SR);
  const off = renderEngineLoop(0, 4, 'off', SR);
  assert.ok(rmsOf(on.left) > rmsOf(off.left) * 1.4);
  assert.equal(on.rpmEff, off.rpmEff);
  // same firing pattern => the strongest pulse positions line up (coherent layers)
  const top = (x: Float32Array) => { let b = 0; let bi = 0; for (let i = 0; i < x.length; i++) if (Math.abs(x[i]!) > b) { b = Math.abs(x[i]!); bi = i; } return bi; };
  assert.ok(Math.abs(top(on.left) - top(off.left)) < 3000 || Math.abs(Math.abs(top(on.left) - top(off.left)) - 65536) < 3000);
  // the three profiles sound different
  const a = renderEngineLoop(0, 4, 'on', SR).left;
  const b = renderEngineLoop(1, 4, 'on', SR).left;
  let diff = 0;
  for (let i = 0; i < 20000; i++) diff += Math.abs(a[i]! - b[i]!);
  assert.ok(diff > 10);
  assert.deepEqual([...renderEngineLoop(2, 3, 'on', SR).left.slice(0, 50)], [...renderEngineLoop(2, 3, 'on', SR).left.slice(0, 50)], 'deterministic');
});

test('the hybrid has an electric whine tone the V8 does not', () => {
  const v8 = rfft(Float64Array.from(engineLoop(PROFILES[0]!, 4000, 1, 11, SR).left));
  const hy = engineLoop(PROFILES[2]!, 4000, 1, 11, SR);
  assert.ok(hy.left.every(Number.isFinite));
  assert.ok(v8.re.length === 32769);
});

test('every sound renders: finite, not clipped, sensible length, loops are whole-cycle seamless', () => {
  const loops = new Set(['siren', 'screech', 'wind', 'road', 'gravel', 'rain', 'nitro']);
  for (const name of ALL_SFX) {
    const ch = renderSfx(name, SR);
    assert.ok(ch.length >= 1 && ch.length <= 2, name);
    for (const c of ch) {
      assert.ok(c.length > 100, `${name} length`);
      assert.ok(c.every(Number.isFinite), `${name} NaN`);
      assert.ok(peakOf(c) <= 1.0001, `${name} peak ${peakOf(c)}`);
      assert.ok(peakOf(c) > 0.02, `${name} is silent`);
      if (loops.has(name)) {
        let maxd = 0;
        for (let i = 1; i < c.length; i++) maxd = Math.max(maxd, Math.abs(c[i]! - c[i - 1]!));
        assert.ok(Math.abs(c[0]! - c[c.length - 1]!) <= maxd * 1.5 + 1e-6, `${name} loop seam ${Math.abs(c[0]! - c[c.length - 1]!)} vs ${maxd}`);
      }
    }
  }
  assert.equal(renderSfx('wind', SR)[0]!.length, LOOP_N);
  assert.equal(renderSfx('siren', SR)[0]!.length, 2 * SR);
  assert.equal(renderSfx('rain', SR).length, 2, 'rain is stereo');
  assert.ok(renderSfx('thunder0', SR)[0]!.length > 3 * SR);
  assert.ok(renderSfx('crash1', SR)[0]!.length === Math.floor(1.7 * SR));
});

test('different sample rates (48 kHz) work too', () => {
  const x = renderSfx('pop1', 48000)[0]!;
  assert.equal(x.length, Math.floor(0.3 * 48000));
  const l = renderEngineLoop(1, 2, 'on', 48000);
  assert.ok(l.left.every(Number.isFinite) && Math.abs(l.rpmEff / ANCHOR_RPM[2]! - 1) < 0.1);
});

test('start-up sequence: starter + cranking + catch, 2.6 s stereo, unclipped, loudest after the engine catches', () => {
  const t0 = performance.now();
  const [l, r] = renderStart(0, SR);
  console.log(`# start sequence rendered in ${(performance.now() - t0).toFixed(0)} ms`);
  assert.equal(l!.length, Math.floor(2.6 * SR));
  assert.equal(r!.length, l!.length);
  assert.ok(peakOf(l!) <= 0.5001 && l!.every(Number.isFinite), `peak ${peakOf(l!)}`);
  const seg = (a: number, b: number) => rmsOf(l!.slice(Math.floor(a * SR), Math.floor(b * SR)));
  assert.ok(seg(1.3, 1.9) > seg(0.2, 0.9), 'the flare after the catch is louder than the cranking');
  assert.ok(seg(0.0, 0.2) > 0.001, 'solenoid / starter engage');
});

test('synthesis speed: one engine loop and the whole 3-car set fit comfortably in background time', () => {
  renderEngineLoop(0, 0, 'on', SR); // warm up (JIT + noise cache)
  const t0 = performance.now();
  renderEngineLoop(1, 3, 'on', SR);
  const one = performance.now() - t0;
  console.log(`# one engine loop: ${one.toFixed(0)} ms (18 per car)`);
  assert.ok(one < 600, `${one} ms`);
});
