// FFT for the audio synthesis (runs in a Web Worker). Complex radix-2 FFT plus a real-input transform that uses a half-size complex FFT.

export class FFT {
  n: number;
  cos: Float64Array;
  sin: Float64Array;
  rev: Uint32Array;
  constructor(n: number) {
    if (n < 2 || (n & (n - 1)) !== 0) throw new Error(`FFT size must be a power of two, got ${n}`);
    this.n = n;
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
  }

  /** In-place complex FFT. inverse = true applies the +i kernel and divides by n. */
  transform(re: Float64Array, im: Float64Array, inverse = false): void {
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const j = this.rev[i] as number;
      if (j > i) {
        const tr = re[i] as number;
        re[i] = re[j] as number;
        re[j] = tr;
        const ti = im[i] as number;
        im[i] = im[j] as number;
        im[j] = ti;
      }
    }
    const sgn = inverse ? 1 : -1;
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0, t = 0; k < half; k++, t += step) {
          const wr = this.cos[t] as number;
          const wi = sgn * (this.sin[t] as number);
          const a = start + k;
          const b = a + half;
          const xr = (re[b] as number) * wr - (im[b] as number) * wi;
          const xi = (re[b] as number) * wi + (im[b] as number) * wr;
          re[b] = (re[a] as number) - xr;
          im[b] = (im[a] as number) - xi;
          re[a] = (re[a] as number) + xr;
          im[a] = (im[a] as number) + xi;
        }
      }
    }
    if (inverse) {
      for (let i = 0; i < n; i++) {
        re[i] = (re[i] as number) / n;
        im[i] = (im[i] as number) / n;
      }
    }
  }
}

const cache = new Map<number, FFT>();
export function fftFor(n: number): FFT {
  let f = cache.get(n);
  if (!f) {
    f = new FFT(n);
    cache.set(n, f);
  }
  return f;
}

export interface Spectrum { re: Float64Array; im: Float64Array } // bins 0 .. n/2 (length n/2 + 1)

/** Real-input FFT of length n (power of two) via an n/2 complex FFT. */
export function rfft(x: ArrayLike<number>): Spectrum {
  const n = x.length;
  const h = n >> 1;
  const zr = new Float64Array(h);
  const zi = new Float64Array(h);
  for (let i = 0; i < h; i++) {
    zr[i] = x[2 * i] as number;
    zi[i] = x[2 * i + 1] as number;
  }
  fftFor(h).transform(zr, zi, false);
  const re = new Float64Array(h + 1);
  const im = new Float64Array(h + 1);
  for (let k = 0; k <= h; k++) {
    const k1 = k % h;
    const k2 = (h - k) % h;
    const ar = zr[k1] as number;
    const ai = zi[k1] as number;
    const br = zr[k2] as number;
    const bi = -(zi[k2] as number); // conj(Z[h-k])
    const er = (ar + br) / 2;
    const ei = (ai + bi) / 2;
    const orr = (ai - bi) / 2; // (A - B) / (2i) = (ai - bi)/2 - i (ar - br)/2
    const oi = -(ar - br) / 2;
    const ang = (-2 * Math.PI * k) / n;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    re[k] = er + (orr * wr - oi * wi);
    im[k] = ei + (orr * wi + oi * wr);
  }
  return { re, im };
}

/** Inverse of rfft: spectrum bins 0..n/2 -> real signal of length n. */
export function irfft(spec: Spectrum, n: number): Float64Array {
  const h = n >> 1;
  const zr = new Float64Array(h);
  const zi = new Float64Array(h);
  for (let k = 0; k < h; k++) {
    const ar = spec.re[k] as number;
    const ai = spec.im[k] as number;
    const br = spec.re[h - k] as number;
    const bi = -(spec.im[h - k] as number); // conj(X[h-k])
    const er = (ar + br) / 2;
    const ei = (ai + bi) / 2;
    const dr = (ar - br) / 2;
    const di = (ai - bi) / 2;
    const ang = (2 * Math.PI * k) / n;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const orr = dr * wr - di * wi;
    const oi = dr * wi + di * wr;
    zr[k] = er - oi; // Z = E + i O
    zi[k] = ei + orr;
  }
  fftFor(h).transform(zr, zi, true);
  const out = new Float64Array(n);
  for (let i = 0; i < h; i++) {
    out[2 * i] = zr[i] as number;
    out[2 * i + 1] = zi[i] as number;
  }
  return out;
}
