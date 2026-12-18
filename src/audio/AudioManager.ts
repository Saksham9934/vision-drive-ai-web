// Web Audio engine + effects. Buffers are synthesised in a worker (see dsp.ts / sfx.ts); this class builds the audio graph, follows the
// game every frame (RPM, throttle, speed, weather, traffic, sirens ...) and plays one-shots for game events.
import type { GameEvent } from '../game/gameCore.ts';
import { distanceGain, dopplerRate, engineMix, lerp } from './engineMix.ts';
import { ANCHORS, PROFILES, RPM_HI, RPM_LO } from './profiles.ts';
import type { SfxName } from './sfx.ts';
import type { SynthApi } from './SynthClient.ts';

export interface AudioFrame {
  dt: number;
  active: boolean; // race running (not paused / menu / game over)
  carIndex: number;
  rpm: number;
  throttle: number;
  speedPct: number; // 0..1.2 of the base top speed
  brake: number;
  skid: number;
  rain: number;
  wet: number;
  nitro: boolean;
  offroad: boolean;
  steerPan: number; // -1..1 (screech panning)
  siren: { dz: number; dx: number } | null;
  traffic: { id: number; dz: number; dx: number; speed: number }[];
}

export interface Volumes { master: number; engine: number; music: number; sfx: number }
export type AudioStatus = 'off' | 'loading' | 'ready' | 'error';

export interface AudioDeps {
  createContext: () => AudioContext;
  synth: SynthApi;
  random?: () => number;
}

interface Loop { src: AudioBufferSourceNode; gain: GainNode }
interface CarBuffers { on: AudioBuffer[]; off: AudioBuffer[]; eff: number[]; start: AudioBuffer | null }

const TRAFFIC_SLOTS = 3;
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const pan = (v: number) => clamp(v, -1, 1); // stereo position -1 (left) .. +1 (right)
const POPS: SfxName[] = ['pop0', 'pop1', 'pop2', 'pop3'];
const CRASHES: SfxName[] = ['crash0', 'crash1', 'crash2'];
const THUNDERS: SfxName[] = ['thunder0', 'thunder1', 'thunder2'];
const UI_FIRST: SfxName[] = ['click', 'back', 'alert', 'chime', 'move'];
const REST: SfxName[] = ['clunkUp', 'clunkDown', 'pop0', 'pop1', 'pop2', 'pop3', 'blowoff', 'crash0', 'crash1', 'crash2', 'thud', 'creak', 'whoosh', 'near',
  'nitroStart', 'siren', 'wind', 'road', 'gravel', 'rain', 'screech', 'nitro', 'thunder0', 'thunder1', 'thunder2'];

export class AudioManager {
  deps: AudioDeps;
  ctx: AudioContext | null = null;
  status: AudioStatus = 'off';
  message = 'Audio starts after your first click';
  volumes: Volumes = { master: 0.7, engine: 0.8, music: 0.5, sfx: 0.8 };
  master!: GainNode;
  engineBus!: GainNode;
  sfxBus!: GainNode;
  buffers = new Map<SfxName, AudioBuffer>();
  cars = new Map<number, CarBuffers>();
  loading = new Map<number, Promise<void>>();
  baseLoaded: Promise<void> | null = null;
  rand: () => number;

  // running graph
  activeCar = -1;
  onLoops: Loop[] = [];
  offLoops: Loop[] = [];
  eff: number[] = [];
  ambience: Record<string, Loop | undefined> = {};
  windFilter: BiquadFilterNode | null = null;
  siren: { loop: Loop; pan: StereoPannerNode } | null = null;
  screechPan: StereoPannerNode | null = null;
  turbo: { osc: OscillatorNode; gain: GainNode; hiss: Loop; hissFilter: BiquadFilterNode } | null = null;
  traffic: { loop: Loop; pan: StereoPannerNode; id: number; filter: BiquadFilterNode }[] = [];
  trafficReady = false;

  // dynamics
  thr = 0;
  prevThr = 0;
  boost = 0;
  shiftT = 0;
  engineFade = 1;
  fadeAt = 0;
  nitroPrev = false;
  prevSirenDist: number | null = null;
  sirenApproach = 0;
  clock = 0;
  engineOn = false;

  constructor(deps: AudioDeps) {
    this.deps = deps;
    this.rand = deps.random ?? Math.random;
  }

  // ---------------------------------------------------------------- lifecycle
  /** Create the audio context (must run inside a click / key handler) and start building sounds in the background. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      const ctx = this.deps.createContext();
      this.ctx = ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.2;
      this.master = ctx.createGain();
      this.engineBus = ctx.createGain();
      this.sfxBus = ctx.createGain();
      this.engineBus.connect(this.master);
      this.sfxBus.connect(this.master);
      this.master.connect(comp);
      comp.connect(ctx.destination);
      this.applyVolumes(true);
      if (ctx.state === 'suspended') void ctx.resume();
      this.status = 'loading';
      this.message = 'Building engine sounds…';
      this.baseLoaded = this.loadBase();
    } catch (e) {
      this.status = 'error';
      this.message = `Audio unavailable: ${e instanceof Error ? e.message : String(e)}`;
      this.ctx = null;
    }
  }

  get sampleRate(): number {
    return this.ctx ? this.ctx.sampleRate : 44100;
  }

  private toBuffer(ch: Float32Array[]): AudioBuffer {
    const ctx = this.ctx as AudioContext;
    const b = ctx.createBuffer(ch.length, (ch[0] as Float32Array).length, ctx.sampleRate);
    ch.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i));
    return b;
  }

  private async loadSfx(name: SfxName): Promise<void> {
    if (this.buffers.has(name) || !this.ctx) return;
    this.buffers.set(name, this.toBuffer(await this.deps.synth.sfx(name, this.sampleRate)));
  }

  /** UI sounds first (instant feedback), then the rest of the effects and loops. */
  private async loadBase(): Promise<void> {
    try {
      for (const n of UI_FIRST) await this.loadSfx(n);
      for (const n of REST) await this.loadSfx(n);
      this.refreshStatus();
    } catch (e) {
      this.status = 'error';
      this.message = `Audio failed: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  /** Build one car's engine set: 9 anchors x on/off layers + the start-up sound (about 1.5 s of background work). */
  loadCar(car: number): Promise<void> {
    const profile = ((car % PROFILES.length) + PROFILES.length) % PROFILES.length;
    if (!this.ctx) return Promise.resolve();
    if (this.cars.has(profile)) return Promise.resolve();
    const running = this.loading.get(profile);
    if (running) return running;
    const sr = this.sampleRate;
    const job = (async () => {
      try {
        this.status = this.status === 'error' ? 'error' : 'loading';
        const on: AudioBuffer[] = [];
        const off: AudioBuffer[] = [];
        const eff: number[] = [];
        for (let a = 0; a < ANCHORS; a++) {
          const lo = await this.deps.synth.engine(profile, a, 'on', sr);
          const hi = await this.deps.synth.engine(profile, a, 'off', sr);
          on.push(this.toBuffer(lo.channels));
          off.push(this.toBuffer(hi.channels));
          eff.push(lo.rpmEff);
        }
        const start = this.toBuffer(await this.deps.synth.start(profile, sr));
        this.cars.set(profile, { on, off, eff, start });
      } catch (e) {
        this.status = 'error';
        this.message = `Engine sounds failed: ${e instanceof Error ? e.message : String(e)}`;
      } finally {
        this.loading.delete(profile);
        this.refreshStatus();
      }
    })();
    this.loading.set(profile, job);
    return job;
  }

  /** Resolves when everything that was requested so far has been built (used by tests and by the loading hint). */
  async whenReady(): Promise<void> {
    await this.baseLoaded;
    await Promise.all([...this.loading.values()]);
  }

  private refreshStatus(): void {
    if (this.status === 'error') return;
    const baseDone = REST.every((n) => this.buffers.has(n)) && UI_FIRST.every((n) => this.buffers.has(n));
    if (baseDone && this.loading.size === 0 && this.cars.size > 0) {
      this.status = 'ready';
      this.message = 'Audio ready';
    } else {
      this.status = 'loading';
      this.message = 'Building engine sounds…';
    }
  }

  setVolumes(v: Partial<Volumes>): void {
    this.volumes = { ...this.volumes, ...v };
    this.applyVolumes(false);
  }

  private applyVolumes(immediate: boolean): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const set = (p: AudioParam, v: number) => (immediate ? (p.value = v) : p.setTargetAtTime(v, t, 0.03));
    set(this.master.gain, this.volumes.master);
    set(this.engineBus.gain, this.volumes.engine);
    set(this.sfxBus.gain, this.volumes.sfx);
  }

  dispose(): void {
    this.stopLoops();
    this.deps.synth.dispose();
    void this.ctx?.close?.();
    this.ctx = null;
    this.status = 'off';
  }

  // ---------------------------------------------------------------- graph
  private gain(dest: AudioNode, v = 0): GainNode {
    const g = (this.ctx as AudioContext).createGain();
    g.gain.value = v;
    g.connect(dest);
    return g;
  }

  private loop(buf: AudioBuffer, dest: AudioNode, v = 0): Loop {
    const ctx = this.ctx as AudioContext;
    const gain = this.gain(dest, v);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(gain);
    src.start();
    return { src, gain };
  }

  private stopLoop(l: Loop | undefined | null): void {
    if (!l) return;
    try {
      l.src.stop();
    } catch {
      /* already stopped */
    }
    l.src.disconnect();
    l.gain.disconnect();
  }

  stopLoops(): void {
    for (const l of [...this.onLoops, ...this.offLoops, ...Object.values(this.ambience), this.siren?.loop, this.turbo?.hiss, ...this.traffic.map((t) => t.loop)]) this.stopLoop(l);
    try { this.turbo?.osc.stop(); } catch { /* ignore */ }
    this.onLoops = [];
    this.offLoops = [];
    this.ambience = {};
    this.siren = null;
    this.turbo = null;
    this.traffic = [];
    this.trafficReady = false;
    this.activeCar = -1;
  }

  private activateCar(car: number): boolean {
    const profile = ((car % PROFILES.length) + PROFILES.length) % PROFILES.length;
    const set = this.cars.get(profile);
    if (!set || !this.ctx) {
      void this.loadCar(car);
      return false;
    }
    this.stopLoops();
    const ctx = this.ctx;
    this.onLoops = set.on.map((b) => this.loop(b, this.engineBus));
    this.offLoops = set.off.map((b) => this.loop(b, this.engineBus));
    this.eff = set.eff;
    this.activeCar = profile;
    const amb = (name: SfxName, bus: AudioNode = this.sfxBus): Loop | undefined => {
      const b = this.buffers.get(name);
      return b ? this.loop(b, bus) : undefined;
    };
    // ambience: wind goes through a low-pass whose cutoff opens with speed
    const windBuf = this.buffers.get('wind');
    if (windBuf) {
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'lowpass';
      this.windFilter.frequency.value = 900;
      this.windFilter.connect(this.sfxBus);
      this.ambience.wind = this.loop(windBuf, this.windFilter);
    }
    this.ambience.road = amb('road');
    this.ambience.gravel = amb('gravel');
    this.ambience.rain = amb('rain');
    this.ambience.nitro = amb('nitro');
    const scr = this.buffers.get('screech');
    if (scr) {
      this.screechPan = ctx.createStereoPanner();
      this.screechPan.connect(this.sfxBus);
      this.ambience.screech = this.loop(scr, this.screechPan);
    }
    const sir = this.buffers.get('siren');
    if (sir) {
      const pan = ctx.createStereoPanner();
      pan.connect(this.sfxBus);
      this.siren = { loop: this.loop(sir, pan), pan };
    }
    // turbo: a whistling oscillator (with vibrato) plus band-passed hiss
    if ((PROFILES[profile] as { turbo: boolean }).turbo) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 1800;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 9;
      const lfoGain = this.gain(osc.frequency as unknown as AudioNode, 35);
      lfo.connect(lfoGain);
      lfo.start();
      const g = this.gain(this.engineBus, 0);
      osc.connect(g);
      osc.start();
      const hissBuf = this.buffers.get('nitro');
      const hissFilter = ctx.createBiquadFilter();
      hissFilter.type = 'bandpass';
      hissFilter.frequency.value = 5200;
      hissFilter.Q.value = 0.7;
      hissFilter.connect(this.engineBus);
      if (hissBuf) this.turbo = { osc, gain: g, hiss: this.loop(hissBuf, hissFilter), hissFilter };
    }
    // three passing-traffic voices (reuse a mid-RPM loop of the player's engine, pitched by the other car's speed + Doppler)
    const mid = set.on[Math.floor(ANCHORS / 2)];
    if (mid) {
      this.traffic = Array.from({ length: TRAFFIC_SLOTS }, () => {
        const pan = ctx.createStereoPanner();
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 2500;
        filter.connect(pan);
        pan.connect(this.sfxBus);
        return { loop: this.loop(mid, filter), pan, id: -1, filter };
      });
      this.trafficReady = true;
    }
    return true;
  }

  // ---------------------------------------------------------------- one-shots
  playBuffer(name: SfxName, gain = 1, pan = 0, rate = 1): void {
    const ctx = this.ctx;
    const buf = this.buffers.get(name);
    if (!ctx || !buf || gain <= 0) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = this.gain(this.sfxBus, gain);
    if (pan !== 0) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      p.connect(g);
      src.connect(p);
    } else src.connect(g);
    src.onended = () => {
      src.disconnect();
      g.disconnect();
    };
    src.start();
  }

  playUi(name: 'click' | 'move' | 'back' | 'chime' | 'alert' | 'whoosh'): void {
    this.playBuffer(name, name === 'alert' ? 0.9 : 0.8);
  }

  /** Engine start-up (starter + catch). The running loops fade in once the engine has caught. */
  startEngine(car: number): void {
    this.unlock();
    const profile = ((car % PROFILES.length) + PROFILES.length) % PROFILES.length;
    void this.loadCar(car).then(() => this.cars.has(profile) && this.playStart(profile));
    this.engineFade = 0;
    this.fadeAt = this.clock + 1.2;
    this.shiftT = 0;
    this.thr = 0;
    this.boost = 0;
  }

  private startPlayed = new Set<number>();
  private playStart(profile: number): void {
    const set = this.cars.get(profile);
    const ctx = this.ctx;
    if (!set?.start || !ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = set.start;
    const g = this.gain(this.engineBus, 0.9);
    src.connect(g);
    src.onended = () => { src.disconnect(); g.disconnect(); };
    src.start();
    this.startPlayed.add(profile);
    this.fadeAt = this.clock + 1.2; // loops come in after the catch, counted from when the sound really starts
    this.engineFade = 0;
  }

  onEvent(e: GameEvent, ctx?: { strikeDistance?: number }): void {
    if (!this.ctx) return;
    switch (e.type) {
      case 'collision':
        this.playBuffer(CRASHES[Math.floor(this.rand() * CRASHES.length)] as SfxName, 0.55 + 0.45 * clamp(e.speedPct));
        this.playBuffer('thud', 0.5);
        break;
      case 'roadside':
        this.playBuffer('crash0', 0.5 + 0.3 * clamp(e.speedPct), 0, 1.1);
        this.playBuffer('creak', 0.6);
        break;
      case 'pothole': this.playBuffer('thud', 0.55, 0, 0.9 + 0.2 * this.rand()); break;
      case 'nearmiss': this.playBuffer('near', 0.7); break;
      case 'overtake': this.playBuffer('move', 0.4, 0, 1.2); break;
      case 'checkpoint': this.playBuffer('chime', 0.8); break;
      case 'shift': {
        this.shiftT = 0.12;
        this.playBuffer(e.up ? 'clunkUp' : 'clunkDown', 0.5);
        const prof = PROFILES[Math.max(0, this.activeCar)] as { pops: number };
        if (e.up && this.thr > 0.6 && prof.pops > 0.5 && this.rand() < 0.7) this.playBuffer(POPS[Math.floor(this.rand() * POPS.length)] as SfxName, 0.55 * this.volumes.engine / Math.max(0.2, this.volumes.sfx));
        break;
      }
      case 'thunder': {
        const d = ctx?.strikeDistance ?? 500;
        this.playBuffer(THUNDERS[Math.floor(this.rand() * THUNDERS.length)] as SfxName, clamp(1 - d / 1400, 0.35, 1), 0, 0.9 + 0.2 * this.rand());
        break;
      }
      case 'gameover': this.engineFade = 0; this.playBuffer('back', 0.7); break;
      default: break;
    }
  }

  // ---------------------------------------------------------------- per frame
  update(f: AudioFrame): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.clock += f.dt;
    const t = ctx.currentTime;
    const dt = Math.max(1e-3, f.dt);
    const set = (p: AudioParam, v: number, tc = 0.04) => p.setTargetAtTime(v, t, tc);
    const profile = ((f.carIndex % PROFILES.length) + PROFILES.length) % PROFILES.length;
    const prof = PROFILES[profile] as (typeof PROFILES)[number];

    if (f.active && this.activeCar !== profile) {
      if (!this.activateCar(f.carIndex)) return;
    }
    if (this.activeCar < 0) return;
    const live = f.active;
    if (!live) {
      // menu / pause / game over: everything fades out (UI sounds still work)
      for (const l of [...this.onLoops, ...this.offLoops, ...Object.values(this.ambience), this.siren?.loop, this.turbo?.hiss, ...this.traffic.map((x) => x.loop)]) if (l) set(l.gain.gain, 0, 0.05);
      if (this.turbo) set(this.turbo.gain.gain, 0, 0.05);
      this.nitroPrev = false;
      this.prevSirenDist = null;
      return;
    }

    this.thr += (f.throttle - this.thr) * Math.min(1, dt * 8);
    this.shiftT = Math.max(0, this.shiftT - dt);
    if (this.engineFade < 1 && this.clock >= this.fadeAt) this.engineFade = Math.min(1, this.engineFade + dt / 0.5);
    const rn = clamp((f.rpm - RPM_LO) / (RPM_HI - RPM_LO));

    // engine
    const cut = 1 - 0.85 * (this.shiftT / 0.12);
    const mix = engineMix(f.rpm, this.thr, this.eff);
    const lvl = 0.7 * cut * this.engineFade;
    mix.forEach((m, i) => {
      const on = this.onLoops[i] as Loop;
      const off = this.offLoops[i] as Loop;
      set(on.gain.gain, m.on * lvl, 0.03);
      set(off.gain.gain, m.off * lvl, 0.03);
      if (m.active) {
        set(on.src.playbackRate, m.rate, 0.02);
        set(off.src.playbackRate, m.rate, 0.02);
      }
    });

    // turbo spool + blow-off
    this.boost += (this.thr * (0.3 + 0.7 * rn) - this.boost) * Math.min(1, dt * (this.thr > this.boost ? 2.2 : 5));
    if (prof.turbo && this.turbo) {
      const b = this.boost;
      set(this.turbo.osc.frequency, 1800 + 4500 * b ** 1.1, 0.05);
      set(this.turbo.gain.gain, 0.05 * b ** 1.2 * this.engineFade, 0.05);
      set(this.turbo.hiss.gain.gain, 0.06 * b ** 1.3 * this.engineFade, 0.05);
      if (this.prevThr > 0.75 && f.throttle < 0.25 && b > 0.45) this.playBuffer('blowoff', 0.6 * this.volumes.engine / Math.max(0.2, this.volumes.sfx));
    }
    this.prevThr = f.throttle;

    // exhaust pops on lift-off
    if (f.throttle < 0.12 && rn > 0.5 && f.speedPct > 0.3 && this.rand() < dt * 7 * prof.pops) {
      this.playBuffer(POPS[Math.floor(this.rand() * POPS.length)] as SfxName, 0.5 * this.volumes.engine / Math.max(0.2, this.volumes.sfx), (this.rand() - 0.5) * 0.4, 0.92 + 0.16 * this.rand());
    }

    // ambience + dynamics
    const sp = clamp(f.speedPct, 0, 1.4);
    const A = this.ambience;
    if (A.wind) set(A.wind.gain.gain, 0.55 * sp * sp);
    if (this.windFilter) set(this.windFilter.frequency, 700 + 4800 * clamp(sp));
    if (A.road) set(A.road.gain.gain, f.offroad ? 0 : 0.4 * Math.min(1, sp * 1.6) * (1 + 0.4 * f.wet));
    if (A.gravel) set(A.gravel.gain.gain, f.offroad ? 0.5 * Math.min(1, sp * 2) : 0);
    if (A.rain) set(A.rain.gain.gain, 0.6 * f.rain, 0.15);
    if (A.nitro) set(A.nitro.gain.gain, f.nitro ? 0.5 : 0, 0.08);
    if (f.nitro && !this.nitroPrev) this.playBuffer('nitroStart', 0.8);
    this.nitroPrev = f.nitro;
    if (A.screech) {
      set(A.screech.gain.gain, 0.5 * f.skid * Math.min(1, sp * 3) * (1 - 0.3 * f.wet));
      set(A.screech.src.playbackRate, 0.9 + 0.3 * clamp(sp));
      if (this.screechPan) set(this.screechPan.pan, pan(f.steerPan) * 0.4, 0.05);
    }

    // siren: level from distance, panned to where the vehicle is, Doppler from the closing speed
    if (this.siren) {
      if (f.siren) {
        const dist = Math.abs(f.siren.dz);
        if (this.prevSirenDist !== null) this.sirenApproach += ((this.prevSirenDist - dist) / dt - this.sirenApproach) * Math.min(1, dt * 6);
        this.prevSirenDist = dist;
        set(this.siren.loop.gain.gain, 0.55 * distanceGain(dist, 166.7, 1));
        set(this.siren.pan.pan, pan(f.siren.dx * 1.2), 0.05);
        set(this.siren.loop.src.playbackRate, dopplerRate(this.sirenApproach), 0.05);
      } else {
        set(this.siren.loop.gain.gain, 0);
        this.prevSirenDist = null;
        this.sirenApproach = 0;
      }
    }

    // passing traffic
    if (this.trafficReady) this.updateTraffic(f, set);
  }

  private updateTraffic(f: AudioFrame, set: (p: AudioParam, v: number, tc?: number) => void): void {
    const near = [...f.traffic].filter((c) => Math.abs(c.dz) < 140).sort((a, b) => Math.abs(a.dz) - Math.abs(b.dz)).slice(0, TRAFFIC_SLOTS);
    const taken = new Set<number>();
    const free: number[] = [];
    this.traffic.forEach((slot, i) => {
      const c = near.find((x) => x.id === slot.id);
      if (c) taken.add(c.id);
      else free.push(i);
    });
    for (const c of near) {
      if (taken.has(c.id)) continue;
      const i = free.shift();
      if (i === undefined) break;
      (this.traffic[i] as { id: number }).id = c.id;
      taken.add(c.id);
    }
    this.traffic.forEach((slot) => {
      const c = near.find((x) => x.id === slot.id);
      if (!c) {
        slot.id = -1;
        set(slot.loop.gain.gain, 0, 0.08);
        return;
      }
      const closing = c.dz > 0 ? f.speedPct * 66.7 - c.speed : c.speed - f.speedPct * 66.7; // m/s, + = getting closer
      const rpmEq = lerp(1500, 5200, clamp(c.speed / 66.7));
      const base = this.eff[Math.floor(ANCHORS / 2)] ?? 3000;
      set(slot.loop.src.playbackRate, (rpmEq / base) * dopplerRate(closing), 0.06);
      set(slot.loop.gain.gain, 0.32 * distanceGain(c.dz, 140, 1.5), 0.06);
      set(slot.pan.pan, pan(c.dx * 1.2), 0.06);
      set(slot.filter.frequency, 900 + 2600 * distanceGain(c.dz, 140, 1));
    });
  }
}
