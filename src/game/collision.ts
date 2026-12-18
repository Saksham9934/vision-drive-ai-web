// Collision helpers: oriented-free AABB overlap on the road plane + roadside poles.
import { PLAYER_LEN, PLAYER_W, ROAD_HALF } from '../config/constants.ts';
import type { PlayerState } from './player.ts';
import type { Road } from './road.ts';
import type { TrafficCar } from './traffic.ts';

export interface Overlap {
  /** Which axis the minimum translation is along. */
  axis: 'x' | 'z';
  /** Signed push to apply to the PLAYER: normalised units for 'x', metres for 'z'. */
  push: number;
}

/** Overlap between the player and a traffic car, or null. Lateral test is the desktop game's (w + 0.30) * 0.45. */
export function carOverlap(p: PlayerState, c: TrafficCar, playerLen = PLAYER_LEN): Overlap | null {
  const dzRaw = p.z - c.z; // + : player is ahead of the car
  const dxRaw = p.x - c.x;
  const limZ = (playerLen + c.len) / 2;
  const limX = (c.w + PLAYER_W) * 0.45;
  const penZ = limZ - Math.abs(dzRaw);
  const penX = limX - Math.abs(dxRaw);
  if (penZ <= 0 || penX <= 0) return null;
  // resolve along the axis of least penetration (in metres)
  if (penX * ROAD_HALF < penZ) return { axis: 'x', push: (dxRaw >= 0 ? 1 : -1) * (penX + 0.02) };
  return { axis: 'z', push: (dzRaw >= 0 ? 1 : -1) * (penZ + 0.05) };
}

/** Roadside poles / signs only matter when driving off the tarmac. Returns the object's offset or null. */
export function staticHit(p: PlayerState, road: Road): number | null {
  if (Math.abs(p.x) < 1.1) return null;
  const i = road.segIndex(p.z);
  for (let k = -1; k <= 1; k++) {
    const list = road.decor[(((i + k) % road.n) + road.n) % road.n];
    if (!list) continue;
    for (const d of list) {
      if ((d.kind === 'light' || d.kind === 'sign' || d.kind === 'neon') && Math.abs(p.x - d.off) < 0.14) return d.off;
    }
  }
  return null;
}
