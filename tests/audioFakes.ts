// Minimal fake Web Audio implementation: records parameter values so the AudioManager can be tested without a browser.
import type { Layer, SfxName } from '../src/audio/sfx.ts';
import type { SynthApi } from '../src/audio/SynthClient.ts';
import { ANCHOR_RPM } from '../src/audio/profiles.ts';

export class FakeParam {
  value = 0;
  history: number[] = [];
  setTargetAtTime(v: number) { this.value = v; this.history.push(v); return this; }
  setValueAtTime(v: number) { this.value = v; return this; }
  linearRampToValueAtTime(v: number) { this.value = v; return this; }
  cancelScheduledValues() { return this; }
}
export class FakeNode {
  connections: unknown[] = [];
  connect(n: unknown) { this.connections.push(n); return n; }
  disconnect() { this.connections = []; }
}
export class FakeGain extends FakeNode { gain = new FakeParam(); }
export class FakeSource extends FakeNode {
  buffer: FakeBuffer | null = null;
  loop = false;
  playbackRate = new FakeParam();
  started = false;
  stopped = false;
  onended: (() => void) | null = null;
  start() { this.started = true; }
  stop() { this.stopped = true; }
}
export class FakeOsc extends FakeNode {
  type = 'sine';
  frequency = new FakeParam();
  started = false;
  stopped = false;
  start() { this.started = true; }
  stop() { this.stopped = true; }
}
export class FakeFilter extends FakeNode { type = 'lowpass'; frequency = new FakeParam(); Q = new FakeParam(); }
export class FakePanner extends FakeNode { pan = new FakeParam(); }
export class FakeComp extends FakeNode { threshold = new FakeParam(); knee = new FakeParam(); ratio = new FakeParam(); attack = new FakeParam(); release = new FakeParam(); }
export class FakeBuffer {
  data: Float32Array[];
  numberOfChannels: number;
  length: number;
  sampleRate: number;
  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  copyToChannel(src: Float32Array, ch: number) { this.data[ch]!.set(src.subarray(0, this.length)); }
}
export class FakeContext {
  sampleRate = 44100;
  currentTime = 0;
  state = 'running';
  destination = new FakeNode();
  sources: FakeSource[] = [];
  oscillators: FakeOsc[] = [];
  gains: FakeGain[] = [];
  resumed = 0;
  closed = false;
  createGain() { const g = new FakeGain(); this.gains.push(g); return g; }
  createBufferSource() { const s = new FakeSource(); this.sources.push(s); return s; }
  createBuffer(ch: number, len: number, sr: number) { return new FakeBuffer(ch, len, sr); }
  createOscillator() { const o = new FakeOsc(); this.oscillators.push(o); return o; }
  createBiquadFilter() { return new FakeFilter(); }
  createStereoPanner() { return new FakePanner(); }
  createDynamicsCompressor() { return new FakeComp(); }
  async resume() { this.resumed++; this.state = 'running'; }
  async close() { this.closed = true; }
}

/** Fast fake synthesiser: tiny buffers, records what was requested. */
export class FakeSynth implements SynthApi {
  requests: string[] = [];
  failOn: string | null = null;
  disposed = false;
  private ch(n = 256, ch = 1): Float32Array[] { return Array.from({ length: ch }, () => new Float32Array(n).fill(0.1)); }
  async engine(profile: number, anchor: number, layer: Layer) {
    const k = `engine:${profile}:${anchor}:${layer}`;
    this.requests.push(k);
    if (this.failOn && k.startsWith(this.failOn)) throw new Error('synth failed');
    return { channels: this.ch(512, 2), rpmEff: (ANCHOR_RPM[anchor] as number) * 0.99 };
  }
  async start(profile: number) { this.requests.push(`start:${profile}`); return this.ch(1024, 2); }
  async sfx(name: SfxName) {
    this.requests.push(`sfx:${name}`);
    if (this.failOn && `sfx:${name}`.startsWith(this.failOn)) throw new Error('synth failed');
    return this.ch(256, name === 'rain' || name === 'wind' || name === 'road' || name === 'gravel' ? 2 : 1);
  }
  dispose() { this.disposed = true; }
}
