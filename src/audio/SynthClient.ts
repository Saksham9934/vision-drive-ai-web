// Main-thread side of the synthesis: sends requests to the worker (falls back to chunked in-thread rendering if workers are unavailable).
import { handleRequest } from './synthWorker.ts';
import type { SynthRequest, SynthResponse } from './synthWorker.ts';
import type { Layer, SfxName } from './sfx.ts';

export interface SynthApi {
  engine(profile: number, anchor: number, layer: Layer, sr: number): Promise<{ channels: Float32Array[]; rpmEff: number }>;
  start(profile: number, sr: number): Promise<Float32Array[]>;
  sfx(name: SfxName, sr: number): Promise<Float32Array[]>;
  dispose(): void;
}

type Distribute<T> = T extends unknown ? Omit<T, 'id'> : never;
type Job = Distribute<SynthRequest>;

export class SynthClient implements SynthApi {
  worker: Worker | null = null;
  pending = new Map<number, { resolve: (r: SynthResponse) => void }>();
  nextId = 1;
  fallbackQueue: Promise<unknown> = Promise.resolve();

  constructor(useWorker = true) {
    if (useWorker && typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./synthWorker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (e: MessageEvent<SynthResponse>) => {
          const p = this.pending.get(e.data.id);
          if (p) {
            this.pending.delete(e.data.id);
            p.resolve(e.data);
          }
        };
        this.worker.onerror = () => {
          // the worker could not start (blocked / unsupported): render in this thread instead
          this.worker?.terminate();
          this.worker = null;
          for (const [id, p] of this.pending) p.resolve({ id, ok: false, error: 'worker failed' });
          this.pending.clear();
        };
      } catch {
        this.worker = null;
      }
    }
  }

  private run(job: Job): Promise<SynthResponse> {
    const id = this.nextId++;
    const req = { ...job, id } as SynthRequest;
    if (this.worker) {
      return new Promise<SynthResponse>((resolve) => {
        this.pending.set(id, { resolve });
        this.worker?.postMessage(req);
      }).then((r) => (r.ok ? r : this.runInline(req)));
    }
    return this.runInline(req);
  }

  /** Fallback: render here, one job per macrotask so the page stays responsive between jobs. */
  private runInline(req: SynthRequest): Promise<SynthResponse> {
    const p = this.fallbackQueue.then(() => new Promise<SynthResponse>((resolve) => setTimeout(() => resolve(handleRequest(req)), 0)));
    this.fallbackQueue = p.catch(() => undefined);
    return p;
  }

  private unwrap(r: SynthResponse): { channels: Float32Array[]; rpmEff: number } {
    if (!r.ok) throw new Error(r.error);
    return { channels: r.channels, rpmEff: r.rpmEff ?? 0 };
  }

  async engine(profile: number, anchor: number, layer: Layer, sr: number) {
    return this.unwrap(await this.run({ kind: 'engine', profile, anchor, layer, sr }));
  }
  async start(profile: number, sr: number) {
    return this.unwrap(await this.run({ kind: 'start', profile, sr })).channels;
  }
  async sfx(name: SfxName, sr: number) {
    return this.unwrap(await this.run({ kind: 'sfx', name, sr })).channels;
  }
  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}
