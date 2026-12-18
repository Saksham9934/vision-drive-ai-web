// Graphics presets and device-adaptive quality. Pure logic (no Three.js / DOM) so it is unit-tested.
import type { Quality } from '../config/constants.ts';

export interface GraphicsPreset {
  label: string;
  maxPixelRatio: number; // upper bound for devicePixelRatio
  ahead: number; // road segments drawn ahead (4 m each)
  scenery: number; // segments with roadside objects
  rain: number; // rain streaks at full intensity
  antialias: boolean; // MSAA (fixed when the renderer is created)
  spotlights: boolean; // real headlight spot lights on the road (costly per pixel)
  beams: boolean; // soft light cones in front of the headlights
  minScale: number; // lowest dynamic-resolution scale the adaptive controller may use
}

export const GRAPHICS: Record<Quality, GraphicsPreset> = {
  low: { label: 'Low', maxPixelRatio: 1, ahead: 70, scenery: 45, rain: 700, antialias: false, spotlights: false, beams: false, minScale: 0.55 },
  medium: { label: 'Medium', maxPixelRatio: 1.25, ahead: 100, scenery: 80, rain: 1800, antialias: true, spotlights: false, beams: true, minScale: 0.5 },
  high: { label: 'High', maxPixelRatio: 1.75, ahead: 140, scenery: 120, rain: 3400, antialias: true, spotlights: true, beams: true, minScale: 0.5 },
  ultra: { label: 'Ultra', maxPixelRatio: 2, ahead: 180, scenery: 160, rain: 5000, antialias: true, spotlights: true, beams: true, minScale: 0.5 },
};

export const ORDER: Quality[] = ['low', 'medium', 'high', 'ultra'];
export const lower = (q: Quality): Quality => ORDER[Math.max(0, ORDER.indexOf(q) - 1)] as Quality;

export interface DeviceInfo {
  coarse: boolean; // touch-first device
  memoryGB?: number | undefined; // navigator.deviceMemory (Chromium only)
  cores?: number | undefined; // navigator.hardwareConcurrency
  dpr: number;
  width: number; // CSS px
  height: number;
}

/** Sensible default preset from what the browser tells us. Ultra is never chosen automatically. */
export function recommendQuality(d: DeviceInfo): Quality {
  const mem = d.memoryGB ?? 4; // Safari / Firefox do not report memory: assume an average device
  const cores = d.cores ?? 4;
  const pixels = d.width * d.height * d.dpr * d.dpr;
  if (d.coarse) {
    if (mem <= 3 || cores <= 4 || pixels > 4_000_000) return 'low';
    return 'medium';
  }
  if (mem <= 2 || cores <= 2) return 'low';
  if (mem <= 4 || cores <= 4) return 'medium';
  return 'high';
}

export interface AdaptiveState { scale: number; downgrade: boolean }

/**
 * Dynamic resolution: lowers the render scale when frames stay slow, raises it again after a stretch of smooth frames, and reports
 * (once) when even the lowest scale is too slow so the caller can drop a whole preset.
 */
export class AdaptiveScale {
  scale = 1;
  minScale: number;
  slow = 0;
  fast = 0;
  floorSlow = 0;
  constructor(minScale = 0.5) {
    this.minScale = minScale;
  }
  setMin(m: number): void {
    this.minScale = m;
    this.scale = Math.max(this.scale, m);
  }
  reset(): void {
    this.scale = 1;
    this.slow = this.fast = this.floorSlow = 0;
  }
  /** dt = real frame time in seconds. */
  update(dt: number): AdaptiveState {
    let downgrade = false;
    if (dt > 1 / 40) {
      this.slow += dt;
      this.fast = 0;
    } else {
      this.slow = Math.max(0, this.slow - dt * 0.5);
      this.fast = dt < 1 / 55 ? this.fast + dt : 0;
    }
    if (this.slow > 1.5) {
      this.slow = 0;
      if (this.scale > this.minScale + 1e-9) {
        this.scale = Math.max(this.minScale, this.scale - 0.12);
        this.floorSlow = 0;
      } else {
        this.floorSlow += 1;
        if (this.floorSlow >= 2) {
          downgrade = true; // still too slow at the lowest resolution for ~3 s
          this.floorSlow = 0;
        }
      }
    } else if (this.fast > 5 && this.scale < 1) {
      this.scale = Math.min(1, this.scale + 0.06);
      this.fast = 0;
    }
    return { scale: this.scale, downgrade };
  }
}

/**
 * Vertical field of view for the chase camera. On wide screens `base` is used; on narrow / portrait screens the vertical FOV grows so
 * the horizontal view never drops below `minHorizontal` degrees (capped at 100 vertical).
 */
export function cameraFov(base: number, aspect: number, minHorizontal = 78): number {
  const a = Math.max(0.2, aspect);
  const need = (2 * Math.atan(Math.tan((minHorizontal * Math.PI) / 360) / a) * 180) / Math.PI;
  return Math.min(100, Math.max(base, need));
}

export interface DebugInfo { fps: number; calls: number; triangles: number; pixelRatio: number; quality: string; scale: number }
export function formatDebug(d: DebugInfo): string {
  return `${d.fps} FPS · ${d.calls} draw calls · ${(d.triangles / 1000).toFixed(0)}k tris · ×${d.pixelRatio.toFixed(2)} · ${d.quality} · scale ${d.scale.toFixed(2)}`;
}
