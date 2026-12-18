// Lane-keeping driver: used for the menu "attract" background and in tests.
import { LANE_X, V_BASE } from '../config/constants.ts';
import type { Controls } from './player.ts';
import type { GameCore } from './gameCore.ts';

export function autopilot(g: GameCore, lane = 1, throttle = 1, nitro = false, weave = 0): Controls {
  const p = g.player;
  const target = (LANE_X[lane] as number) + weave;
  const ff = ((p.speed / V_BASE) * g.road.curveAt(p.z) * 0.3) / Math.max(0.5, g.weather.env.grip);
  const steer = Math.max(-1, Math.min(1, (target - p.x) * 4 + ff));
  return { steer, throttle, brake: 0, nitro };
}
