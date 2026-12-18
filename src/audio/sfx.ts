// All one-shot / loop sound effects, rendered offline to Float32 channels. Names are the contract with the AudioManager.
import { Rng } from '../game/rng.ts';
import { engineLoop, envExp, f32, fadeWin, makeStart, nb, normPeak } from './dsp.ts';
import type { StereoLoop } from './dsp.ts';
import { ANCHOR_RPM, PROFILES } from './profiles.ts';

const TAU = Math.PI * 2;
export const LOOP_N = 131072; // ambience loops: a power of two so the noise is exactly periodic (about 3 s)

export type SfxName =
  | 'pop0' | 'pop1' | 'pop2' | 'pop3' | 'crash0' | 'crash1' | 'crash2' | 'thunder0' | 'thunder1' | 'thunder2'
  | 'siren' | 'blowoff' | 'clunkUp' | 'clunkDown' | 'screech' | 'wind' | 'road' | 'gravel' | 'rain' | 'nitro'
  | 'click' | 'move' | 'back' | 'chime' | 'alert' | 'whoosh' | 'nitroStart' | 'near' | 'thud' | 'creak';

export const ALL_SFX: SfxName[] = [
  'pop0', 'pop1', 'pop2', 'pop3', 'crash0', 'crash1', 'crash2', 'thunder0', 'thunder1', 'thunder2', 'siren', 'blowoff', 'clunkUp', 'clunkDown',
  'screech', 'wind', 'road', 'gravel', 'rain', 'nitro', 'click', 'move', 'back', 'chime', 'alert', 'whoosh', 'nitroStart', 'near', 'thud', 'creak',
];

const mono = (x: Float64Array): Float32Array[] => [f32(x)];
const stereo = (l: Float64Array, r: Float64Array): Float32Array[] => [f32(l), f32(r)];
const zeros = (n: number) => new Float64Array(n);

function pop(seed: number, big: boolean, sr: number): Float64Array {
  const rng = new Rng(seed);
  const n = Math.floor(0.3 * sr);
  const bang = nb(n, sr, 300, big ? 3500 : 2200, seed, 0.3);
  const eb = envExp(n, big ? 95 : 150, sr);
  const et = envExp(n, 36, sr);
  const er = envExp(n, 30, sr);
  const out = zeros(n);
  let ph = 0;
  const u = [rng.range(0.95, 1.05), rng.range(0.95, 1.05), rng.range(0.95, 1.05)];
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    ph += (Math.max(65, (big ? 175 : 130) * Math.exp(-t * 35)) / sr) * TAU;
    let ring = 0;
    [420, 860, 1250].forEach((fr, k) => { ring += Math.sin(TAU * fr * (u[k] as number) * t) * (er[i] as number) * 0.1; });
    out[i] = (bang[i] as number) * (eb[i] as number) * 0.55 + Math.sin(ph) * (et[i] as number) * 0.9 + ring;
  }
  if (big) {
    const m = 1 + rng.int(3);
    for (let c = 0; c < m; c++) {
      const s0 = Math.floor(rng.range(0.03, 0.12) * sr);
      const ln = Math.floor(0.05 * sr);
      const amp = rng.range(0.15, 0.35);
      const cr = nb(ln, sr, 400, 2500, rng.int(999));
      for (let i = 0; i < ln && s0 + i < n; i++) out[s0 + i] = (out[s0 + i] as number) + (cr[i] as number) * Math.exp((-i / sr) * 90) * amp;
    }
  }
  const fd = fadeWin(n, 0.0005, 0.04, sr);
  for (let i = 0; i < n; i++) out[i] = (out[i] as number) * (fd[i] as number);
  return normPeak(out, 0.9);
}

function crash(seed: number, sr: number): Float64Array {
  const rng = new Rng(seed);
  const n = Math.floor(1.7 * sr);
  const out = zeros(n);
  const k = Math.floor(0.28 * sr);
  let ph = 0;
  for (let i = 0; i < k; i++) {
    const t = i / sr;
    ph += (Math.max(38, 105 * Math.exp(-t * 18)) / sr) * TAU;
    out[i] = (out[i] as number) + Math.sin(ph) * Math.exp(-t * 11) * 0.9;
  }
  const body = nb(n, sr, 40, 700, seed, 0.7);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    out[i] = (out[i] as number) + (body[i] as number) * Math.exp(-t * 6.5) * 0.45 * (1 - Math.exp(-t * 400));
  }
  const bursts = 9 + rng.int(6);
  for (let b = 0; b < bursts; b++) {
    const s0 = Math.floor(Math.abs(gaussian(rng) * 0.12) * sr);
    const ln = Math.floor(rng.range(0.02, 0.09) * sr);
    if (s0 + ln >= n) continue;
    const hi = rng.range(2500, 9000);
    const dec = rng.range(25, 60);
    const amp = rng.range(0.15, 0.45);
    const x = nb(ln, sr, 250, hi, rng.int(9999));
    for (let i = 0; i < ln; i++) out[s0 + i] = (out[s0 + i] as number) + (x[i] as number) * Math.exp((-i / sr) * dec) * amp;
  }
  for (let m = 0; m < 6; m++) {
    const fr = rng.range(180, 1800);
    const ph0 = rng.range(0, 6.28);
    const dec = rng.range(8, 25);
    for (let i = Math.floor(0.004 * sr); i < n; i++) out[i] = (out[i] as number) + Math.sin(TAU * fr * (i / sr) + ph0) * Math.exp((-i / sr) * dec) * 0.05;
  }
  const glass = 12 + rng.int(12);
  for (let g = 0; g < glass; g++) {
    const s0 = Math.floor(rng.range(0.03, 0.7) * sr);
    const ln = Math.floor(0.15 * sr);
    const fr = rng.range(2500, 9000);
    const dec = rng.range(40, 120);
    const amp = rng.range(0.04, 0.16);
    for (let i = 0; i < ln && s0 + i < n; i++) out[s0 + i] = (out[s0 + i] as number) + Math.sin((TAU * fr * i) / sr) * Math.exp((-i / sr) * dec) * amp;
  }
  const debris = 14 + rng.int(14);
  for (let d = 0; d < debris; d++) {
    const s0 = Math.floor(rng.range(0.3, 1.3) * sr);
    const ln = Math.floor(0.02 * sr);
    const amp = rng.range(0.03, 0.12);
    const x = nb(ln, sr, 800, 6000, rng.int(9999));
    for (let i = 0; i < ln && s0 + i < n; i++) out[s0 + i] = (out[s0 + i] as number) + (x[i] as number) * Math.exp((-i / sr) * 150) * amp;
  }
  const fd = fadeWin(n, 0.001, 0.12, sr);
  for (let i = 0; i < n; i++) out[i] = (out[i] as number) * (fd[i] as number);
  return normPeak(out, 0.95);
}

function gaussian(rng: Rng): number {
  return Math.sqrt(-2 * Math.log(Math.max(1e-12, rng.next()))) * Math.cos(TAU * rng.next());
}

function thunder(seed: number, sr: number): Float64Array {
  const rng = new Rng(seed);
  const n = Math.floor(rng.range(3.4, 4.8) * sr);
  const crack = nb(n, sr, 900, 7000, seed, 0.2);
  const rumble = nb(n, sr, 22, 320, seed + 3, 0.8);
  const mid = nb(n, sr, 120, 900, seed + 5, 0.6);
  const rolls = 4 + rng.int(4);
  const params = Array.from({ length: rolls }, () => ({ t0: rng.range(0.02, 1.9), tau: rng.range(0.5, 1.2), amp: rng.range(0.4, 1) }));
  const out = zeros(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let roll = 0;
    for (const p of params) if (t >= p.t0) roll += (1 - Math.exp(-(t - p.t0) * 18)) * Math.exp(-(t - p.t0) / p.tau) * p.amp;
    out[i] = (crack[i] as number) * Math.exp(-t * 22) * 0.55 + (rumble[i] as number) * roll * 0.8 + (mid[i] as number) * roll * 0.35;
  }
  const fd = fadeWin(n, 0.003, 0.4, sr);
  for (let i = 0; i < n; i++) out[i] = (out[i] as number) * (fd[i] as number);
  return normPeak(out, 0.95);
}

function siren(sr: number): Float64Array {
  const n = 2 * sr;
  const w = zeros(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const ph = TAU * (1000 * t + ((380 * 2) / TAU) * (1 - Math.cos((TAU * t) / 2)));
    w[i] = Math.sin(ph) + 0.35 * Math.sin(2 * ph) + 0.18 * Math.sin(3 * ph) + 0.08 * Math.sin(5 * ph);
  }
  const d = Math.floor(0.12 * sr);
  const echo = zeros(n);
  for (let i = 0; i < n; i++) echo[i] = (w[i] as number) + 0.25 * (w[(i - d + n) % n] as number);
  return normPeak(echo, 0.42);
}

function blowoff(sr: number): Float64Array {
  const n = Math.floor(0.9 * sr);
  const a = nb(n, sr, 1800, 9500, 33);
  const b = nb(n, sr, 400, 2200, 34);
  const out = zeros(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const flutter = 0.5 + 0.5 * Math.sin(TAU * 15 * t + 1.2);
    out[i] = ((a[i] as number) * (0.45 + 0.55 * flutter) + (b[i] as number) * 0.25) * (1 - Math.exp(-t * 80)) * Math.exp(-t * 4.6);
  }
  return normPeak(out, 0.8);
}

function clunk(f: number, dec: number, sr: number): Float64Array {
  const m = Math.floor(0.16 * sr);
  const c1 = nb(m, sr, 1500, 6500, 34);
  const c2 = nb(m, sr, 300, 1800, 35);
  const out = zeros(m);
  let ph = 0;
  const fd = fadeWin(m, 0.0005, 0.02, sr);
  for (let i = 0; i < m; i++) {
    const t = i / sr;
    ph += (Math.max(55, f * Math.exp(-t * 18)) / sr) * TAU;
    out[i] = (Math.sin(ph) * Math.exp(-t * dec) * 0.8 + (c1[i] as number) * Math.exp(-t * 220) * 0.5 + (c2[i] as number) * Math.exp(-t * 70) * 0.35) * (fd[i] as number);
  }
  return normPeak(out, 0.7);
}

/** Stick-slip tyre squeal, seamless loop (all periodic components use whole cycles per loop). */
function screech(sr: number): Float64Array {
  const N = LOOP_N;
  const T = N / sr;
  const rng = new Rng(28);
  const wobAmp = [1, 2, 3, 5, 8].map((m) => ({ f: m / T, a: rng.range(5, 18) / Math.sqrt(m), p: rng.range(0, 6.28) }));
  const ph = new Float64Array(N);
  let acc = 0;
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    let wob = 0;
    for (const w of wobAmp) wob += w.a * Math.sin(TAU * w.f * t + w.p);
    acc += ((860 + wob) / sr) * TAU;
    ph[i] = acc;
  }
  const drift = acc - TAU * Math.round(acc / TAU); // make the total phase a whole number of cycles
  const noise = nb(N, sr, 1500, 6500, 28, 0, 2, true);
  const fr = Math.max(1, Math.round(54 * T)) / T;
  const fm = Math.max(1, Math.round(3 * T)) / T;
  const out = zeros(N);
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    const p = (ph[i] as number) - drift * (i / N);
    let saw = 0;
    for (let k = 1; k <= 7; k++) saw += Math.sin(k * p) / k;
    const rough = 0.65 + 0.35 * Math.sin(TAU * fr * t + 2 * Math.sin(TAU * fm * t));
    const am = 0.8 + 0.2 * Math.sin((TAU * t) / T + 0.7);
    out[i] = (saw * 0.22 * rough + (noise[i] as number) * 0.16 * rough) * am;
  }
  return out;
}

const sinCycles = (T: number, hz: number) => Math.max(1, Math.round(hz * T)) / T;

/** Ambience loops are normalised to a peak of 0.8 (the AudioManager sets their level with gain nodes). */
function wideLoop(sr: number, make: (o: number, N: number, T: number) => Float64Array): Float32Array[] {
  const N = LOOP_N;
  const T = N / sr;
  return [f32(normPeak(make(0, N, T), 0.8)), f32(normPeak(make(1000, N, T), 0.8))];
}

function scatter(N: number, sr: number, count: number, kernels: Float64Array[], rng: Rng, amp: (r: Rng) => number): Float64Array {
  const out = zeros(N);
  for (let c = 0; c < count; c++) {
    const pos = rng.int(N);
    const k = kernels[c % kernels.length] as Float64Array;
    const a = amp(rng);
    for (let i = 0; i < k.length; i++) out[(pos + i) % N] = (out[(pos + i) % N] as number) + (k[i] as number) * a;
  }
  void sr;
  return out;
}

const tone = (f: number, d: number, dec: number, sr: number, harm = 0.3): Float64Array => {
  const n = Math.floor(d * sr);
  const out = zeros(n);
  const fd = fadeWin(n, 0.004, 0.02, sr);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    out[i] = (Math.sin(TAU * f * t) + harm * Math.sin(TAU * 2 * f * t)) * Math.exp(-t * dec) * (fd[i] as number);
  }
  return out;
};

const WINDOWS = (n: number, p: number) => new Float64Array(n).map((_, i) => Math.sin((Math.PI * i) / n) ** p);

export function renderSfx(name: SfxName, sr: number): Float32Array[] {
  switch (name) {
    case 'pop0': case 'pop1': case 'pop2': case 'pop3': {
      const k = Number(name.slice(3));
      return mono(pop(k + 1, k % 2 === 1, sr));
    }
    case 'crash0': case 'crash1': case 'crash2': return mono(crash(Number(name.slice(5)) + 1, sr));
    case 'thunder0': case 'thunder1': case 'thunder2': return mono(thunder(Number(name.slice(7)) + 1, sr));
    case 'siren': return mono(siren(sr));
    case 'blowoff': return mono(blowoff(sr));
    case 'clunkUp': return mono(clunk(210, 38, sr));
    case 'clunkDown': return mono(clunk(150, 34, sr));
    case 'screech': return mono(screech(sr));
    case 'wind': return wideLoop(sr, (o, N, T) => {
      const a = nb(N, sr, 25, 5000, 22 + o, 0.7, 2, true);
      const b = nb(N, sr, 900, 1500, 122 + o, 0, 3, true);
      const out = zeros(N);
      for (let i = 0; i < N; i++) {
        const t = i / sr;
        const gust = 1 + 0.25 * Math.sin((TAU * t) / T + 0.4) + 0.15 * Math.sin((TAU * 3 * t) / T + 2);
        out[i] = (a[i] as number) * gust * 0.3 + (b[i] as number) * 0.04;
      }
      return out;
    });
    case 'road': return wideLoop(sr, (o, N, T) => {
      const a = nb(N, sr, 35, 450, 23 + o, 0.5, 2, true);
      const b = nb(N, sr, 1200, 6500, 123 + o, 0.3, 2, true);
      const f78 = sinCycles(T, 78);
      const out = zeros(N);
      for (let i = 0; i < N; i++) {
        const t = i / sr;
        out[i] = ((a[i] as number) * 0.3 + (b[i] as number) * 0.07 + Math.sin(TAU * f78 * t) * 0.025) * (1 + 0.12 * Math.sin((TAU * t) / T + 1));
      }
      return out;
    });
    case 'gravel': return wideLoop(sr, (o, N) => {
      const rng = new Rng(5 + o);
      const kernels = [0, 1, 2].map((k) => {
        const x = nb(260, sr, 500 + 500 * k, 7000, 60 + k + o);
        return new Float64Array(260).map((_, i) => (x[i] as number) * Math.exp((-i / sr) * (55 + 25 * k)));
      });
      const sc = scatter(N, sr, Math.round(2600 * (N / sr / 3)), kernels, rng, (r) => Math.exp(0.7 * gaussian(r)));
      const rumble = nb(N, sr, 60, 500, 24 + o, 0.5, 2, true);
      const out = zeros(N);
      for (let i = 0; i < N; i++) out[i] = Math.tanh(0.5 * (sc[i] as number)) * 0.5 + (rumble[i] as number) * 0.14;
      return out;
    });
    case 'rain': return wideLoop(sr, (o, N) => {
      const rng = new Rng(25 + o);
      const kernels = [1800, 2300, 2900, 3500, 4200].map((fq, k) => new Float64Array(200).map((_, i) => Math.sin((TAU * fq * i) / sr) * Math.exp((-i / sr) * (140 + 30 * k))));
      const drops = scatter(N, sr, Math.round(900 * (N / sr / 4)), kernels, rng, (r) => r.range(0.2, 1));
      const h = nb(N, sr, 2500, 14000, 125 + o, 0.2, 2, true);
      const m = nb(N, sr, 600, 3000, 126 + o, 0.5, 2, true);
      const l = nb(N, sr, 80, 400, 127 + o, 0.3, 2, true);
      const out = zeros(N);
      for (let i = 0; i < N; i++) out[i] = (h[i] as number) * 0.17 + (m[i] as number) * 0.12 + (l[i] as number) * 0.05 + (drops[i] as number) * 0.35;
      return out;
    });
    case 'nitro': {
      const N = LOOP_N;
      const T = N / sr;
      const a = nb(N, sr, 300, 7000, 30, 0.2, 2, true);
      const b = nb(N, sr, 70, 420, 130, 0.3, 2, true);
      const f31 = sinCycles(T, 31);
      const out = zeros(N);
      for (let i = 0; i < N; i++) out[i] = (a[i] as number) * 0.22 * (0.85 + 0.15 * Math.sin(TAU * f31 * (i / sr))) + (b[i] as number) * 0.12;
      return mono(normPeak(out, 0.8));
    }
    case 'click': {
      const n = Math.floor(0.06 * sr);
      const out = zeros(n);
      for (let i = 0; i < n; i++) out[i] = (Math.sin((TAU * 1500 * i) / sr) + 0.5 * Math.sin((TAU * 2250 * i) / sr)) * Math.exp((-i / sr) * 70) * 0.35;
      return mono(out);
    }
    case 'move': {
      const n = Math.floor(0.04 * sr);
      return mono(new Float64Array(n).map((_, i) => Math.sin((TAU * 900 * i) / sr) * Math.exp((-i / sr) * 90) * 0.3));
    }
    case 'back': {
      const n = Math.floor(0.09 * sr);
      return mono(new Float64Array(n).map((_, i) => Math.sin((TAU * 620 * i) / sr) * Math.exp((-i / sr) * 40) * 0.35));
    }
    case 'chime': {
      const parts: Float64Array[] = [660, 880, 1320].map((f) => {
        const n = Math.floor(0.5 * sr);
        return new Float64Array(n).map((_, i) => {
          const t = i / sr;
          return ((Math.sin(TAU * f * t) + Math.sin(TAU * 2 * f * t) + Math.sin(TAU * 3.01 * f * t)) / 3) * Math.exp(-t * 5);
        });
      });
      const out = zeros(Math.floor(1.4 * sr));
      parts.forEach((p, k) => { for (let i = 0; i < p.length; i++) out[k * p.length + i] = (out[k * p.length + i] as number) + (p[i] as number) * 0.8; });
      return mono(out);
    }
    case 'alert': {
      const pulse = (f: number) => {
        const n = Math.floor(0.11 * sr);
        const fd = fadeWin(n, 0.006, 0.02, sr);
        return new Float64Array(n).map((_, i) => Math.sin((TAU * f * i) / sr) * (fd[i] as number));
      };
      const gap = zeros(Math.floor(0.03 * sr));
      const seq = [pulse(880), gap, pulse(660), gap, pulse(880)];
      const out = zeros(seq.reduce((a, b) => a + b.length, 0));
      let o = 0;
      for (const s of seq) { for (let i = 0; i < s.length; i++) out[o + i] = (s[i] as number) * 0.7; o += s.length; }
      return mono(out);
    }
    case 'whoosh': case 'nitroStart': case 'near': {
      const dur = name === 'nitroStart' ? 0.8 : name === 'near' ? 0.4 : 0.3;
      const n = Math.floor(dur * sr);
      const win = WINDOWS(n, name === 'nitroStart' ? 0.8 : name === 'near' ? 2 : 1.5);
      const noise = nb(n, sr, name === 'near' ? 500 : name === 'whoosh' ? 400 : 300, name === 'near' ? 6500 : 7000, 37 + dur * 10);
      const out = zeros(n);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const u = i / n;
        const f = name === 'nitroStart' ? 180 + 900 * u : 300 + 3200 * u * u;
        ph += (f / sr) * TAU;
        const sine = name === 'near' ? 0 : name === 'nitroStart' ? 0.25 : 0.15;
        out[i] = ((noise[i] as number) * (name === 'near' ? 0.55 : name === 'nitroStart' ? 0.7 : 0.4) + Math.sin(ph) * sine) * (win[i] as number);
      }
      return mono(normPeak(out, 0.8));
    }
    case 'thud': {
      const n = Math.floor(0.35 * sr);
      const body = nb(n, sr, 60, 700, 35);
      const out = zeros(n);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        ph += (Math.max(48, 90 * Math.exp(-t * 14)) / sr) * TAU;
        out[i] = (Math.sin(ph) * Math.exp(-t * 20) + (body[i] as number) * Math.exp(-t * 30) * 0.4) * 0.95;
      }
      return mono(normPeak(out, 0.9));
    }
    case 'creak': {
      const n = Math.floor(0.5 * sr);
      const x = nb(n, sr, 300, 1400, 36);
      const win = WINDOWS(n, 1);
      return mono(new Float64Array(n).map((_, i) => (x[i] as number) * 0.3 * (win[i] as number) * (0.6 + 0.4 * Math.sin((TAU * 38 * i) / sr)) * 0.4));
    }
    default: throw new Error(`unknown sound ${name as string}`);
  }
}

// ------------------------------------------------------------------------------------------------ engine sets
export type Layer = 'on' | 'off';
export const LAYER_LOAD: Record<Layer, number> = { on: 1, off: 0.08 };

export function renderEngineLoop(profileIndex: number, anchor: number, layer: Layer, sr: number): StereoLoop {
  const prof = PROFILES[profileIndex % PROFILES.length]!;
  // both layers of an anchor share the seed => same firing pattern, so crossfading throttle never "chorus-beats"
  return engineLoop(prof, ANCHOR_RPM[anchor] as number, LAYER_LOAD[layer], 11 + anchor, sr);
}

export function renderStart(profileIndex: number, sr: number): Float32Array[] {
  return makeStart(profileIndex, sr);
}

export { stereo };
