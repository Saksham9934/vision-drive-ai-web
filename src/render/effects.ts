// Pure generators for effect geometry (rain streaks, lightning bolts). The Three.js side just uploads the arrays.
import { Rng } from '../game/rng.ts';

export interface RainBox { w: number; h: number; d: number }

/**
 * `count` rain streaks inside a box centred on the camera. Every streak has two vertices (head / tail) with the same start
 * position; the vertex shader moves them with time and offsets the tail along the velocity.
 */
export function makeRainStreaks(count: number, box: RainBox, seed = 7): { base: Float32Array; end: Float32Array; rand: Float32Array } {
  const rng = new Rng(seed);
  const base = new Float32Array(count * 2 * 3);
  const end = new Float32Array(count * 2);
  const rand = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = rng.range(-box.w / 2, box.w / 2);
    const y = rng.range(0, box.h);
    const z = rng.range(-box.d, box.d * 0.1);
    const r = rng.next();
    for (let k = 0; k < 2; k++) {
      const o = (i * 2 + k) * 3;
      base[o] = x;
      base[o + 1] = y;
      base[o + 2] = z;
      end[i * 2 + k] = k;
      rand[i * 2 + k] = r;
    }
  }
  return { base, end, rand };
}

export type P3 = [number, number, number];

/** A jagged lightning bolt from the clouds to the ground plus a few branches, as line-segment pairs (flat xyz list). */
export function makeBolt(seed: number, top = 260, segments = 14): Float32Array {
  const rng = new Rng(seed);
  const pts: P3[] = [];
  let x = 0;
  let z = 0;
  const step = top / segments;
  for (let i = 0; i <= segments; i++) {
    pts.push([x, top - i * step, z]);
    x += rng.range(-14, 14);
    z += rng.range(-6, 6);
  }
  const out: number[] = [];
  const seg = (a: P3, b: P3) => out.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  for (let i = 0; i < pts.length - 1; i++) seg(pts[i] as P3, pts[i + 1] as P3);
  const branches = 2 + rng.int(3);
  for (let b = 0; b < branches; b++) {
    const start = pts[2 + rng.int(segments - 5)] as P3;
    let cur: P3 = [...start];
    const dir = rng.chance(0.5) ? 1 : -1;
    for (let k = 0; k < 4; k++) {
      const next: P3 = [cur[0] + dir * rng.range(8, 22), cur[1] - rng.range(10, 24), cur[2] + rng.range(-6, 6)];
      seg(cur, next);
      cur = next;
    }
  }
  return new Float32Array(out);
}
