// Web Worker entry: renders sounds off the main thread so the game never stutters while audio is being built.
import { renderEngineLoop, renderSfx, renderStart } from './sfx.ts';
import type { Layer, SfxName } from './sfx.ts';

export type SynthRequest =
  | { id: number; kind: 'engine'; profile: number; anchor: number; layer: Layer; sr: number }
  | { id: number; kind: 'start'; profile: number; sr: number }
  | { id: number; kind: 'sfx'; name: SfxName; sr: number };

export type SynthResponse =
  | { id: number; ok: true; channels: Float32Array[]; rpmEff?: number }
  | { id: number; ok: false; error: string };

export function handleRequest(m: SynthRequest): SynthResponse {
  try {
    if (m.kind === 'engine') {
      const r = renderEngineLoop(m.profile, m.anchor, m.layer, m.sr);
      return { id: m.id, ok: true, channels: [r.left, r.right], rpmEff: r.rpmEff };
    }
    if (m.kind === 'start') return { id: m.id, ok: true, channels: renderStart(m.profile, m.sr) };
    return { id: m.id, ok: true, channels: renderSfx(m.name, m.sr) };
  } catch (e) {
    return { id: m.id, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// In a worker context `self` has no `document`; the guard keeps this module importable in Node / the main thread (fallback + tests).
const scope = globalThis as unknown as { onmessage: ((e: { data: SynthRequest }) => void) | null; postMessage: (m: unknown, t?: Transferable[]) => void; document?: unknown };
if (typeof scope.document === 'undefined' && typeof scope.postMessage === 'function' && typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined') {
  scope.onmessage = (e) => {
    const res = handleRequest(e.data);
    scope.postMessage(res, res.ok ? res.channels.map((c) => c.buffer) : []);
  };
}
