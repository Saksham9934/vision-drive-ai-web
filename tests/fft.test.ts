import test from 'node:test';
import assert from 'node:assert/strict';
import { FFT, irfft, rfft } from '../src/audio/fft.ts';
import { Rng } from '../src/game/rng.ts';

const naiveDft = (x: number[]) => {
  const n = x.length;
  const re = new Array<number>(n / 2 + 1).fill(0);
  const im = new Array<number>(n / 2 + 1).fill(0);
  for (let k = 0; k <= n / 2; k++) for (let t = 0; t < n; t++) {
    re[k]! += x[t]! * Math.cos((2 * Math.PI * k * t) / n);
    im[k]! -= x[t]! * Math.sin((2 * Math.PI * k * t) / n);
  }
  return { re, im };
};

test('rfft matches a naive DFT', () => {
  const rng = new Rng(1);
  for (const n of [8, 16, 64, 256]) {
    const x = Array.from({ length: n }, () => rng.range(-1, 1));
    const a = rfft(x);
    const b = naiveDft(x);
    for (let k = 0; k <= n / 2; k++) {
      assert.ok(Math.abs(a.re[k]! - b.re[k]!) < 1e-9 && Math.abs(a.im[k]! - b.im[k]!) < 1e-9, `n=${n} k=${k}`);
    }
  }
});

test('irfft(rfft(x)) = x', () => {
  const rng = new Rng(2);
  for (const n of [4, 32, 1024, 8192]) {
    const x = new Float64Array(n).map(() => rng.range(-1, 1));
    const y = irfft(rfft(x), n);
    let worst = 0;
    for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(x[i]! - y[i]!));
    assert.ok(worst < 1e-10, `n=${n} error ${worst}`);
  }
});

test('a pure tone lands in one bin; complex FFT round-trips; bad sizes are rejected', () => {
  const n = 1024;
  const x = new Float64Array(n).map((_, i) => Math.cos((2 * Math.PI * 37 * i) / n));
  const s = rfft(x);
  assert.ok(Math.abs(s.re[37]! - n / 2) < 1e-6);
  assert.ok(Math.abs(s.re[36]!) < 1e-6 && Math.abs(s.re[38]!) < 1e-6);
  const f = new FFT(16);
  const re = new Float64Array(16).map((_, i) => i);
  const im = new Float64Array(16);
  const copy = Float64Array.from(re);
  f.transform(re, im, false);
  f.transform(re, im, true);
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(re[i]! - copy[i]!) < 1e-10);
  assert.throws(() => new FFT(12));
});

test('speed: a 65536-point real FFT round trip is fast enough for background synthesis', () => {
  const n = 65536;
  const x = new Float64Array(n).map((_, i) => Math.sin(i * 0.01));
  irfft(rfft(x), n); // warm up
  const t0 = performance.now();
  for (let i = 0; i < 5; i++) irfft(rfft(x), n);
  const per = (performance.now() - t0) / 10;
  console.log(`# 65536-pt real FFT: ${per.toFixed(2)} ms`);
  assert.ok(per < 40, `${per} ms per transform`);
});
