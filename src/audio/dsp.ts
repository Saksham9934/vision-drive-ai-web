// Offline synthesis of the game's sounds (runs in a Web Worker, pure maths: no Web Audio / DOM). Port of the desktop game's audio.py:
// physical engine model (firing pulses -> two exhaust banks -> fixed pipe resonances, minimum-phase), starter sequence, exhaust pops,
// crash, thunder, siren, tyre squeal, ambience loops and UI sounds.
import { Rng } from '../game/rng.ts';
import { irfft, rfft } from './fft.ts';
import type { Spectrum } from './fft.ts';
import { PROFILES, RPM_HI, RPM_LO } from './profiles.ts';
import type { EngineProfile } from './profiles.ts';

const TAU = Math.PI * 2;
export const nextPow2 = (n: number): number => 2 ** Math.ceil(Math.log2(Math.max(2, n)));
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

function gauss(rng: Rng): number {
  const u = Math.max(1e-12, rng.next());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * rng.next());
}

export function freqs(n: number, sr: number): Float64Array {
  const f = new Float64Array(n / 2 + 1);
  for (let k = 0; k < f.length; k++) f[k] = (k * sr) / n;
  return f;
}

/** Smooth band-pass magnitude with an optional downward spectral tilt (0.5 = pink, 1 = brown). */
export function band(f: Float64Array, lo: number, hi: number, tilt = 0, order = 2): Float64Array {
  const m = new Float64Array(f.length);
  for (let i = 0; i < f.length; i++) {
    const g = Math.max(f[i] as number, 1e-3);
    let v = 1 / Math.sqrt(1 + (lo / g) ** (2 * order)) / Math.sqrt(1 + (g / hi) ** (2 * order));
    if (tilt) v *= (Math.max(g, 120) / 1000) ** -tilt;
    m[i] = (f[i] as number) < 1 ? 0 : v;
  }
  return m;
}

/** Periodic coloured noise of length n (power of two), unit standard deviation. Seamless when used as a loop of length n. */
export function coloured(n: number, mag: Float64Array, seed: number): Float64Array {
  const rng = new Rng(seed);
  const h = n / 2;
  const re = new Float64Array(h + 1);
  const im = new Float64Array(h + 1);
  for (let k = 0; k <= h; k++) {
    const ph = rng.next() * TAU;
    re[k] = (mag[k] as number) * Math.cos(ph);
    im[k] = (mag[k] as number) * Math.sin(ph);
  }
  re[0] = 0;
  im[0] = 0;
  im[h] = 0;
  const x = irfft({ re, im }, n);
  let s = 0;
  for (let i = 0; i < n; i++) s += (x[i] as number) ** 2;
  const sd = Math.sqrt(s / n) + 1e-12;
  for (let i = 0; i < n; i++) x[i] = (x[i] as number) / sd;
  return x;
}

const noiseCache = new Map<string, Float64Array>();
/** Band-limited noise of any length (generated at the next power of two, then cut). Cached by its parameters when `cache` is set. */
export function nb(n: number, sr: number, lo: number, hi: number, seed: number, tilt = 0, order = 2, cache = false): Float64Array {
  const P = nextPow2(n);
  const key = `${P}:${sr}:${lo}:${hi}:${seed}:${tilt}:${order}`;
  if (cache) {
    const hit = noiseCache.get(key);
    if (hit) return n === P ? hit : hit.subarray(0, n);
  }
  const x = coloured(P, band(freqs(P, sr), lo, hi, tilt, order), seed);
  if (cache) noiseCache.set(key, x);
  return n === P ? x : x.subarray(0, n);
}
export const clearNoiseCache = (): void => noiseCache.clear();

export const envExp = (n: number, decay: number, sr: number): Float64Array => {
  const e = new Float64Array(n);
  for (let i = 0; i < n; i++) e[i] = Math.exp((-i / sr) * decay);
  return e;
};
export const fadeWin = (n: number, a: number, r: number, sr: number): Float64Array => {
  const e = new Float64Array(n).fill(1);
  const na = Math.max(1, Math.floor(a * sr));
  const nr = Math.max(1, Math.floor(r * sr));
  for (let i = 0; i < na && i < n; i++) e[i] = (e[i] as number) * (i / Math.max(1, na - 1));
  for (let i = 0; i < nr && i < n; i++) e[n - 1 - i] = (e[n - 1 - i] as number) * (i / Math.max(1, nr - 1));
  return e;
};
export const rms = (...arrs: ArrayLike<number>[]): number => {
  let s = 0;
  let c = 0;
  for (const a of arrs) for (let i = 0; i < a.length; i++) { s += (a[i] as number) ** 2; c++; }
  return Math.sqrt(s / Math.max(1, c)) + 1e-12;
};
export const peak = (x: ArrayLike<number>): number => {
  let p = 0;
  for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i] as number));
  return p;
};
export const normPeak = (x: Float64Array, target = 0.92): Float64Array => {
  const k = target / (peak(x) + 1e-9);
  for (let i = 0; i < x.length; i++) x[i] = (x[i] as number) * k;
  return x;
};
export const f32 = (x: ArrayLike<number>): Float32Array => Float32Array.from(x as ArrayLike<number>);

// ------------------------------------------------------------------------------------------------ engine model
export function levelFor(rn: number, load: number): number {
  return (0.09 + 0.19 * rn) * (0.42 + 0.58 * load);
}

/** Minimum-phase complex spectrum with the given magnitude (cepstral method): pulses get a sharp attack and then ring. */
export function minPhase(mag: Float64Array): Spectrum {
  const h = mag.length - 1;
  const n = h * 2;
  const lm = new Float64Array(h + 1);
  for (let k = 0; k <= h; k++) lm[k] = Math.log(Math.max(mag[k] as number, 1e-5));
  const c = irfft({ re: lm, im: new Float64Array(h + 1) }, n);
  c[0] = c[0] as number;
  for (let i = 1; i < h; i++) c[i] = (c[i] as number) * 2;
  for (let i = h + 1; i < n; i++) c[i] = 0;
  const X = rfft(c);
  const re = new Float64Array(h + 1);
  const im = new Float64Array(h + 1);
  for (let k = 0; k <= h; k++) {
    const m = Math.exp(X.re[k] as number);
    re[k] = m * Math.cos(X.im[k] as number);
    im[k] = m * Math.sin(X.im[k] as number);
  }
  return { re, im };
}

/** Exhaust / muffler / body magnitude response. Resonances stay FIXED in Hz while the firing rate sweeps through them. */
export function exhaustResponse(prof: EngineProfile, f: Float64Array, rn: number, load: number, side: number): Float64Array {
  const out = new Float64Array(f.length);
  const fc = prof.fc * (0.32 + 0.68 * load) * (0.7 + 0.55 * rn);
  const sc = side === 0 ? 0.96 : 1.04;
  for (let i = 0; i < f.length; i++) {
    const fi = f[i] as number;
    const lp = 1 / Math.sqrt(1 + (fi / fc) ** 4);
    const hp = (fi / Math.sqrt(fi * fi + 40 * 40)) ** 2;
    const tilt = (1 + fi / prof.ft) ** -prof.tilt;
    let res = 1;
    const g = Math.max(fi, 1);
    for (const [fr0, q, gain] of prof.pipe) {
      const fr = fr0 * sc;
      const x = (fi / fr - fr / g) * q;
      res += (gain * (0.4 + 0.6 * load)) / (1 + x * x);
    }
    out[i] = hp * lp * tilt * res;
  }
  return out;
}

interface Events { t: Float64Array; a: Float64Array; right: Uint8Array }
function firingEvents(prof: EngineProfile, seed: number, t0: Float64Array, rn: Float64Array, sr: number): Events {
  const K = t0.length;
  const cyl = prof.cyl;
  const rng = new Rng(seed);
  const bias = Array.from({ length: cyl }, () => rng.range(-1, 1));
  const tbias = Array.from({ length: cyl }, () => rng.range(-1, 1));
  const rt = new Float64Array(K).map(() => gauss(rng));
  const ra = new Float64Array(K).map(() => gauss(rng));
  const t = new Float64Array(K);
  const a = new Float64Array(K);
  const right = new Uint8Array(K);
  for (let k = 0; k < K; k++) {
    const cj = k % cyl;
    const idle = 1 - (rn[k] as number);
    const amp = (1 + (0.04 + prof.lope * 0.55 * idle) * (bias[cj] as number)) * (1 + (0.02 + prof.jitA * idle ** 1.3) * (ra[k] as number));
    a[k] = Math.max(amp, 0.2);
    t[k] = (t0[k] as number) + 0.0001 * sr * (0.3 + idle) * (tbias[cj] as number) + prof.jitT * 1e-3 * sr * idle ** 1.5 * (rt[k] as number);
    right[k] = prof.banks[cj] === 'R' ? 1 : 0;
  }
  return { t, a, right };
}

function pulseTrain(ev: Events, side: number, n: number, circular: boolean): Float64Array {
  const out = new Float64Array(n);
  for (let k = 0; k < ev.t.length; k++) {
    if (ev.right[k] !== side) continue;
    const t = ev.t[k] as number;
    const i0 = Math.floor(t);
    const fr = t - i0;
    const a = ev.a[k] as number;
    const i1 = i0 + 1;
    if (circular) {
      out[((i0 % n) + n) % n] = (out[((i0 % n) + n) % n] as number) + a * (1 - fr);
      out[((i1 % n) + n) % n] = (out[((i1 % n) + n) % n] as number) + a * fr;
    } else {
      if (i0 >= 0 && i0 < n) out[i0] = (out[i0] as number) + a * (1 - fr);
      if (i1 >= 0 && i1 < n) out[i1] = (out[i1] as number) + a * fr;
    }
  }
  return out;
}

/** Envelope that follows the firing pulses (one-pole low-pass of the pulse train), normalised to mean 1. */
function pulseEnvelope(trainSpec: Spectrum, f: Float64Array, tau: number, n: number): Float64Array {
  const h = n / 2;
  const re = new Float64Array(h + 1);
  const im = new Float64Array(h + 1);
  for (let k = 0; k <= h; k++) {
    const b = TAU * (f[k] as number) * tau;
    const d = 1 + b * b;
    re[k] = ((trainSpec.re[k] as number) + b * (trainSpec.im[k] as number)) / d;
    im[k] = ((trainSpec.im[k] as number) - b * (trainSpec.re[k] as number)) / d;
  }
  const e = irfft({ re, im }, n);
  let mean = 0;
  for (let i = 0; i < n; i++) {
    const v = Math.max(e[i] as number, 0);
    e[i] = v;
    mean += v;
  }
  mean = mean / n + 1e-12;
  for (let i = 0; i < n; i++) e[i] = (e[i] as number) / mean;
  return e;
}

export interface StereoLoop { left: Float32Array; right: Float32Array; rpmEff: number }

/**
 * Seamless stereo engine loop of length n (a power of two) containing a whole number of engine cycles. Its real RPM is
 * `rpmEff` (close to the target): the player simply sets playbackRate = rpm / rpmEff, so the pitch glides continuously.
 */
export function engineLoop(prof: EngineProfile, rpmTarget: number, load: number, seed: number, sr: number, n = 65536): StereoLoop {
  const cyl = prof.cyl;
  const nCyc = Math.max(4, Math.round(((rpmTarget / 120) * n) / sr));
  const rpmEff = (nCyc * 120 * sr) / n;
  const rn = clamp((rpmEff - RPM_LO) / (RPM_HI - RPM_LO));
  const K = nCyc * cyl;
  const t0 = new Float64Array(K).map((_, k) => (k * n) / K);
  const ev = firingEvents(prof, seed, t0, new Float64Array(K).fill(rn), sr);
  const f = freqs(n, sr);
  const ys: Float64Array[] = [];
  const trAll = new Float64Array(n);
  for (const side of [0, 1]) {
    const tr = pulseTrain(ev, side, n, true);
    for (let i = 0; i < n; i++) trAll[i] = (trAll[i] as number) + (tr[i] as number);
    const S = rfft(tr);
    const Hc = minPhase(exhaustResponse(prof, f, rn, load, side));
    const re = new Float64Array(S.re.length);
    const im = new Float64Array(S.re.length);
    for (let k = 0; k < re.length; k++) {
      re[k] = (S.re[k] as number) * (Hc.re[k] as number) - (S.im[k] as number) * (Hc.im[k] as number);
      im[k] = (S.re[k] as number) * (Hc.im[k] as number) + (S.im[k] as number) * (Hc.re[k] as number);
    }
    ys.push(irfft({ re, im }, n));
  }
  const yl = new Float64Array(n);
  const yr = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    yl[i] = (ys[0]![i] as number) + 0.55 * (ys[1]![i] as number);
    yr[i] = (ys[1]![i] as number) + 0.55 * (ys[0]![i] as number);
  }
  const sc0 = 1 / rms(yl, yr);
  const trSpec = rfft(trAll);
  const eFast = pulseEnvelope(trSpec, f, 0.0022, n);
  const eSlow = pulseEnvelope(trSpec, f, 0.008, n);
  const wc = prof.noise * (0.1 + 0.9 * load) * (0.6 + 0.8 * rn) * 1.6;
  const wi = prof.noise * (0.05 + 0.95 * load) * (0.3 + 1.3 * rn) * 1.4;
  const ns = seed * 131 + 17;
  const outs: Float64Array[] = [];
  [yl, yr].forEach((y, k) => {
    const crackle = nb(n, sr, 600, 6000, ns + k, 0.4, 2, true);
    const intake = nb(n, sr, 90, 1800, ns + 10 + k, 0.6, 2, true);
    const o = new Float64Array(n);
    for (let i = 0; i < n; i++) o[i] = (y[i] as number) * sc0 + wc * (crackle[i] as number) * (eFast[i] as number) + wi * (intake[i] as number) * (0.55 + 0.45 * (eSlow[i] as number));
    outs.push(o);
  });
  if (prof.whine) {
    for (let i = 0; i < n; i++) {
      const ph = (TAU * i * 2 * nCyc) / n;
      const wh = prof.whine * 0.1 * (0.3 + rn) * (Math.sin(9 * ph) + 0.4 * Math.sin(18 * ph));
      (outs[0] as Float64Array)[i] = ((outs[0] as Float64Array)[i] as number) + wh;
      (outs[1] as Float64Array)[i] = ((outs[1] as Float64Array)[i] as number) + wh;
    }
  }
  const sc = levelFor(rn, load) / rms(outs[0] as Float64Array, outs[1] as Float64Array);
  const res = outs.map((o) => {
    const r = new Float32Array(n);
    for (let i = 0; i < n; i++) r[i] = Math.tanh(1.2 * (o[i] as number) * sc) / 1.2;
    return r;
  });
  return { left: res[0] as Float32Array, right: res[1] as Float32Array, rpmEff };
}

// ------------------------------------------------------------------------------------------------ engine start-up (time-varying engine)
const hann = (B: number): Float64Array => new Float64Array(B).map((_, i) => 0.5 - 0.5 * Math.cos((TAU * i) / B));

/** Engine at a time-varying RPM / load (starter sequence). Returns [L, R] (Float64). */
function engineTimeVarying(prof: EngineProfile, rpmC: Float64Array, loadC: Float64Array, seed: number, sr: number): [Float64Array, Float64Array] {
  const n = rpmC.length;
  const cyl = prof.cyl;
  // firing times: integrate the firing rate, then invert
  const x = new Float64Array(n);
  for (let i = 1; i < n; i++) x[i] = (x[i - 1] as number) + ((rpmC[i - 1] as number) * cyl) / 120 / sr;
  const total = Math.floor(x[n - 1] as number) + 1;
  const t0 = new Float64Array(total);
  let j = 0;
  for (let k = 0; k < total; k++) {
    while (j < n - 2 && (x[j + 1] as number) < k) j++;
    const x0 = x[j] as number;
    const x1 = x[j + 1] as number;
    t0[k] = j + (x1 > x0 ? clamp((k - x0) / (x1 - x0)) : 0);
  }
  const rnK = new Float64Array(total);
  for (let k = 0; k < total; k++) rnK[k] = clamp(((rpmC[Math.min(n - 1, Math.floor(t0[k] as number))] as number) - RPM_LO) / (RPM_HI - RPM_LO));
  const ev = firingEvents(prof, seed, t0, rnK, sr);
  const B = 4096;
  const hop = B / 2;
  const win = hann(B);
  const f2 = freqs(2 * B, sr);
  const totalLen = n + 3 * B;
  const trs = [0, 1].map((side) => {
    const tr = new Float64Array(totalLen);
    const raw = pulseTrain(ev, side, n, false);
    for (let i = 0; i < n; i++) tr[hop + i] = raw[i] as number;
    return tr;
  });
  const outs = [new Float64Array(totalLen), new Float64Array(totalLen)];
  for (let s = 0; s < n + hop; s += hop) {
    const c = Math.max(0, Math.min(n - 1, s + B / 2 - hop));
    const rn = clamp(((rpmC[c] as number) - RPM_LO) / (RPM_HI - RPM_LO));
    const ld = loadC[c] as number;
    for (const side of [0, 1]) {
      const seg = new Float64Array(2 * B);
      let any = false;
      for (let i = 0; i < B; i++) {
        const v = (trs[side] as Float64Array)[s + i] as number;
        if (v !== 0) any = true;
        seg[i] = v * (win[i] as number);
      }
      if (!any) continue;
      const S = rfft(seg);
      const Hc = minPhase(exhaustResponse(prof, f2, rn, ld, side));
      const re = new Float64Array(S.re.length);
      const im = new Float64Array(S.re.length);
      for (let k = 0; k < re.length; k++) {
        re[k] = (S.re[k] as number) * (Hc.re[k] as number) - (S.im[k] as number) * (Hc.im[k] as number);
        im[k] = (S.re[k] as number) * (Hc.im[k] as number) + (S.im[k] as number) * (Hc.re[k] as number);
      }
      const y = irfft({ re, im }, 2 * B);
      const o = outs[side] as Float64Array;
      for (let i = 0; i < 2 * B; i++) o[s + i] = (o[s + i] as number) + (y[i] as number);
    }
  }
  const ys = outs.map((o) => o.subarray(hop, hop + n));
  const yl = new Float64Array(n);
  const yr = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    yl[i] = (ys[0]![i] as number) + 0.55 * (ys[1]![i] as number);
    yr[i] = (ys[1]![i] as number) + 0.55 * (ys[0]![i] as number);
  }
  // gentle AGC (120 ms moving RMS) so the level follows the target curve
  const cs = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) cs[i + 1] = (cs[i] as number) + 0.5 * ((yl[i] as number) ** 2 + (yr[i] as number) ** 2);
  const w = Math.floor(0.12 * sr);
  const P = nextPow2(n);
  const trAll = new Float64Array(P);
  for (let i = 0; i < n; i++) trAll[i] = ((trs[0] as Float64Array)[hop + i] as number) + ((trs[1] as Float64Array)[hop + i] as number);
  const eFast = pulseEnvelope(rfft(trAll), freqs(P, sr), 0.0022, P);
  const outL = new Float64Array(n);
  const outR = new Float64Array(n);
  const nL = nb(n, sr, 600, 6000, seed + 50, 0.4, 2, true);
  const nR = nb(n, sr, 600, 6000, seed + 51, 0.4, 2, true);
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - (w >> 1));
    const hi = Math.min(n, i + (w >> 1));
    const g = Math.min(1 / Math.sqrt(((cs[hi] as number) - (cs[lo] as number)) / Math.max(hi - lo, 1) + 1e-9), 25);
    const rn = clamp(((rpmC[i] as number) - RPM_LO) / (RPM_HI - RPM_LO));
    const wc = prof.noise * (0.1 + 0.9 * (loadC[i] as number)) * (0.6 + 0.8 * rn) * 1.6;
    const tgt = levelFor(rn, loadC[i] as number);
    outL[i] = Math.tanh(1.2 * ((yl[i] as number) * g + wc * (nL[i] as number) * (eFast[i] as number)) * tgt) / 1.2;
    outR[i] = Math.tanh(1.2 * ((yr[i] as number) * g + wc * (nR[i] as number) * (eFast[i] as number)) * tgt) / 1.2;
  }
  return [outL, outR];
}

/** Starter solenoid, cranking (compression thumps + whine that dips each stroke), catch, flare and settle to idle. */
export function makeStart(profIndex: number, sr: number): Float32Array[] {
  const prof = PROFILES[profIndex % PROFILES.length] as EngineProfile;
  const n = Math.floor(2.6 * sr);
  const tf = 1.15;
  const rpm = new Float64Array(n);
  const load = new Float64Array(n);
  const crk = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    crk[i] = clamp(t / tf);
    const catchK = clamp((t - tf) / 0.1);
    const after = Math.max(t - tf, 0);
    rpm[i] = t < tf ? 150 + 100 * (crk[i] as number) ** 1.3 : 250 + (900 + 1150 * Math.exp(-after / 0.38) - 250) * catchK;
    load[i] = t < tf ? 0.05 : 0.3 + 0.55 * Math.exp(-after / 0.45);
  }
  const [el, er] = engineTimeVarying(prof, rpm, load, 5, sr);
  const gearN = nb(n, sr, 900, 3800, 7, 0, 2, true);
  const starter = new Float64Array(n);
  let comp = 0;
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    comp += (((rpm[i] as number) * prof.cyl) / 120 / sr) * TAU;
    ph += (((260 + 150 * (crk[i] as number)) * (1 - 0.1 * (0.5 + 0.5 * Math.cos(comp)))) / sr) * TAU;
    const whine = Math.sin(ph) + 0.45 * Math.sin(2 * ph) + 0.25 * Math.sin(3 * ph);
    const stEnv = clamp((t - 0.03) / 0.08) * clamp((tf + 0.14 - t) / 0.1);
    starter[i] = (whine * 0.055 + (gearN[i] as number) * (0.5 + 0.5 * Math.cos(comp)) * 0.028) * stEnv;
  }
  const k = Math.floor(0.09 * sr);
  const click = nb(k, sr, 600, 4000, 9, 0, 2, true);
  const s0 = Math.floor(0.03 * sr);
  for (let i = 0; i < k && s0 + i < n; i++) starter[s0 + i] = (starter[s0 + i] as number) + (Math.sin((TAU * 95 * i) / sr) * Math.exp((-i / sr) * 38) + (click[i] as number) * Math.exp((-i / sr) * 90) * 0.4) * 0.5;
  const fd = fadeWin(n, 0.005, 0.25, sr);
  const L = new Float64Array(n);
  const R = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    // once the engine catches it is much louder than the starter motor, then settles back towards the idle level
    const t = i / sr;
    const boost = t < tf ? 1 : 1 + 1.4 * Math.exp(-(t - tf) / 0.5);
    L[i] = ((el[i] as number) * boost + (starter[i] as number)) * (fd[i] as number);
    R[i] = ((er[i] as number) * boost + (starter[i] as number)) * (fd[i] as number);
  }
  const lim = (x: Float64Array): Float32Array => Float32Array.from(x, (v) => Math.tanh(2 * v) / 2); // soft limiter, never above 0.5 + headroom
  return [lim(L), lim(R)];
}
